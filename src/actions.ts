import { PatchStrategy, type V1Pod, setHeaderOptions } from '@kubernetes/client-node';
import type { Kube } from './kube.ts';
import { type Target, findTargets } from './targets.ts';

/** Why a pod can't be restarted, or undefined if it can: only a controller brings a deleted pod back. */
export function cannotRestart(pod: V1Pod): string | undefined {
  const owner = pod.metadata?.ownerReferences?.find((o) => o.controller);
  return owner ? undefined : 'it has no controller, so deleting it would not bring it back';
}

/** Restart a pod the Kubernetes way: delete it and let its controller create a new one. */
export async function restartPod(kube: Kube, pod: V1Pod): Promise<void> {
  await kube.core.deleteNamespacedPod({ name: pod.metadata!.name!, namespace: pod.metadata!.namespace! });
}

/**
 * The deployment that owns a pod (through its ReplicaSet). A restarted deployment pod comes back
 * under a new name, so the view switches to the deployment to keep showing it.
 */
export async function owningDeployment(kube: Kube, pod: V1Pod): Promise<Target | undefined> {
  const namespace = pod.metadata!.namespace!;
  const rs = pod.metadata?.ownerReferences?.find((o) => o.controller && o.kind === 'ReplicaSet');
  if (!rs) return undefined;
  const replicaSet = await kube.apps.readNamespacedReplicaSet({ name: rs.name, namespace });
  const deployment = replicaSet.metadata?.ownerReferences?.find((o) => o.kind === 'Deployment');
  if (!deployment) return undefined;
  return (await findTargets(kube, `deploy/${deployment.name}`, namespace)).find((t) => t.name === deployment.name);
}

const mergePatch = setHeaderOptions('Content-Type', PatchStrategy.MergePatch);

/** Replace a workload's pods gradually, like `kubectl rollout restart`: change an annotation of the pod template. */
export async function rolloutRestart(kube: Kube, target: Target): Promise<void> {
  const annotations = { 'kubectl.kubernetes.io/restartedAt': new Date().toISOString() };
  const request = { name: target.name, namespace: target.namespace, body: { spec: { template: { metadata: { annotations } } } } };
  if (target.kind === 'deployment') await kube.apps.patchNamespacedDeployment(request, mergePatch);
  else if (target.kind === 'statefulset') await kube.apps.patchNamespacedStatefulSet(request, mergePatch);
}

/** Set a workload's number of replicas, like `kubectl scale`. */
export async function scale(kube: Kube, target: Target, replicas: number): Promise<void> {
  const request = { name: target.name, namespace: target.namespace, body: { spec: { replicas } } };
  if (target.kind === 'deployment') await kube.apps.patchNamespacedDeploymentScale(request, mergePatch);
  else if (target.kind === 'statefulset') await kube.apps.patchNamespacedStatefulSetScale(request, mergePatch);
}
