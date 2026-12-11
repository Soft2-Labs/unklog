// Shell completion. `unklog __complete <word…>` prints the candidates for the last word, one per line,
// then `:<directive>`: the protocol kubectl uses for a plugin's kubectl_complete-<name> helper (Cobra's).
import { chmodSync, existsSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { KubeConfig } from '@kubernetes/client-node';
import { connect, expandHome } from './kube.ts';
import { findTargets, parseQuery } from './targets.ts';

/** Cobra's directives: 2 = no space after the word, 4 = no file names. */
const NO_SPACE = 2;
const NO_FILES = 4;

const FLAGS = ['--namespace', '--context', '--kubeconfig', '--tail', '--since', '--rules', '--help', '--version'];
const VALUE_FLAGS: Record<string, string> = { '-n': 'namespace', '--namespace': 'namespace', '--context': 'context', '--kubeconfig': 'kubeconfig' };
const KINDS = ['deploy/', 'sts/'];

/** What the last word is: a flag, a flag's value, or the query; with the connection flags given before it. */
export function parseWords(words: string[]) {
  const cur = words.at(-1) ?? '';
  const prev = words.at(-2);
  const flags: Record<string, string> = {};
  for (let i = 0; i < words.length - 1; i++) {
    const [flag, value] = words[i]!.split(/=(.*)/s);
    const name = VALUE_FLAGS[flag!];
    if (name) flags[name] = value ?? words[++i] ?? '';
  }
  const expects = prev && !prev.includes('=') ? VALUE_FLAGS[prev] : undefined;
  return { cur, expects: expects ?? (cur.startsWith('-') ? 'flag' : 'query'), flags };
}

/** Candidates starting with `cur`, and the directive (no space when every candidate is a kind prefix). */
export function reply(cur: string, candidates: string[], directive = NO_FILES): string {
  const found = [...new Set(candidates)].filter((c) => c.startsWith(cur));
  if (found.length && found.every((c) => c.endsWith('/'))) directive |= NO_SPACE;
  return [...found, `:${directive}`].join('\n') + '\n';
}

export async function complete(words: string[]): Promise<string> {
  const { cur, expects, flags } = parseWords(words);
  if (expects === 'flag') return reply(cur, FLAGS);
  if (expects === 'kubeconfig') return ':0\n'; // file names
  const kubeconfig = flags.kubeconfig && expandHome(flags.kubeconfig);
  if (expects === 'context') {
    const kc = new KubeConfig();
    if (kubeconfig) kc.loadFromFile(kubeconfig);
    else kc.loadFromDefault();
    return reply(cur, kc.getContexts().map((c) => c.name));
  }
  const kube = connect({ kubeconfig, context: flags.context });
  if (expects === 'namespace') return reply(cur, (await kube.core.listNamespace()).items.map((n) => n.metadata!.name!));
  // A query: pod names, or deploy/<name>, sts/<name> once a kind is typed.
  const slash = cur.indexOf('/');
  if (slash < 0) return reply(cur, [...KINDS, ...(await findTargets(kube, '', flags.namespace)).map((t) => t.name)]);
  parseQuery(cur); // an unknown kind throws
  const kind = cur.slice(0, slash + 1);
  return reply(cur, (await findTargets(kube, kind, flags.namespace)).map((t) => kind + t.name));
}

/** Completion for a slow or unreachable cluster gives up instead of hanging the shell. */
export function completeWithin(words: string[], ms = 5000): Promise<string> {
  const timeout = new Promise<string>((resolve) => setTimeout(() => resolve(`:${NO_FILES}\n`), ms).unref());
  return Promise.race([complete(words).catch(() => `:${NO_FILES}\n`), timeout]);
}

const BASH = `# unklog completion for bash: add  source <(unklog completion bash)  to ~/.bashrc
_unklog() {
  local out directive IFS=$'\\n'
  out=$("\${COMP_WORDS[0]}" __complete "\${COMP_WORDS[@]:1:COMP_CWORD}" 2>/dev/null) || return
  directive=\${out##*:}
  out=\${out%:*}
  (( directive & 2 )) && compopt -o nospace
  (( directive & 4 )) || compopt -o default
  COMPREPLY=($out)
}
complete -F _unklog unklog unk`;

const ZSH = `# unklog completion for zsh: add  source <(unklog completion zsh)  to ~/.zshrc, after compinit
_unklog() {
  local out directive
  local -a lines
  out=$(\${words[1]} __complete "\${(@)words[2,CURRENT]}" 2>/dev/null) || return
  lines=("\${(@f)out}")
  directive=\${lines[-1]#:}
  lines=("\${(@)lines[1,-2]}")
  if (( directive & 4 || \${#lines} )); then
    if (( directive & 2 )); then compadd -S '' -- $lines; else compadd -- $lines; fi
  else
    _files
  fi
}
compdef _unklog unklog unk`;

/** kubectl unk, and completion for kubectl unklog / kubectl unk: helpers next to the kubectl-unklog plugin. */
function kubectlSetup(): string {
  if (process.platform === 'win32') throw new Error('completion kubectl is not available on Windows');
  const dirs = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  const dir = dirs.find((d) => existsSync(join(d, 'kubectl-unklog')));
  if (!dir) throw new Error('kubectl-unklog is not on your PATH: install the plugin first (kubectl krew install soft2/unklog)');
  const files = {
    'kubectl-unk': 'exec kubectl-unklog "$@"',
    'kubectl_complete-unklog': 'exec kubectl-unklog __complete "$@"',
    'kubectl_complete-unk': 'exec kubectl-unklog __complete "$@"',
  };
  for (const [name, command] of Object.entries(files)) {
    writeFileSync(join(dir, name), `#!/bin/sh\n# written by: unklog completion kubectl\n${command}\n`);
    chmodSync(join(dir, name), 0o755);
  }
  return [
    `wrote ${Object.keys(files).join(', ')} to ${dir}`,
    'kubectl unk now runs unklog, and kubectl unklog / kubectl unk complete pod names',
    '(with kubectl completion enabled: source <(kubectl completion bash) in ~/.bashrc).',
    `Remove them with: rm ${Object.keys(files).map((f) => join(dir, f)).join(' ')}`,
  ].join('\n');
}

export function completion(shell?: string): string {
  if (shell === 'bash') return BASH;
  if (shell === 'zsh') return ZSH;
  if (shell === 'kubectl') return kubectlSetup();
  throw new Error('usage: unklog completion bash|zsh|kubectl');
}
