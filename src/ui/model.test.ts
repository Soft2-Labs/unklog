import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Line } from '../lines.ts';
import { normTs } from '../lines.ts';
import { arrange, findLine, layoutRows, thumb } from './model.ts';

const lines = (...texts: string[]): Line[] => texts.map((text) => ({ text, kind: 'log' }));

test('layoutRows follows the end by default', () => {
  const rows = layoutRows(lines('a', 'b', 'c', 'd'), undefined, 2, 10, false);
  assert.deepEqual(rows.map((r) => r.text), ['c', 'd']);
});

test('layoutRows starts at top and fills from above near the end', () => {
  assert.deepEqual(layoutRows(lines('a', 'b', 'c', 'd'), 1, 2, 10, false).map((r) => r.text), ['b', 'c']);
  assert.deepEqual(layoutRows(lines('a', 'b', 'c', 'd'), 3, 2, 10, false).map((r) => r.text), ['c', 'd']);
});

test('layoutRows wraps long lines', () => {
  const rows = layoutRows(lines('abcdefg', 'h'), undefined, 3, 3, true);
  assert.deepEqual(rows.map((r) => [r.text, r.offset]), [['def', 3], ['g', 6], ['h', 0]]);
});

test('findLine wraps around in both directions', () => {
  const ls = lines('x', 'hit', 'y', 'hit');
  const isHit = (l: Line) => l.text === 'hit';
  assert.equal(findLine(ls, 1, 1, isHit), 3);
  assert.equal(findLine(ls, 3, 1, isHit), 1);
  assert.equal(findLine(ls, 1, -1, isHit), 3);
  assert.equal(findLine(lines('x'), 0, 1, isHit), undefined);
});

test('arrange builds a near-square grid limited by width', () => {
  assert.deepEqual(arrange([1, 2, 3, 4], 'grid', 200), [[1, 2], [3, 4]]);
  assert.deepEqual(arrange([1, 2, 3], 'grid', 200), [[1, 2], [3]]);
  assert.deepEqual(arrange([1, 2, 3], 'grid', 60), [[1], [2], [3]]);
  assert.deepEqual(arrange([1, 2], 'rows', 200), [[1], [2]]);
});

test('thumb keeps a fixed size and moves with the scroll position', () => {
  assert.deepEqual(thumb(0, 10, 100, 10), [0, 2]);
  assert.deepEqual(thumb(90, 10, 100, 10), [8, 10]);
  assert.deepEqual(thumb(45, 10, 100, 10), [4, 6]);
  assert.deepEqual(thumb(45, 10, 5000, 10), [0, 2]);
  assert.deepEqual(thumb(0, 3, 100, 4), [0, 1]);
});

test('normTs makes timestamps comparable', () => {
  assert.ok(normTs('2024-01-01T00:00:00.1Z') > normTs('2024-01-01T00:00:00.09Z'));
  assert.equal(normTs('2024-01-01T00:00:00Z'), '2024-01-01T00:00:00.000000000Z');
});

import type { CoreV1Event, V1ContainerStatus, V1Pod } from '@kubernetes/client-node';
import { classifier, loadRules } from '../rules.ts';
import { defaultPanelIds, eventsPanel, findIssues, pack, workloadPanelIds } from './model.ts';

type State = V1ContainerStatus['state'];
const status = (name: string, state: State, extra: Partial<V1ContainerStatus> = {}): V1ContainerStatus =>
  ({ name, image: 'x', imageID: '', ready: false, restartCount: 0, state, ...extra });
const pod = (phase: string, init: V1ContainerStatus[], apps: V1ContainerStatus[]): V1Pod => ({
  metadata: { name: 'p' },
  spec: { initContainers: init.map((s) => ({ name: s.name })), containers: apps.map((s) => ({ name: s.name })) },
  status: { phase, initContainerStatuses: init, containerStatuses: apps },
});
const done = { terminated: { exitCode: 0, reason: 'Completed' } } as State;
const running = { running: {} } as State;

