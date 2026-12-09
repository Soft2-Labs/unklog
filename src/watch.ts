import { ADD, DELETE, ERROR, ListWatch, UPDATE, type CoreV1Event, type V1Deployment, type V1Pod, type V1StatefulSet } from '@kubernetes/client-node';
import { type Kube, errorMessage } from './kube.ts';

const RETRY_MS = 3000;

export interface Selectors {
  labelSelector?: string;
  fieldSelector?: string;
}

type List = (kube: Kube, namespace: string, sel: Selectors) => Promise<{ items: unknown[] }>;

/** Watchable resources: API group path and how to list them. */
const RESOURCES: Record<string, { api: string; list: List }> = {
  pods: { api: '/api/v1', list: (kube, namespace, sel) => kube.core.listNamespacedPod({ namespace, ...sel }) },
  events: { api: '/api/v1', list: (kube, namespace, sel) => kube.core.listNamespacedEvent({ namespace, ...sel }) },
  deployments: { api: '/apis/apps/v1', list: (kube, namespace, sel) => kube.apps.listNamespacedDeployment({ namespace, ...sel }) },
  statefulsets: { api: '/apis/apps/v1', list: (kube, namespace, sel) => kube.apps.listNamespacedStatefulSet({ namespace, ...sel }) },
};

export type ResourceType = { pods: V1Pod; events: CoreV1Event; deployments: V1Deployment; statefulsets: V1StatefulSet };
export type Resource = keyof ResourceType;

/**
 * Keep a live list of namespaced objects (list, then watch from that version; the informer
 * reconnects and relists as needed). On errors, report them and retry. Returns a stop function.
 */
export function watchResource<R extends Resource>(
  kube: Kube,
  resource: R,
  namespace: string,
  selectors: Selectors,
  onChange: (items: ResourceType[R][], error?: string) => void,
): () => void {
  const { api, list: listAll } = RESOURCES[resource]!;
  const list = () => listAll(kube, namespace, selectors) as Promise<{ items: ResourceType[R][] }>;
  const path = `${api}/namespaces/${namespace}/${resource}`;
  const informer = new ListWatch(path, kube.watch, list, false, selectors.labelSelector, selectors.fieldSelector);
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;

  const emit = () => onChange([...informer.list()]);
  const retry = (err: unknown) => {
    onChange([...informer.list()], errorMessage(err));
    if (!stopped) timer = setTimeout(start, RETRY_MS);
  };
  // Emit once the initial list is in, so an empty result is reported too.
  const start = () => void informer.start().then(emit, retry);

  for (const verb of [ADD, UPDATE, DELETE] as const) informer.on(verb, emit);
  informer.on(ERROR, retry);
  start();
  return () => {
    stopped = true;
    clearTimeout(timer);
    void informer.stop();
  };
}
