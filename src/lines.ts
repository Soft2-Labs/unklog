import type { Classify, Hit, Source } from './rules.ts';

/** One line shown in a panel. `prev` lines come from the previous container instance, `sep` marks a restart. */
export interface Line {
  ts?: string;
  text: string;
  kind: 'log' | 'prev' | 'sep' | 'info';
  hit?: Hit;
}

const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g;
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f]/g;
// RFC3339 in UTC ("…Z") or, from some container runtimes, with the node's offset ("…+02:00").
const TIMESTAMP = /^(\d{4}-\d\d-\d\dT\S+(?:Z|[+-]\d\d:\d\d)) (.*)$/s;

export function sanitize(text: string): string {
  return text.replace(ANSI, '').replace(/\t/g, '    ').replace(CONTROL, '');
}

export function makeLine(text: string, kind: Line['kind'], source: Source, classify: Classify, ts?: string): Line {
  const clean = sanitize(text);
  return { ts, text: clean, kind, hit: classify(source, clean) };
}

/** Parse a log line produced with `timestamps=true` ("<RFC3339Nano> <text>"). */
export function logLine(raw: string, kind: Line['kind'], classify: Classify): Line {
  const m = TIMESTAMP.exec(raw);
  return makeLine(m ? m[2]! : raw, kind, 'logs', classify, m?.[1]);
}

/**
 * The kubelet answers a log request for a container instance it has already removed with this
 * text, as if it were the log, instead of an error. Real lines carry a timestamp; this one doesn't.
 */
export const logsRemoved = (raw: string) => /^unable to retrieve container logs for \S+\s*$/.test(raw);

/** Make RFC3339 timestamps with varying fraction digits and offsets compare correctly as strings (UTC, 9 digits). */
export function normTs(ts: string): string {
  const m = /^([^.]+?)(?:\.(\d+))?(Z|[+-]\d\d:\d\d)$/.exec(ts);
  if (!m) return ts;
  const seconds = new Date(`${m[1]}${m[3]}`);
  if (isNaN(+seconds)) return ts;
  return `${seconds.toISOString().slice(0, 19)}.${(m[2] ?? '').padEnd(9, '0').slice(0, 9)}Z`;
}

export function clock(ts?: string): string {
  const d = ts ? new Date(ts) : undefined;
  return d && !isNaN(+d) ? d.toTimeString().slice(0, 8) : '        ';
}

export function age(ts?: string | Date): string {
  if (!ts) return '';
  const s = Math.max(0, (Date.now() - new Date(ts).getTime()) / 1000);
  if (s < 60) return `${Math.floor(s)}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}
