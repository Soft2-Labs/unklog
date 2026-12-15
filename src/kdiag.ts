import { spawnSync } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';

/** A pod to diagnose with kdiag, and how to reach its cluster. */
export interface Handoff {
  namespace: string;
  pod: string;
  context: string;
  kubeconfig?: string;
}

export const INSTALL_KDIAG = "D needs kdiag: npm install -g @soft2labs/kdiag, or kubectl krew install soft2/kdiag (kdiag.soft2.ai)";

/** kdiag on the PATH: the command itself, or its kubectl plugin (installed by krew). */
export function findKdiag(path = process.env.PATH ?? ''): string | undefined {
  const extensions = process.platform === 'win32' ? ['.exe', '.cmd'] : [''];
  for (const name of ['kdiag', 'kubectl-kdiag']) {
    for (const dir of path.split(delimiter).filter(Boolean)) {
      for (const ext of extensions) {
        try {
          accessSync(join(dir, name + ext), constants.X_OK);
          return join(dir, name + ext);
        } catch {}
      }
    }
  }
  return undefined;
}

export const kdiagArgs = (h: Handoff): string[] => ['-n', h.namespace, '--context', h.context, ...(h.kubeconfig ? ['--kubeconfig', h.kubeconfig] : []), h.pod];

/** Run kdiag in this terminal until it quits; what went wrong, if it failed. */
export function runKdiag(command: string, h: Handoff): string | undefined {
  // stderr is kept for the error message: kdiag's screen is on stdout.
  const result = spawnSync(command, kdiagArgs(h), { stdio: ['inherit', 'inherit', 'pipe'], encoding: 'utf8', shell: process.platform === 'win32' });
  if (result.error) return `kdiag didn't start: ${result.error.message}`;
  if (!result.status) return undefined;
  const lines = result.stderr.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
  return lines.at(-1) ?? `kdiag exited with status ${result.status}`;
}
