import type { CoreV1Event, V1ContainerStatus, V1ObjectReference, V1Pod } from '@kubernetes/client-node';
import { type Line, makeLine } from '../lines.ts';
import type { Classify, Rule } from '../rules.ts';
import { type StreamSpec, streamKey } from '../logs.ts';
import { podHealthy } from 'k2ools-commons';

export interface PanelData {
  id: string;
  title: string;
  state: string;
  color: string;
  lines: Line[];
  /** Something here needs attention (events panel: warnings or a stuck pod). */
  alert?: boolean;
  /** Lines without timestamps: no timestamp column. */
  plain?: boolean;
}

export interface Issue {
  rule: Rule;
  panelId: string;
  index: number;
  count: number;
}

export const EVENTS_ID = 'events';

export interface ContainerInfo {
  name: string;
  init: boolean;
  /** Init container that keeps running next to the app (restartPolicy: Always). */
  sidecar: boolean;
  status?: V1ContainerStatus;
}

/** Init containers first (they run first and often explain a stuck pod), then app containers. */
export function containersOf(pod: V1Pod): ContainerInfo[] {
  const find = (list: V1ContainerStatus[] | undefined, name: string) => list?.find((s) => s.name === name);
  return [
    ...(pod.spec?.initContainers ?? []).map((c) => ({
      name: c.name,
      init: true,
      sidecar: c.restartPolicy === 'Always',
      status: find(pod.status?.initContainerStatuses, c.name),
    })),
    ...(pod.spec?.containers ?? []).map((c) => ({ name: c.name, init: false, sidecar: false, status: find(pod.status?.containerStatuses, c.name) })),
  ];
}

const STARTING = new Set(['ContainerCreating', 'PodInitializing']);

/** Crashed, restarted, or stuck waiting for a reason other than normal start-up. */
export function isFailing(s?: V1ContainerStatus): boolean {
  const { waiting, terminated } = s?.state ?? {};
  return !!s && (s.restartCount > 0 || (!!waiting?.reason && !STARTING.has(waiting.reason)) || (!!terminated && terminated.exitCode !== 0));
}

/**
 * Panels to open for a pod, so the first screen shows what matters:
 * healthy → the first container; failing → the failing containers (and events if they warn);
 * initialising → the unfinished init containers; otherwise (starting, not ready, unschedulable)
 * → the not-ready or first container, and events.
 */
export function defaultPanelIds(pod: V1Pod, eventsAlert: boolean): string[] {
  const id = (c: ContainerInfo) => streamKey({ pod: pod.metadata!.name!, container: c.name });
  const containers = containersOf(pod);
  const first = containers.filter((c) => !c.init).slice(0, 1);
  const events = eventsAlert ? [EVENTS_ID] : [];
  if (podHealthy(pod)) return first.map(id);

  const failing = containers.filter((c) => isFailing(c.status));
  if (failing.length) return [...failing.map(id), ...events];

  const initPending = containers.filter((c) => c.init && !c.status?.state?.terminated && !(c.sidecar && c.status?.state?.running));
  if (initPending.length) return [...initPending.map(id), ...events];

  const notReady = containers.filter((c) => !c.init && c.status?.state?.running && !c.status.ready);
  if (eventsAlert) return [...notReady.map(id), EVENTS_ID];
  return [...first.map(id), EVENTS_ID];
}

/**
 * Panels to open for a workload's pods (sorted unhealthy first): one panel of the first pod, the
 * one it would open first on its own, and events unless the workload is fully up.
 */
export function workloadPanelIds(pods: V1Pod[], fullyUp: boolean): string[] {
  const first = pods[0] ? defaultPanelIds(pods[0], false).filter((id) => id !== EVENTS_ID).slice(0, 1) : [];
  return [...first, ...(fullyUp && first.length ? [] : [EVENTS_ID])];
}

export function streamSpecs(pods: V1Pod[]): StreamSpec[] {
  return pods.flatMap((pod) =>
    containersOf(pod).map((c) => ({ namespace: pod.metadata!.namespace!, pod: pod.metadata!.name!, container: c.name, status: c.status })),
  );
}

