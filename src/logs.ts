import { Writable } from 'node:stream';
import type { V1ContainerStatus } from '@kubernetes/client-node';
import { type Kube, errorMessage } from 'k2ools-commons';
import { type Line, clock, logLine, logsRemoved, makeLine, normTs } from './lines.ts';
import type { Classify } from './rules.ts';

const MAX_LINES = 10_000;
/** Lines asked for each time the user scrolls past the oldest line loaded. */
const EARLIER_CHUNK = 2000;
const RECONNECT_MS = 2000;
const REMOVED = 'logs of this run are no longer kept by Kubernetes';

export interface LogContext {
  kube: Kube;
  classify: Classify;
  tail: number;
  sinceSeconds?: number;
  /** Called whenever any stream receives lines. */
  onChange: () => void;
}

/** What to stream: one container of one pod, in the state it has now. */
export interface StreamSpec {
  namespace: string;
  pod: string;
  container: string;
  status?: V1ContainerStatus;
}

export const streamKey = (s: { pod: string; container: string }) => `${s.pod}/${s.container}`;

/**
 * Owns the log streams of the containers on screen. Each stream shows the previous instance's
 * logs (if the container restarted), a restart separator, then the current logs, followed live.
 * A stream starts over whenever its container restarts or changes state.
 */
export class LogHub {
  private streams = new Map<string, Stream>();
  private ctx: LogContext;
  /** Changes whenever any stream's lines change, so a render can tell its lines are stale. */
  version = 0;

  constructor(ctx: LogContext) {
    this.ctx = {
      ...ctx,
      onChange: () => {
        this.version++;
        ctx.onChange();
      },
    };
  }

  /** Start, keep or stop streams so that exactly `specs` are streamed. */
  sync(specs: StreamSpec[]): void {
    const wanted = new Map(specs.map((s) => [streamKey(s), s]));
    for (const [key, stream] of this.streams) {
      const spec = wanted.get(key);
      if (spec && generation(spec) === stream.generation) continue;
      stream.close();
      this.streams.delete(key);
    }
    for (const [key, spec] of wanted) {
      if (!this.streams.has(key)) this.streams.set(key, new Stream(this.ctx, spec));
    }
  }

  lines(key: string): Line[] {
    return this.streams.get(key)?.lines ?? [];
  }

  /**
   * When line `index` of stream `key` is the oldest loaded line of its run, load older lines
   * before it. `onInsert` is told where they went, in the same tick as the lines change.
   */
  loadEarlier(key: string, index: number, onInsert: (at: number, count: number) => void): void {
    this.streams.get(key)?.loadEarlier(index, onInsert);
  }

  close(): void {
    this.sync([]);
  }
}

function generation({ status }: StreamSpec): string {
  const state = status?.state?.running ? 'running' : status?.state?.terminated ? 'terminated' : 'waiting';
  return `${status?.restartCount ?? 0}:${state}`;
}

/** The lines of one container run, and whether they reach back to its first line. */
interface Run {
  lines: Line[];
  complete: boolean;
  /** Older lines were loaded on request, so the run is never trimmed. */
  expanded: boolean;
}

const newRun = (): Run => ({ lines: [], complete: false, expanded: false });

class Stream {
  readonly generation: string;
  /** Previous run, the restart separator, then the current run. */
  private prev = newRun();
  private sep: Line[] = [];
  private cur = newRun();
  private cache?: Line[];
  private loading = false;
  private ctx: LogContext;
  private spec: StreamSpec;
  private closed = false;
  private controller?: AbortController;
  private timer?: NodeJS.Timeout;
  private lastTs?: string;
  private resumeAfter?: string;

  constructor(ctx: LogContext, spec: StreamSpec) {
    this.ctx = ctx;
    this.spec = spec;
    this.generation = generation(spec);
    this.start().catch((err) => this.info(`logs unavailable: ${errorMessage(err)}`));
  }

  get lines(): Line[] {
    return (this.cache ??= [...this.prev.lines, ...this.sep, ...this.cur.lines]);
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
    this.controller?.abort();
  }

  private async start() {
    const { status } = this.spec;
    if (status?.restartCount) await this.previous(status);
    const { running, terminated } = status?.state ?? {};
    if (running || terminated) await this.current(!!running);
  }

  /** Logs of the previous container instance, then a separator describing how it ended. */
  private async previous(status: V1ContainerStatus) {
    const { namespace, pod, container } = this.spec;
    const { kube, tail, sinceSeconds, classify } = this.ctx;
    const text = await kube.core
      .readNamespacedPodLog({ namespace, name: pod, container, previous: true, timestamps: true, tailLines: tail, sinceSeconds })
      .catch(() => '');
    if (this.closed) return;
    if (logsRemoved(text)) {
      this.prev.complete = true;
      this.info(REMOVED, this.prev);
    } else {
      const lines = parse(text, 'prev', classify);
      this.prev.complete = lines.length < tail;
      for (const line of lines) this.push(line, this.prev);
    }
    this.sep = [restartSeparator(status, classify)];
    this.changed();
  }

