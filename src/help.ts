import { SetupError, errorMessage } from './kube.ts';

/** What we know about the connection that failed. */
export interface Where {
  source?: string;
  context?: string;
  server?: string;
}

interface Problem {
  what: string;
  /** Shown only for setup problems: how to point unklog at a kubeconfig. */
  advice?: string[];
}

const NETWORK: Record<string, string> = {
  ENOTFOUND: "the server's name doesn't resolve",
  EAI_AGAIN: "the server's name doesn't resolve",
  ECONNREFUSED: 'nothing answers at that address',
  ECONNRESET: 'the connection was cut',
  UND_ERR_SOCKET: 'the connection was cut',
  ETIMEDOUT: 'the connection timed out',
  UND_ERR_CONNECT_TIMEOUT: 'the connection timed out',
  EHOSTUNREACH: 'no network route to the server',
  ENETUNREACH: 'no network route to the server',
};
const TLS = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS|ERR_SSL/;

/** Work out why the connection failed, or undefined for errors that are not about the connection. */
function diagnose(err: unknown): Problem | undefined {
  const e = err as { code?: unknown; message?: string; cause?: { code?: string } };
  const cause = e?.cause?.code ?? '';

  if (err instanceof SetupError) {
    const advice = err.advice.length
      ? err.advice
      : ['unklog reads the same kubeconfig as kubectl, from the first of:', '  --kubeconfig <file>', '  $KUBECONFIG', '  ~/.kube/config'];
    return { what: err.message, advice };
  }
  if (e?.code === 401) {
    return { what: 'the cluster rejected your credentials (401 Unauthorized)' };
  }
  if (e?.code === 403) {
    return { what: `you aren't allowed to read this (403 Forbidden): ${errorMessage(err)}` };
  }
  const plugin = e?.code === 'ENOENT' ? /spawn (\S+) ENOENT/.exec(e.message ?? '')?.[1] : undefined;
  if (plugin) {
    return { what: `the credential plugin "${plugin}" from your kubeconfig isn't installed` };
  }
  if (TLS.test(cause)) {
    return { what: `the API server's certificate isn't trusted (${cause})` };
  }
  if (NETWORK[cause] || e?.message === 'fetch failed') {
    return { what: `can't reach the API server: ${NETWORK[cause] ?? errorMessage(err)}` };
  }
  return undefined;
}

/** A message for people: the problem, the connection used, and how to choose another; undefined if not a connection problem. */
export function connectionHelp(err: unknown, where: Where): string | undefined {
  const problem = diagnose(err);
  if (!problem) return undefined;
  const details = (
    [
      ['context', where.context],
      ['server', where.server],
      ['kubeconfig', where.source],
    ] as const
  )
    .filter(([, value]) => value)
    .map(([key, value]) => `  ${key.padEnd(11)}${value}`);
  return [
    `unklog: can't connect to Kubernetes: ${problem.what}.`,
    ...(details.length ? ['', ...details] : []),
    ...(problem.advice?.length ? ['', ...problem.advice] : []),
    '',
    'Choose the connection like you would with kubectl:',
    '  unklog --context <name> <query>      another context (see: kubectl config get-contexts)',
    '  unklog --kubeconfig <file> <query>   another kubeconfig file',
    '  KUBECONFIG=<file> unklog <query>     the same, from the environment',
  ].join('\n');
}
