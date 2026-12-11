import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { AppsV1Api, CoreV1Api, KubeConfig, Log, Watch } from '@kubernetes/client-node';

export interface Kube {
  context: string;
  server: string;
  /** Namespace set on the current kubeconfig context, if any. */
  defaultNamespace?: string;
  core: CoreV1Api;
  apps: AppsV1Api;
  log: Log;
  watch: Watch;
}

/** The connection is not configured (as opposed to configured but failing). */
export class SetupError extends Error {
  readonly advice: string[];
  constructor(message: string, advice: string[] = []) {
    super(message);
    this.advice = advice;
  }
}

/** Expand a leading ~ the shell left alone, as in --kubeconfig=~/x. */
export function expandHome(path: string): string {
  return path === '~' || path.startsWith('~/') ? homedir() + path.slice(1) : path;
}

/** Where credentials come from, in kubectl's order: --kubeconfig, $KUBECONFIG, ~/.kube/config, in-cluster. */
export function kubeconfigSource(file?: string): string | undefined {
  if (file) return file;
  const env = (process.env.KUBECONFIG ?? '').split(delimiter).filter(Boolean);
  if (env.length) return env.join(delimiter);
  const home = join(homedir(), '.kube', 'config');
  if (existsSync(home)) return home;
  if (process.env.KUBERNETES_SERVICE_HOST) return 'in-cluster service account';
  return undefined;
}

export function connect(opts: { kubeconfig?: string; context?: string }): Kube {
  if (!kubeconfigSource(opts.kubeconfig)) throw new SetupError('no kubeconfig found');
  if (opts.kubeconfig && !existsSync(opts.kubeconfig)) throw new SetupError(`kubeconfig file "${opts.kubeconfig}" doesn't exist`);
  const kc = new KubeConfig();
  if (opts.kubeconfig) kc.loadFromFile(opts.kubeconfig);
  else kc.loadFromDefault();
  const listContexts = ['List the contexts you have with:', '  kubectl config get-contexts'];
  if (opts.context) {
    if (!kc.getContextObject(opts.context)) throw new SetupError(`context "${opts.context}" isn't in your kubeconfig`, listContexts);
    kc.setCurrentContext(opts.context);
  }
  const context = kc.getCurrentContext();
  const cluster = kc.getCurrentCluster();
  if (!cluster) throw new SetupError(`context "${context}" has no cluster`, listContexts);
  return {
    context,
    server: cluster.server,
    defaultNamespace: kc.getContextObject(context)?.namespace,
    core: kc.makeApiClient(CoreV1Api),
    apps: kc.makeApiClient(AppsV1Api),
    log: new Log(kc),
    watch: new Watch(kc),
  };
}

/** Readable message from a client error: the server's Status message, or the network cause. */
export function errorMessage(err: unknown): string {
  const e = err as { code?: unknown; body?: unknown; message?: string; cause?: { message?: string } };
  let body = e?.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {}
  }
  // ApiException messages look like "HTTP-Code: 401\nMessage: Unauthorized\nBody: …".
  const msg =
    (body as { message?: string } | undefined)?.message ??
    /^Message: (.*)$/m.exec(e?.message ?? '')?.[1] ??
    [e?.message ?? String(err), e?.cause?.message].filter(Boolean).join(': ');
  return typeof e?.code === 'number' ? `${msg} (HTTP ${e.code})` : msg;
}

export function isForbidden(err: unknown): boolean {
  return (err as { code?: number })?.code === 403;
}
