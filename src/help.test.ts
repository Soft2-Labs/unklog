import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectionHelp } from './help.ts';
import { SetupError } from './kube.ts';

const where = { context: 'prod', server: 'https://k8s:6443', source: '/home/me/.kube/config' };
const firstLine = (err: unknown) => connectionHelp(err, where)?.split('\n')[0];

test('explains common connection failures', () => {
  assert.match(firstLine(Object.assign(new Error('HTTP-Code: 401\nMessage: Unauthorized'), { code: 401 }))!, /rejected your credentials/);
  assert.match(firstLine(Object.assign(new Error('spawn gke-gcloud-auth-plugin ENOENT'), { code: 'ENOENT' }))!, /plugin "gke-gcloud-auth-plugin"/);
  assert.match(firstLine(new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }))!, /name doesn't resolve/);
  assert.match(firstLine(new TypeError('fetch failed', { cause: { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' } }))!, /certificate isn't trusted/);
  assert.match(firstLine(new SetupError('no kubeconfig found'))!, /no kubeconfig found/);
});

test('includes connection details and how to choose another connection', () => {
  const text = connectionHelp(Object.assign(new Error('x'), { code: 401 }), where)!;
  assert.match(text, /server\s+https:\/\/k8s:6443/);
  assert.match(text, /--context <name>/);
});

test('leaves other errors alone', () => {
  assert.equal(connectionHelp(new Error('nothing matching "x"'), where), undefined);
  assert.equal(connectionHelp(Object.assign(new Error('x'), { code: 404 }), where), undefined);
});
