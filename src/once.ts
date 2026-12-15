import type { V1Deployment, V1Pod, V1StatefulSet } from '@kubernetes/client-node';
import { type Kube, type Target, podHealthy, podStatus } from 'k2ools-commons';
import type { Line } from './lines.ts';
import { parse, restartSeparator, streamKey } from './logs.ts';
import type { Classify } from './rules.ts';
import { type Issue, type PanelData, containerPanels, containersOf, eventsPanel, findIssues, location } from './ui/model.ts';

export type Output = 'text' | 'json';
/** A container's state at a glance: running and ready (or done), starting or not ready, failing. */
type Level = 'ok' | 'warning' | 'error';
const LEVELS: Record<string, Level> = { green: 'ok', yellow: 'warning', red: 'error' };

/** Everything --once prints, as JSON with -o json. */
export interface Report {
  context: string;
  target: { kind: Target['kind']; namespace: string; name: string };
  /** Every pod is healthy, the workload has its replicas ready, and no error was found. */
  ok: boolean;
  /** Why it isn't OK, one line each; empty when it is. */
  problems: string[];
  workload?: { desired: number; ready: number; upToDate: number; available: number };
  pods: { name: string; status: string; healthy: boolean; restarts: number; containers: { name: string; init: boolean; state: string; level: Level }[] }[];
  /** Warning events and pod-level status that explains a stuck pod. */
  warnings: string[];
  issues: { severity: 'error' | 'warning'; title: string; where: string; line: string; count: number; why?: string; check: string[] }[];
}

export interface Facts {
  target: Target;
  pods: V1Pod[];
  workload?: V1Deployment | V1StatefulSet;
  panels: PanelData[];
  issues: Issue[];
}

/** What the screen would show, read once: pods, workload, events, and each container's logs (previous run included). */
async function gather(kube: Kube, target: Target, classify: Classify, tail: number, sinceSeconds?: number): Promise<Facts> {
  const { namespace } = target;
  const isPod = target.kind === 'pod';
  const selector = isPod ? { fieldSelector: `metadata.name=${target.name}` } : { labelSelector: target.selector };
  const [pods, events, workload] = await Promise.all([
    kube.core.listNamespacedPod({ namespace, ...selector }).then((l) => l.items),
    kube.core.listNamespacedEvent({ namespace }).then((l) => l.items, () => []),
    target.kind === 'deployment'
      ? kube.apps.readNamespacedDeployment({ namespace, name: target.name })
      : target.kind === 'statefulset'
        ? kube.apps.readNamespacedStatefulSet({ namespace, name: target.name })
        : undefined,
  ]);
  pods.sort((a, b) => Number(podHealthy(a)) - Number(podHealthy(b)) || a.metadata!.name!.localeCompare(b.metadata!.name!));

  const logs = new Map<string, Line[]>();
  await Promise.all(
    pods.flatMap((pod) =>
      containersOf(pod).map(async ({ name: container, status }) => {
        const name = pod.metadata!.name!;
        const read = (previous: boolean) =>
          kube.core.readNamespacedPodLog({ namespace, name, container, previous, timestamps: true, tailLines: tail, sinceSeconds }).catch(() => '');
        const prev = status?.restartCount ? [...parse(await read(true), 'prev', classify), restartSeparator(status, classify)] : [];
        const current = status?.state?.running || status?.state?.terminated ? parse(await read(false), 'log', classify) : [];
        logs.set(streamKey({ pod: name, container }), [...prev, ...current]);
      }),
    ),
  );

  const owns = (name: string) => !isPod && (name === target.name || name.startsWith(`${target.name}-`));
  const panels = [
    ...pods.flatMap((pod) => containerPanels(pod, (key) => logs.get(key) ?? [], classify, { label: isPod ? undefined : pod.metadata!.name! })),
    eventsPanel(events, pods, owns, classify, !isPod),
  ];
  return { target, pods, workload, panels, issues: findIssues(panels) };
}

