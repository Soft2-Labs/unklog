import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { findKdiag, kdiagArgs } from './kdiag.ts';

test('findKdiag: kdiag first, then the kubectl plugin; only executables', { skip: process.platform === 'win32' }, () => {
  const [a, b] = [mkdtempSync(join(tmpdir(), 'unklog-')), mkdtempSync(join(tmpdir(), 'unklog-'))];
  assert.equal(findKdiag([a, b].join(delimiter)), undefined);
  writeFileSync(join(a, 'kdiag'), '');
  assert.equal(findKdiag(a), undefined, 'not executable');
  writeFileSync(join(b, 'kubectl-kdiag'), '');
  chmodSync(join(b, 'kubectl-kdiag'), 0o755);
  assert.equal(findKdiag([a, b].join(delimiter)), join(b, 'kubectl-kdiag'));
  chmodSync(join(a, 'kdiag'), 0o755);
  assert.equal(findKdiag([a, b].join(delimiter)), join(a, 'kdiag'));
});

test('kdiagArgs: the pod, in its namespace, on the same cluster', () => {
  assert.deepEqual(kdiagArgs({ namespace: 'prod', pod: 'api-1', context: 'c1' }), ['-n', 'prod', '--context', 'c1', 'api-1']);
  assert.deepEqual(kdiagArgs({ namespace: 'prod', pod: 'api-1', context: 'c1', kubeconfig: '/k' }), ['-n', 'prod', '--context', 'c1', '--kubeconfig', '/k', 'api-1']);
});