  /** Current logs; when `follow`, keep the stream open and reconnect where it left off. */
  private async current(follow: boolean) {
    const { namespace, pod, container } = this.spec;
    let partial = '';
    const sink = new Writable({
      write: (chunk: Buffer, _enc, done) => {
        const parts = (partial + chunk.toString('utf8')).split('\n');
        partial = parts.pop()!;
        parts.forEach((raw) => this.ingest(raw));
        done();
      },
      final: (done) => {
        this.ingest(partial);
        done();
        if (follow) this.reconnect();
      },
    });
    // The client pipes the HTTP body into `sink` without an error handler; aborting or a dropped
    // connection would otherwise crash the process. Treat both as "stream ended".
    sink.on('pipe', (source) => source.on('error', () => follow && this.reconnect()));
    const from = this.lastTs ? { sinceTime: this.lastTs } : { tailLines: this.ctx.tail, sinceSeconds: this.ctx.sinceSeconds };
    this.controller = await this.ctx.kube.log.log(namespace, pod, container, sink, { follow, timestamps: true, ...from });
    if (this.closed) this.controller.abort();
  }

  /** Follow again after the server closed the stream, skipping lines already received. */
  private reconnect = () => {
    if (this.closed) return;
    this.resumeAfter = this.lastTs;
    this.timer = setTimeout(() => this.current(true).catch(this.reconnect), RECONNECT_MS);
  };

  private ingest(raw: string) {
    if (!raw || this.closed) return;
    if (logsRemoved(raw)) return this.info(REMOVED, this.cur);
    const line = logLine(raw, 'log', this.ctx.classify);
    if (this.resumeAfter && line.ts && normTs(line.ts) <= normTs(this.resumeAfter)) return;
    this.resumeAfter = undefined;
    this.lastTs = line.ts ?? this.lastTs;
    this.push(line, this.cur);
  }

  private info(text: string, run = this.cur) {
    if (!this.closed) this.push(makeLine(text, 'info', 'status', this.ctx.classify), run);
  }

  private push(line: Line, run: Run) {
    run.lines.push(line);
    if (!run.expanded && run.lines.length > MAX_LINES * 1.2) {
      run.lines.splice(0, run.lines.length - MAX_LINES);
      run.complete = false;
    }
    this.changed();
  }

  private changed() {
    this.cache = undefined;
    this.ctx.onChange();
  }

  /** See LogHub.loadEarlier. */
  loadEarlier(index: number, onInsert: (at: number, count: number) => void): void {
    const prevStart = 0;
    const curStart = this.prev.lines.length + this.sep.length;
    const run = index === curStart && this.cur.lines.length ? this.cur : index === prevStart && this.prev.lines.length ? this.prev : undefined;
    if (!run || run.complete || this.loading || this.closed) return;
    this.loading = true;
    this.fetchEarlier(run)
      .then((earlier) => {
        if (this.closed || !earlier.length) return;
        run.lines.unshift(...earlier);
        run.expanded = true;
        this.cache = undefined;
        onInsert(run === this.cur ? curStart : prevStart, earlier.length);
        this.ctx.onChange();
      })
      .catch(() => {})
      .finally(() => (this.loading = false));
  }

  /** Lines of `run` older than its oldest loaded line; marks the run complete when they reach its start. */
  private async fetchEarlier(run: Run): Promise<Line[]> {
    const { namespace, pod, container } = this.spec;
    const { kube, sinceSeconds, classify } = this.ctx;
    const tailLines = run.lines.length + EARLIER_CHUNK;
    const previous = run === this.prev;
    const text = await kube.core.readNamespacedPodLog({ namespace, name: pod, container, previous, timestamps: true, tailLines, sinceSeconds });
    const fetched = parse(text, previous ? 'prev' : 'log', classify);
    if (fetched.length < tailLines) run.complete = true;
    const oldest = run.lines.find((l) => l.kind !== 'info');
    if (!oldest) return [];
    const at = fetched.findIndex((l) => l.ts === oldest.ts && l.text === oldest.text);
    if (at >= 0) return fetched.slice(0, at);
    // The oldest line is gone (log rotated): keep what is older than it.
    return oldest.ts ? fetched.filter((l) => l.ts && normTs(l.ts) < normTs(oldest.ts!)) : [];
  }
}

/** The line between a container's previous run and the current one: how the previous run ended. */
export function restartSeparator(status: V1ContainerStatus, classify: Classify): Line {
  const last = status.lastState?.terminated;
  const details = [
    `restart #${status.restartCount}`,
    last?.reason,
    last && `exit ${last.exitCode}`,
    last?.signal && `signal ${last.signal}`,
    last?.finishedAt && `at ${clock(new Date(last.finishedAt).toISOString())}`,
    last?.message,
  ];
  return makeLine(`── ${details.filter(Boolean).join(' · ')} ──`, 'sep', 'status', classify);
}

/** Log text fetched with timestamps, as lines; none if the kubelet no longer keeps the logs. */
export function parse(text: string, kind: Line['kind'], classify: Classify): Line[] {
  if (logsRemoved(text)) return [];
  return text
    .split('\n')
    .filter(Boolean)
    .map((raw) => logLine(raw, kind, classify));
}
