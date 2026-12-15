import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { V1Pod } from '@kubernetes/client-node';
import { logLine } from './lines.ts';
import { formatText, report } from './once.ts';
import { classifier, parseRules } from './rules.ts';
import { containerPanels, eventsPanel, findIssues } from './ui/model.ts';

const classify = classifier(parseRules(`
- id: db
  title: Database connection failed
  match: connection refused
  why: The app can't reach its database.
  check: [Its Service has endpoints]
`));

const pod = (name: string, state: 'crash' | 'ok'): V1Pod => ({
  metadata: { namespace: 'shop', name, uid: name },
  spec: { containers: [{ name: 'app' }] },
  status: {
    phase: 'Running',
    conditions: [{ type: 'Ready', status: state === 'ok' ? 'True' : 'False' }],
    containerStatuses: [
      state === 'ok'
        ? { name: 'app', image: 'x', imageID: '', ready: true, restartCount: 0, state: { running: {} } }
        : { name: 'app', image: 'x', imageID: '', ready: false, restartCount: 4, state: { waiting: { reason: 'CrashLoopBackOff' } } },
    ],
  },
});

const facts = (pods: V1Pod[], logs: string[]) => {
  const lines = logs.map((l) => logLine(l, 'log', classify));
  const panels = [...pods.flatMap((p) => containerPanels(p, () => lines, classify)), eventsPanel([], pods, () => false, classify, false)];
  return { target: { kind: 'pod' as const, namespace: 'shop', name: pods[0]!.metadata!.name!, status: '', healthy: true }, pods, panels, issues: findIssues(panels) };
};

test('report: NOK with what is wrong; the text ends with it', () => {
  const r = report('prod', facts([pod('api', 'crash')], ['2026-12-15T10:00:00Z ERROR dial tcp 10.0.0.9:5432: connect: connection refused']));
  assert.equal(r.ok, false);
  assert.deepEqual(r.problems, ['pod api is CrashLoopBackOff', '1 error: Database connection failed']);
  assert.equal(r.pods[0]!.containers[0]!.level, 'error');
  assert.deepEqual(r.issues.map((i) => [i.title, i.where, i.line]), [['Database connection failed', 'app:1', 'ERROR dial tcp 10.0.0.9:5432: connect: connection refused']]);
  const text = formatText(r, false);
  assert.match(text, /^unklog shop\/api · ctx prod\npods\n  ● api  CrashLoopBackOff · 4 restarts\n      ✖ app {18}CrashLoopBackOff · ↻ 4\n/);
  assert.match(text, /\n      why: The app can't reach its database\.\n      check: • Its Service has endpoints\n/);
  assert.match(text, /\nNOK  pod api is CrashLoopBackOff · 1 error: Database connection failed$/);
});

test('report: OK for a healthy pod without issues', () => {
  const r = report('prod', facts([pod('web', 'ok')], ['2026-12-15T10:00:00Z listening on :8080']));
  assert.equal(r.ok, true);
  assert.deepEqual(r.problems, []);
  assert.match(formatText(r, false), /\nissues\n  no known issues detected\n\nOK  1 pod healthy$/);
});
