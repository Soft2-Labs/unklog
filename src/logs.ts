import { Writable } from 'node:stream';
import type { V1ContainerStatus } from '@kubernetes/client-node';
import { type Kube, errorMessage } from './kube.ts';
import { type Line, clock, logLine, logsRemoved, makeLine, normTs } from './lines.ts';
import type { Classify } from './rules.ts';

const MAX_LINES = 10_000;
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

  constructor(ctx: LogContext) {
    this.ctx = ctx;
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

  close(): void {
    this.sync([]);
  }
}

function generation({ status }: StreamSpec): string {
  const state = status?.state?.running ? 'running' : status?.state?.terminated ? 'terminated' : 'waiting';
  return `${status?.restartCount ?? 0}:${state}`;
}

class Stream {
  readonly lines: Line[] = [];
  readonly generation: string;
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
    if (logsRemoved(text)) this.info(REMOVED);
    else for (const raw of text.split('\n')) if (raw) this.push(logLine(raw, 'prev', classify));
    const last = status.lastState?.terminated;
    const details = [
      `restart #${status.restartCount}`,
      last?.reason,
      last && `exit ${last.exitCode}`,
      last?.signal && `signal ${last.signal}`,
      last?.finishedAt && `at ${clock(new Date(last.finishedAt).toISOString())}`,
      last?.message,
    ];
    this.push(makeLine(`── ${details.filter(Boolean).join(' · ')} ──`, 'sep', 'status', classify));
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
    if (logsRemoved(raw)) return this.info(REMOVED);
    const line = logLine(raw, 'log', this.ctx.classify);
    if (this.resumeAfter && line.ts && normTs(line.ts) <= normTs(this.resumeAfter)) return;
    this.resumeAfter = undefined;
    this.lastTs = line.ts ?? this.lastTs;
    this.push(line);
  }

  private info(text: string) {
    if (!this.closed) this.push(makeLine(text, 'info', 'status', this.ctx.classify));
  }

  private push(line: Line) {
    this.lines.push(line);
    if (this.lines.length > MAX_LINES * 1.2) this.lines.splice(0, this.lines.length - MAX_LINES);
    this.ctx.onChange();
  }
}