test('defaultPanelIds: healthy pod shows only the first container', () => {
  const p = pod('Running', [status('init', done)], [status('app', running, { ready: true }), status('side', running, { ready: true })]);
  assert.deepEqual(defaultPanelIds(p, true), ['p/app']);
});

test('defaultPanelIds: failing pod shows the failing containers and events if they warn', () => {
  const crash = status('app', { waiting: { reason: 'CrashLoopBackOff' } }, { restartCount: 3 });
  const p = pod('Running', [status('init', done)], [crash, status('side', running, { ready: true })]);
  assert.deepEqual(defaultPanelIds(p, true), ['p/app', 'events']);
  assert.deepEqual(defaultPanelIds(p, false), ['p/app']);
});

test('defaultPanelIds: unfinished init containers are shown while initialising', () => {
  const p = pod('Pending', [status('init', running)], [status('app', { waiting: { reason: 'PodInitializing' } })]);
  assert.deepEqual(defaultPanelIds(p, false), ['p/init']);
});

test('defaultPanelIds: starting pod shows the first container and events', () => {
  const p = pod('Running', [status('init', done)], [status('app', running)]);
  assert.deepEqual(defaultPanelIds(p, false), ['p/app', 'events']);
});

test('defaultPanelIds: unschedulable pod shows events only', () => {
  const p = pod('Pending', [], [status('app', undefined)]);
  p.status!.containerStatuses = [];
  assert.deepEqual(defaultPanelIds(p, true), ['events']);
});

test('pack fills lines up to the width', () => {
  assert.deepEqual(pack(['aaa', 'bb', 'cccc'], (s) => s.length, 5), [['aaa', 'bb'], ['cccc']]);
});

test('workloadPanelIds opens one pod panel, and events unless the workload is fully up', () => {
  const named = (name: string, apps: V1ContainerStatus[]) => ({ ...pod('Running', [], apps), metadata: { name } });
  const crash = status('app', { waiting: { reason: 'CrashLoopBackOff' } }, { restartCount: 3 });
  const ok = (n: string) => named(n, [status('app', running, { ready: true })]);
  assert.deepEqual(workloadPanelIds([named('a', [crash, status('side', running)]), ok('b')], false), ['a/app', 'events']);
  assert.deepEqual(workloadPanelIds(['a', 'b', 'c'].map(ok), true), ['a/app']);
  assert.deepEqual(workloadPanelIds([], true), ['events']);
});

test('eventsPanel explains a pod waiting for its volume: pod, claim and status lines', () => {
  const classify = classifier(loadRules());
  const p: V1Pod = {
    metadata: { name: 'no-class', uid: 'u1' },
    spec: { containers: [{ name: 'app' }], volumes: [{ name: 'cache', persistentVolumeClaim: { claimName: 'cache' } }] },
    status: { phase: 'Pending', conditions: [{ type: 'PodScheduled', status: 'False', reason: 'Unschedulable', message: '0/1 nodes are available: pod has unbound immediate PersistentVolumeClaims.' }] },
  };
  const event = (kind: string, name: string, reason: string, message: string, uid?: string) =>
    ({ metadata: {}, type: 'Warning', reason, message, involvedObject: { kind, name, uid } }) as CoreV1Event;
  const events = [
    event('Pod', 'no-class', 'FailedScheduling', '0/1 nodes are available: pod has unbound immediate PersistentVolumeClaims.', 'u1'),
    event('PersistentVolumeClaim', 'cache', 'ProvisioningFailed', 'storageclass.storage.k8s.io "fast-ssd" not found'),
    event('PersistentVolumeClaim', 'other', 'ProvisioningFailed', 'storageclass.storage.k8s.io "x" not found'),
  ];
  const panel = eventsPanel(events, [p], () => false, classify, false);
  assert.equal(panel.lines.length, 3);
  assert.ok(panel.alert);
  assert.deepEqual(findIssues([panel]).map((i) => [i.rule.id, i.count]), [['storage-class-missing', 1], ['pvc-pending', 2]]);
});
