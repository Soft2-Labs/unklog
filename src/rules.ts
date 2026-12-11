import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

/** Where a piece of text comes from: container logs, Kubernetes events, or pod/container status. */
export type Source = 'logs' | 'events' | 'status';

export interface Rule {
  id: string;
  title: string;
  severity: 'error' | 'warning';
  sources: Source[];
  priority: number;
  match: RegExp[];
  why?: string;
  check: string[];
}

/** A rule that matched a line, with the character range that triggered it. */
export interface Hit {
  rule: Rule;
  start: number;
  end: number;
}

export type Classify = (source: Source, text: string) => Hit | undefined;

/** Built-in rules (file name → YAML) compiled into a standalone executable by scripts/compile.ts. */
declare const UNKLOG_RULES: Record<string, string> | undefined;
const EMBEDDED = typeof UNKLOG_RULES === 'object' ? UNKLOG_RULES : undefined;
/** Otherwise: next to the code (npm package, source checkout), else where the .deb/.rpm installs them. */
const BUILTIN_DIR = EMBEDDED ? undefined : [fileURLToPath(new URL('../rules/', import.meta.url)), '/usr/share/unklog/rules'].find(existsSync);
const USER_DIR = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'unklog', 'rules');

/** Load built-in rules, then user rules, then extra dirs; a later rule with the same id replaces an earlier one. */
export function loadRules(extraDirs: string[] = []): Rule[] {
  const byId = new Map<string, Rule>();
  const embedded = Object.entries(EMBEDDED ?? {}).sort(([a], [b]) => a.localeCompare(b));
  for (const [file, text] of embedded) for (const rule of parseRules(text, file)) byId.set(rule.id, rule);
  for (const dir of extraDirs) if (!existsSync(dir)) throw new Error(`--rules: no directory "${dir}"`);
  for (const dir of [BUILTIN_DIR, USER_DIR, ...extraDirs]) {
    if (!dir) continue;
    for (const rule of readDir(dir)) byId.set(rule.id, rule);
  }
  return [...byId.values()].sort((a, b) => b.priority - a.priority);
}

function readDir(dir: string): Rule[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /\.ya?ml$/.test(f))
    .sort()
    .flatMap((f) => parseRules(readFileSync(join(dir, f), 'utf8'), join(dir, f)));
}

export function parseRules(text: string, origin = 'rules'): Rule[] {
  const docs: unknown = parse(text) ?? [];
  if (!Array.isArray(docs)) throw new Error(`${origin}: expected a list of rules`);
  return docs.map((raw, i) => {
    const r = raw as Record<string, unknown>;
    const where = `${origin}[${i}]`;
    if (typeof r.id !== 'string' || typeof r.title !== 'string') throw new Error(`${where}: "id" and "title" are required`);
    const match = [r.match ?? []].flat();
    if (match.length === 0) throw new Error(`${where}: "match" needs at least one pattern`);
    // An unquoted pattern containing ": " parses as a map, which would compile to a regex matching almost anything.
    const bad = match.find((p) => typeof p !== 'string');
    if (bad !== undefined) throw new Error(`${where}: pattern ${JSON.stringify(bad)} is not a string (quote it)`);
    return {
      id: r.id,
      title: r.title,
      severity: r.severity === 'warning' ? 'warning' : 'error',
      sources: r.sources ? ([r.sources].flat() as Source[]) : ['logs', 'events', 'status'],
      priority: Number(r.priority ?? 0),
      match: match.map((p) => new RegExp(String(p), 'i')),
      why: typeof r.why === 'string' ? r.why.trim() : undefined,
      check: [r.check ?? []].flat().map(String),
    };
  });
}

/** Build a classifier returning the first (highest priority) rule that matches a text from a source. */
export function classifier(rules: Rule[]): Classify {
  return (source, text) => {
    for (const rule of rules) {
      if (!rule.sources.includes(source)) continue;
      for (const re of rule.match) {
        const m = re.exec(text);
        if (m) return { rule, start: m.index, end: m.index + m[0].length };
      }
    }
    return undefined;
  };
}