export function report(context: string, { target, pods, workload, panels, issues }: Facts): Report {
  const st = workload?.status;
  const desired = workload?.spec?.replicas ?? 1;
  const problems: string[] = [];
  if (!pods.length) problems.push(target.kind === 'pod' ? 'the pod is gone' : 'no pods');
  if (workload && (st?.readyReplicas ?? 0) < desired) problems.push(`${st?.readyReplicas ?? 0} of ${desired} replicas ready`);
  // Unhealthy pods by status: "pod api-1 is CrashLoopBackOff", "3 pods are Pending".
  const unhealthy = new Map<string, string[]>();
  for (const pod of pods) if (!podHealthy(pod)) unhealthy.set(podStatus(pod), [...(unhealthy.get(podStatus(pod)) ?? []), pod.metadata!.name!]);
  for (const [status, names] of unhealthy) problems.push(names.length === 1 ? `pod ${names[0]} is ${status}` : `${names.length} pods are ${status}`);
  const errors = issues.filter((i) => i.rule.severity === 'error');
  if (errors.length) problems.push(`${errors.length} error${errors.length > 1 ? 's' : ''}: ${errors.map((i) => i.rule.title).join(', ')}`);

  const events = panels.at(-1)!;
  return {
    context,
    target: { kind: target.kind, namespace: target.namespace, name: target.name },
    ok: !problems.length,
    problems,
    ...(workload ? { workload: { desired, ready: st?.readyReplicas ?? 0, upToDate: st?.updatedReplicas ?? 0, available: st?.availableReplicas ?? 0 } } : {}),
    pods: pods.map((pod) => {
      const name = pod.metadata!.name!;
      const containers = containersOf(pod).map((c) => {
        const panel = panels.find((p) => p.id === streamKey({ pod: name, container: c.name }));
        return { name: c.name, init: c.init, state: panel?.state ?? 'unknown', level: LEVELS[panel?.color ?? ''] ?? 'warning' };
      });
      const restarts = (pod.status?.containerStatuses ?? []).reduce((n, c) => n + c.restartCount, 0);
      return { name, status: podStatus(pod), healthy: podHealthy(pod), restarts, containers };
    }),
    warnings: events.lines.filter((l) => l.text.startsWith('⚠ ') || l.kind === 'info').map((l) => l.text.replace(/^⚠ /, '')),
    issues: issues.map((i) => ({
      severity: i.rule.severity,
      title: i.rule.title,
      where: location(i, panels),
      line: panels.find((p) => p.id === i.panelId)?.lines[i.index]?.text ?? '',
      count: i.count,
      ...(i.rule.why ? { why: i.rule.why } : {}),
      check: i.rule.check,
    })),
  };
}

const ICONS: Record<Level, [number, string]> = { ok: [32, '✔'], warning: [33, '●'], error: [31, '✖'] };
const cut = (text: string, width = 160) => (text.length > width ? `${text.slice(0, width - 1)}…` : text);

/** The report as lines for a terminal or a CI log: workload, pods and containers, warnings, issues, then OK or NOK. */
export function formatText(r: Report, color: boolean): string {
  const paint = (code: number, text: string) => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
  const kind = r.target.kind === 'pod' ? '' : `${r.target.kind === 'deployment' ? 'deploy' : 'sts'}/`;
  const lines = [paint(1, `unklog ${r.target.namespace}/${kind}${r.target.name} · ctx ${r.context}`)];
  if (r.workload) {
    const w = r.workload;
    lines.push(`${r.target.kind} ${r.target.name}: ${w.desired} desired · ${w.ready} ready · ${w.upToDate} up to date · ${w.available} available`);
  }
  lines.push(paint(36, 'pods'));
  if (!r.pods.length) lines.push('  none');
  for (const pod of r.pods) {
    lines.push(`  ${paint(pod.healthy ? 32 : 31, '●')} ${pod.name}  ${pod.status}${pod.restarts ? ` · ${pod.restarts} restarts` : ''}`);
    for (const c of pod.containers) lines.push(`      ${paint(...ICONS[c.level])} ${(c.init ? `init:${c.name}` : c.name).padEnd(20)} ${c.state}`);
  }
  if (r.warnings.length) {
    lines.push(paint(36, 'warnings'));
    for (const w of r.warnings) lines.push(`  ${paint(33, '⚠')} ${cut(w)}`);
  }
  lines.push(paint(36, 'issues'));
  if (!r.issues.length) lines.push('  no known issues detected');
  for (const i of r.issues) {
    const [icon, code] = i.severity === 'error' ? ['✖', 31] : ['⚠', 33];
    lines.push(`  ${paint(code, icon)} ${paint(1, i.title)}  ${i.where}${i.count > 1 ? ` (${i.count} lines)` : ''}`);
    lines.push(`      ${paint(2, cut(i.line.trim()))}`);
    if (i.why) lines.push(`      why: ${i.why.replace(/\s+/g, ' ')}`);
    i.check.forEach((c, n) => lines.push(`      ${n ? '      ' : 'check:'} • ${c}`));
  }
  const warnings = r.issues.filter((i) => i.severity === 'warning').length;
  const summary = r.ok ? [`${r.pods.length} pod${r.pods.length === 1 ? '' : 's'} healthy`, warnings && `${warnings} warning${warnings > 1 ? 's' : ''}`] : r.problems;
  lines.push('', `${r.ok ? paint(32, 'OK') : paint(31, 'NOK')}  ${summary.filter(Boolean).join(' · ')}`);
  return lines.join('\n');
}

/** Look at the target once without the screen, print the report, and return the exit code: 0 OK, 1 NOK. */
export async function runOnce(kube: Kube, target: Target, classify: Classify, tail: number, sinceSeconds: number | undefined, output: Output): Promise<number> {
  const r = report(kube.context, await gather(kube, target, classify, tail, sinceSeconds));
  const color = output === 'text' && !!process.stdout.isTTY && !process.env.NO_COLOR;
  console.log(output === 'json' ? JSON.stringify(r, null, 2) : formatText(r, color));
  return r.ok ? 0 : 1;
}