/** One panel per container: its streamed lines plus a line explaining a waiting or terminated state. */
export function containerPanels(
  pod: V1Pod,
  lines: (key: string) => Line[],
  classify: Classify,
  opts: { label?: string } = {},
): PanelData[] {
  const podName = pod.metadata!.name!;
  const containers = containersOf(pod);
  return containers.map(({ name, init, status }) => {
      const { state, color, detail } = describe(status, init);
      const key = streamKey({ pod: podName, container: name });
      const extra = detail ? [makeLine(detail, 'info', 'status', classify)] : [];
      return {
        id: key,
        // A labelled pod with a single container is shown by its label alone.
        title: opts.label && containers.length === 1 ? opts.label : [opts.label, init ? `init:${name}` : name].filter(Boolean).join(' · '),
        state,
        color,
        lines: [...lines(key), ...extra],
      };
    });
}

/** Init containers are never "ready" while they run, so only app containers report readiness. */
function describe(s: V1ContainerStatus | undefined, init: boolean): { state: string; color: string; detail?: string } {
  const restarts = s?.restartCount ? ` · ↻ ${s.restartCount}` : '';
  const { running, waiting, terminated } = s?.state ?? {};
  if (running) {
    return s?.ready || init ? { state: `running${restarts}`, color: init ? 'yellow' : 'green' } : { state: `running · not ready${restarts}`, color: 'yellow' };
  }
  if (terminated) {
    const ok = terminated.exitCode === 0;
    const state = `${terminated.reason ?? 'terminated'} · exit ${terminated.exitCode}${restarts}`;
    return { state, color: ok ? 'green' : 'red', detail: ok ? undefined : `terminated: ${terminated.reason ?? ''} ${terminated.message ?? ''}`.trim() };
  }
  if (!waiting?.reason) return { state: 'not started', color: 'yellow' };
  const benign = ['ContainerCreating', 'PodInitializing'].includes(waiting.reason);
  return {
    state: `${waiting.reason}${restarts}`,
    color: benign ? 'yellow' : 'red',
    detail: `waiting: ${waiting.reason}${waiting.message ? ` — ${waiting.message}` : ''}`,
  };
}

/** Conditions already explained by the container panels. */
const REDUNDANT_CONDITIONS = new Set(['Ready', 'ContainersReady', 'Initialized', 'PodReadyToStartContainers']);

/**
 * Events about the pods shown (matched by uid, so a deleted pod with the same name doesn't leak in),
 * the claims they mount, and other objects `owns` accepts, oldest first; then pod-level status that explains a stuck pod.
 */
export function eventsPanel(
  events: CoreV1Event[],
  pods: V1Pod[],
  owns: (name: string) => boolean,
  classify: Classify,
  withObject: boolean,
): PanelData {
  const uids = new Set(pods.map((p) => p.metadata!.uid));
  // A claim's events (e.g. ProvisioningFailed) explain why a pod waits for its volume.
  const claims = new Set(pods.flatMap((p) => (p.spec?.volumes ?? []).map((v) => v.persistentVolumeClaim?.claimName)));
  const belongs = (o: V1ObjectReference) =>
    o.kind === 'Pod' ? uids.has(o.uid) : o.kind === 'PersistentVolumeClaim' ? claims.has(o.name) : owns(o.name ?? '');
  const when = (e: CoreV1Event) => new Date(e.lastTimestamp ?? e.eventTime ?? e.firstTimestamp ?? e.metadata.creationTimestamp ?? 0);
  const lines = events
    .filter((e) => belongs(e.involvedObject))
    .sort((a, b) => +when(a) - +when(b))
    .map((e) => {
      const object = withObject ? `${e.involvedObject.kind}/${e.involvedObject.name} ` : '';
      const count = (e.count ?? 1) > 1 ? ` (×${e.count})` : '';
      const text = `${e.type === 'Warning' ? '⚠ ' : ''}${e.reason ?? ''} ${object}${e.message ?? ''}${count}`;
      return makeLine(text, 'log', 'events', classify, when(e).toISOString());
    });
  const status = pods.flatMap((pod) => {
    const prefix = withObject ? `${pod.metadata!.name} ` : '';
    const reasons = (pod.status?.conditions ?? [])
      .filter((c) => c.status === 'False' && c.message && !REDUNDANT_CONDITIONS.has(c.type))
      .map((c) => `${c.type}: ${c.reason ?? ''} ${c.message}`);
    if (pod.status?.message) reasons.unshift(`${pod.status.reason ?? 'Pod'}: ${pod.status.message}`);
    return reasons.map((r) => makeLine(`status ${prefix}${r}`, 'info', 'status', classify));
  });
  const warnings = lines.filter((l) => l.text.startsWith('⚠')).length;
  return {
    id: EVENTS_ID,
    title: 'events',
    state: warnings ? `${warnings} warning${warnings > 1 ? 's' : ''}` : `${lines.length}`,
    color: warnings ? 'yellow' : 'green',
    lines: [...lines, ...status],
    alert: warnings > 0 || status.length > 0,
  };
}

