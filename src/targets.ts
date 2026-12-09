import type { V1LabelSelector, V1Pod } from '@kubernetes/client-node';
import { type Kube, isForbidden } from './kube.ts';

export type Kind = 'pod' | 'deployment' | 'statefulset';

/** Something the user can open: a pod, or a workload whose pods are found with `selector`. */
export interface Target {
  kind: Kind;
  namespace: string;
  name: string;
  status: string;
  healthy: boolean;
  created?: Date;
  selector?: string;
}

const KIND_ALIASES: Record<string, Kind> = {
  po: 'pod', pod: 'pod', pods: 'pod',
  deploy: 'deployment', deployment: 'deployment', deployments: 'deployment',
  sts: 'statefulset', statefulset: 'statefulset', statefulsets: 'statefulset',
};

/** "deploy/api" → { kind: deployment, name: api }; a bare query means pods. */
export function parseQuery(query: string): { kind: Kind; name: string } {
  const slash = query.indexOf('/');
  if (slash < 0) return { kind: 'pod', name: query };
  const kind = KIND_ALIASES[query.slice(0, slash).toLowerCase()];
  if (!kind) throw new Error(`unknown kind "${query.slice(0, slash)}" (use po/, deploy/ or sts/)`);
  return { kind, name: query.slice(slash + 1) };
}

/** Find targets whose name contains the query, in one namespace or in all namespaces the user can read. */
export async function findTargets(kube: Kube, query: string, namespace?: string): Promise<Target[]> {
  const { kind, name } = parseQuery(query);
  const all = namespace ? await list(kube, kind, namespace) : await listEverywhere(kube, kind);
  const found = all.filter((t) => t.name.includes(name));
  const exact = found.filter((t) => t.name === name);
  return sortTargets(exact.length === 1 ? exact : found);
}

/** Unhealthy first, then by namespace and name. */
export function sortTargets<T extends { healthy: boolean; namespace: string; name: string }>(items: T[]): T[] {
  return [...items].sort(
    (a, b) => Number(a.healthy) - Number(b.healthy) || a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name),
  );
}

/** List across the cluster in one call; without that permission, fall back to each readable namespace. */
async function listEverywhere(kube: Kube, kind: Kind): Promise<Target[]> {
  try {
    return await list(kube, kind);
  } catch (err) {
    if (!isForbidden(err)) throw err;
  }
  let namespaces: string[];
  try {
    namespaces = (await kube.core.listNamespace()).items.map((n) => n.metadata!.name!);
  } catch (err) {
    if (!isForbidden(err)) throw err;
    namespaces = [kube.defaultNamespace ?? 'default'];
  }
  const results = await Promise.allSettled(namespaces.map((ns) => list(kube, kind, ns)));
  return results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
}

async function list(kube: Kube, kind: Kind, namespace?: string): Promise<Target[]> {
  const { core, apps } = kube;
  if (kind === 'pod') {
    const pods = namespace ? await core.listNamespacedPod({ namespace }) : await core.listPodForAllNamespaces();
    return pods.items.map(podTarget);
  }
  const workloads =
    kind === 'deployment'
      ? namespace ? await apps.listNamespacedDeployment({ namespace }) : await apps.listDeploymentForAllNamespaces()
      : namespace ? await apps.listNamespacedStatefulSet({ namespace }) : await apps.listStatefulSetForAllNamespaces();
  return workloads.items.map((w) => {
    const ready = w.status?.readyReplicas ?? 0;
    const want = w.spec?.replicas ?? 1;
    return {
      kind,
      namespace: w.metadata!.namespace!,
      name: w.metadata!.name!,
      status: `${ready}/${want} ready`,
      healthy: ready >= want,
      created: w.metadata?.creationTimestamp,
      selector: selectorString(w.spec?.selector),
    };
  });
}

export function podTarget(pod: V1Pod): Target {
  return {
    kind: 'pod',
    namespace: pod.metadata!.namespace!,
    name: pod.metadata!.name!,
    status: podStatus(pod),
    healthy: podHealthy(pod),
    created: pod.metadata?.creationTimestamp,
  };
}

/** Short status like kubectl's STATUS column. */
export function podStatus(pod: V1Pod): string {
  if (pod.metadata?.deletionTimestamp) return 'Terminating';
  if (pod.status?.reason) return pod.status.reason;
  const statuses = [...(pod.status?.initContainerStatuses ?? []), ...(pod.status?.containerStatuses ?? [])];
  for (const s of statuses) {
    const reason = s.state?.waiting?.reason ?? (s.state?.terminated?.exitCode ? s.state.terminated.reason : undefined);
    if (reason) return reason;
  }
  const phase = pod.status?.phase ?? 'Unknown';
  return phase === 'Running' && !podHealthy(pod) ? 'Running · not ready' : phase;
}

export function podHealthy(pod: V1Pod): boolean {
  const phase = pod.status?.phase;
  if (phase === 'Succeeded') return true;
  return phase === 'Running' && !pod.metadata?.deletionTimestamp && (pod.status?.containerStatuses ?? []).every((s) => s.ready);
}

/** Turn a label selector object into the string form the API accepts. */
export function selectorString(sel?: V1LabelSelector): string {
  const parts = Object.entries(sel?.matchLabels ?? {}).map(([k, v]) => `${k}=${v}`);
  for (const e of sel?.matchExpressions ?? []) {
    const values = `(${(e.values ?? []).join(',')})`;
    if (e.operator === 'In') parts.push(`${e.key} in ${values}`);
    else if (e.operator === 'NotIn') parts.push(`${e.key} notin ${values}`);
    else if (e.operator === 'Exists') parts.push(e.key);
    else if (e.operator === 'DoesNotExist') parts.push(`!${e.key}`);
  }
  return parts.join(',');
}
