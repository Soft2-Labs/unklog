import type { V1Container, V1Deployment, V1Pod, V1StatefulSet } from '@kubernetes/client-node';
import { type Target, age, podStatus, selectorString } from 'k2ools-commons';
import type { Line } from '../lines.ts';
import { type Issue, type PanelData, location } from './model.ts';

export const INFO_ID = 'info';

type Row = [label: string, value: string | number | undefined];

/** Facts about the workload and its pods, then what the detected issues mean and what to check. */
export function infoPanel(
  target: Target,
  workload: V1Deployment | V1StatefulSet | undefined,
  pods: V1Pod[],
  issues: Issue[],
  panels: PanelData[],
): PanelData {
  const lines: Line[] = [];
  const heading = (text: string) => lines.push({ text, kind: 'sep' });
  const rows = (items: Row[]) => {
    for (const [label, value] of items) if (value !== undefined && value !== '') lines.push({ text: `${label.padEnd(17)}${value}`, kind: 'log' });
  };

  if (workload) {
    heading(`${target.kind} ${target.name}`);
    rows(workloadRows(workload, target.kind === 'deployment'));
  }
  for (const pod of pods) {
    if (lines.length) lines.push({ text: '', kind: 'log' });
    heading(`pod ${pod.metadata!.name}`);
    rows(podRows(pod));
    for (const c of [...(pod.spec?.initContainers ?? []), ...(pod.spec?.containers ?? [])]) rows(containerRows(c));
  }

  lines.push({ text: '', kind: 'log' });
  heading('issues');
  if (issues.length === 0) rows([['', 'no known issues detected']]);
  for (const issue of issues) {
    lines.push({ text: `${issue.rule.severity === 'error' ? '✖' : '⚠'} ${issue.rule.title}  (${location(issue, panels)})`, kind: 'log', hit: { rule: issue.rule, start: 0, end: 1 } });
    rows([['  why', issue.rule.why], ...issue.rule.check.map((c, i): Row => [i ? '' : '  check', `• ${c}`])]);
  }

  const errors = issues.filter((i) => i.rule.severity === 'error').length;
  return {
    id: INFO_ID,
    title: 'info',
    state: issues.length ? `${issues.length} issue${issues.length > 1 ? 's' : ''}` : 'no issues',
    color: errors ? 'red' : issues.length ? 'yellow' : 'green',
    lines,
    plain: true,
  };
}

function workloadRows(w: V1Deployment | V1StatefulSet, isDeployment: boolean): Row[] {
  const dep = isDeployment ? (w as V1Deployment) : undefined;
  const sts = isDeployment ? undefined : (w as V1StatefulSet);
  const st = w.status;
  const replicas = [
    `${w.spec?.replicas ?? 1} desired`,
    `${st?.readyReplicas ?? 0} ready`,
    `${st?.updatedReplicas ?? 0} up to date`,
    dep ? `${dep.status?.availableReplicas ?? 0} available` : `${sts?.status?.currentReplicas ?? 0} current`,
  ];
  const failing = (st?.conditions ?? []).filter((c) => (c.type === 'ReplicaFailure' ? c.status === 'True' : c.status === 'False'));
  return [
    ['replicas', replicas.join(' · ')],
    ['strategy', dep?.spec?.strategy?.type ?? sts?.spec?.updateStrategy?.type],
    ['revision', dep?.metadata?.annotations?.['deployment.kubernetes.io/revision'] ?? sts?.status?.updateRevision],
    ['selector', selectorString(w.spec?.selector)],
    ['created', ago(w.metadata?.creationTimestamp)],
    ...failing.map((c): Row => ['condition', `${c.type}: ${c.reason ?? ''} ${c.message ?? ''}`]),
  ];
}

function podRows(pod: V1Pod): Row[] {
  const st = pod.status ?? {};
  const restarts = (st.containerStatuses ?? []).reduce((n, c) => n + c.restartCount, 0);
  return [
    ['status', `${podStatus(pod)}${restarts ? ` · ${restarts} restarts` : ''}`],
    ['node', pod.spec?.nodeName && `${pod.spec.nodeName}${st.hostIP ? ` (${st.hostIP})` : ''}`],
    ['pod IP', (st.podIPs ?? []).map((ip) => ip.ip).join(', ') || st.podIP],
    ['started', ago(st.startTime)],
    ['QoS class', st.qosClass],
    ['service account', pod.spec?.serviceAccountName],
    ['owner', (pod.metadata?.ownerReferences ?? []).map((o) => `${o.kind}/${o.name}`).join(', ')],
  ];
}

function containerRows(c: V1Container): Row[] {
  const res = (kind: 'requests' | 'limits') => {
    const r = c.resources?.[kind] ?? {};
    const parts = Object.entries(r).map(([k, v]) => `${k}=${v}`);
    return parts.length ? `${kind} ${parts.join(' ')}` : '';
  };
  const ports = (c.ports ?? []).map((p) => `${p.containerPort}/${p.protocol ?? 'TCP'}`).join(' ');
  return [
    [`  ${c.name}`, c.image],
    ['', [ports && `ports ${ports}`, res('requests'), res('limits')].filter(Boolean).join(' · ')],
  ];
}

const ago = (ts?: Date) => (ts ? `${age(ts)} ago` : undefined);