/** One issue per rule: where it first appeared and how many lines matched it. */
export function findIssues(panels: PanelData[]): Issue[] {
  const byRule = new Map<string, Issue>();
  for (const panel of panels) {
    panel.lines.forEach((line, index) => {
      if (!line.hit) return;
      const found = byRule.get(line.hit.rule.id);
      if (found) found.count++;
      else byRule.set(line.hit.rule.id, { rule: line.hit.rule, panelId: panel.id, index, count: 1 });
    });
  }
  const rank = (i: Issue) => (i.rule.severity === 'error' ? 0 : 1);
  return [...byRule.values()].sort((a, b) => rank(a) - rank(b) || b.rule.priority - a.rule.priority);
}

export type Layout = 'grid' | 'rows' | 'columns';

/** Split items into rows for the layout and terminal width. */
export function arrange<T>(items: T[], layout: Layout, width: number): T[][] {
  const fit = Math.max(1, Math.floor(width / 40));
  const cols = layout === 'rows' ? 1 : layout === 'columns' ? Math.min(items.length, fit) : Math.min(Math.ceil(Math.sqrt(items.length)), fit);
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += cols) rows.push(items.slice(i, i + cols));
  return rows;
}

/** Index of the next line after `from` (wrapping around) for which `test` holds. */
export function findLine(lines: Line[], from: number, dir: 1 | -1, test: (l: Line) => boolean): number | undefined {
  for (let step = 1; step <= lines.length; step++) {
    const i = (((from + dir * step) % lines.length) + lines.length) % lines.length;
    if (test(lines[i]!)) return i;
  }
  return undefined;
}

/** One screen row: a whole line, or a slice of it when wrapping. */
export interface Row {
  line: Line;
  index: number;
  offset: number;
  text: string;
}

/**
 * Rows that fit in `height`: the end of the lines when `top` is undefined (following),
 * otherwise starting at line `top` (filling from above when near the end).
 */
export function layoutRows(lines: Line[], top: number | undefined, height: number, width: number, wrap: boolean): Row[] {
  const toRows = (index: number): Row[] => {
    const line = lines[index]!;
    const step = wrap ? Math.max(1, width) : Infinity;
    const rows: Row[] = [];
    for (let offset = 0; offset === 0 || offset < line.text.length; offset += step) {
      rows.push({ line, index, offset, text: line.text.slice(offset, offset + step) });
    }
    return rows;
  };
  const rows: Row[] = [];
  if (top !== undefined) top = Math.max(0, Math.min(top, lines.length - 1));
  let start = top ?? lines.length;
  if (top !== undefined) {
    for (let i = top; i < lines.length && rows.length < height; i++) rows.push(...toRows(i));
    if (rows.length >= height) return rows.slice(0, height);
  }
  while (--start >= 0 && rows.length < height) rows.unshift(...toRows(start));
  return rows.slice(Math.max(0, rows.length - height));
}

/** Greedily pack items of the given text lengths into lines of `width`; returns the lines. */
export function pack<T>(items: T[], length: (item: T) => number, width: number): T[][] {
  const lines: T[][] = [[]];
  let used = 0;
  for (const item of items) {
    const len = length(item);
    if (used > 0 && used + len > width) {
      lines.push([]);
      used = 0;
    }
    lines.at(-1)!.push(item);
    used += len;
  }
  return lines;
}

/** Where an issue was found, e.g. "app·prev:42". */
export function location(issue: Issue, panels: PanelData[]): string {
  const panel = panels.find((p) => p.id === issue.panelId);
  const prev = panel?.lines[issue.index]?.kind === 'prev' ? '·prev' : '';
  return `${panel?.title ?? issue.panelId}${prev}:${issue.index + 1}`;
}

/**
 * The scrollbar thumb for a panel `height` rows high showing `shown` of `total` lines from line `first`:
 * rows [start, end). The thumb has a fixed size; only its position moves.
 */
export function thumb(first: number, shown: number, total: number, height: number): [number, number] {
  const size = Math.min(height, height >= 8 ? 2 : 1);
  const progress = total > shown ? Math.min(1, first / (total - shown)) : 1;
  const start = Math.round(progress * (height - size));
  return [start, start + size];
}
