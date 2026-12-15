import { spawnSync } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';

/** The k2ools unklog hands a pod to: D diagnoses its network with kdiag, F opens its files with file2pod. */
export const TOOLS = {
  kdiag: { key: 'D', npm: '@soft2labs/kdiag' },
  file2pod: { key: 'F', npm: '@soft2labs/file2pod' },
} as const;
export type Tool = keyof typeof TOOLS;

/** A pod to open in another tool, and how to reach its cluster. */
export interface Handoff {
  tool: Tool;
  namespace: string;
  pod: string;
  /** The focused panel's container (file2pod shows its files). */
  container?: string;
  context: string;
  kubeconfig?: string;
}

export const installHint = (tool: Tool) =>
  `${TOOLS[tool].key} needs ${tool}: npm install -g ${TOOLS[tool].npm}, or kubectl krew install soft2/${tool} (${tool}.soft2.ai)`;

/** A tool on the PATH: the command itself, or its kubectl plugin (installed by krew). */
export function findTool(tool: Tool, path = process.env.PATH ?? ''): string | undefined {
  const extensions = process.platform === 'win32' ? ['.exe', '.cmd'] : [''];
  for (const name of [tool, `kubectl-${tool}`]) {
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

export const toolArgs = (h: Handoff): string[] => [
  '-n', h.namespace,
  '--context', h.context,
  ...(h.kubeconfig ? ['--kubeconfig', h.kubeconfig] : []),
  ...(h.tool === 'file2pod' && h.container ? ['-c', h.container] : []),
  h.pod,
];

/** Run the tool in this terminal until it quits; what went wrong, if it failed. */
export function runTool(command: string, h: Handoff): string | undefined {
  // stderr is kept for the error message: the tools draw their screens on stdout.
  const result = spawnSync(command, toolArgs(h), { stdio: ['inherit', 'inherit', 'pipe'], encoding: 'utf8', shell: process.platform === 'win32' });
  if (result.error) return `${h.tool} didn't start: ${result.error.message}`;
  if (!result.status) return undefined;
  const lines = result.stderr.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
  return lines.at(-1) ?? `${h.tool} exited with status ${result.status}`;
}
