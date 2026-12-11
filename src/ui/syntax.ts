/** How a piece of text is drawn. */
export interface Style {
  color?: string;
  backgroundColor?: string;
  bold?: boolean;
  underline?: boolean;
  dimColor?: boolean;
}

export interface Span {
  start: number;
  end: number;
  style: Style;
}

/**
 * Colours for log text, in the spirit of highlight.js's accesslog scheme: dates, quoted strings,
 * numbers and IPs, HTTP methods, log levels, exceptions, URLs, `key=` names and stack frames.
 * The first alternative that matches at a position wins.
 */
const TOKENS: [name: string, pattern: string, style: Style][] = [
  ['frame', String.raw`^\s+at \S.*$|^\s+\.\.\. \d+ (?:more|common frames omitted)$`, { dimColor: true }],
  ['date', String.raw`\[[^\]\n]*\d\d:\d\d:\d\d[^\]\n]*\]|\b\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d)?(?:[.,]\d+)?(?:Z|[+-]\d\d:?\d\d)?`, { color: 'blue' }],
  ['string', String.raw`"(?:[^"\\\n]|\\.)*"`, { color: 'green' }],
  ['error', String.raw`\b(?:ERROR|FATAL|SEVERE|CRITICAL|PANIC)\b|\b[\w.$]*(?:Exception|Error)\b`, { color: 'red', bold: true }],
  ['warn', String.raw`\bWARN(?:ING)?\b`, { color: 'yellow', bold: true }],
  ['info', String.raw`\b(?:INFO|NOTICE)\b`, { color: 'green' }],
  ['debug', String.raw`\b(?:DEBUG|TRACE)\b`, { color: 'gray' }],
  ['keyword', String.raw`\b(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|CONNECT)\b|\bCaused by:`, { color: 'magenta' }],
  ['url', String.raw`\b[a-z][\w+.-]*://[^\s"'<>]+`, { color: 'cyan', underline: true }],
  ['key', String.raw`\b[\w.-]+(?==[^=\s])`, { color: 'cyan' }],
  ['number', String.raw`\b\d+(?:\.\d+)*(?::\d+)?\b`, { color: 'yellow' }],
];

const PATTERN = new RegExp(TOKENS.map(([name, pattern]) => `(?<${name}>${pattern})`).join('|'), 'g');
const STYLES = Object.fromEntries(TOKENS.map(([name, , style]) => [name, style]));

/** Coloured spans of a log line, in order and not overlapping. */
export function syntaxSpans(text: string): Span[] {
  const spans: Span[] = [];
  for (const m of text.matchAll(PATTERN)) {
    const name = Object.keys(m.groups!).find((k) => m.groups![k] !== undefined)!;
    if (m[0]) spans.push({ start: m.index, end: m.index + m[0].length, style: STYLES[name]! });
  }
  return spans;
}
