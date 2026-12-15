import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { findTool, toolArgs } from './handoff.ts';

test('findTool: the command first, then the kubectl plugin; only executables', { skip: process.platform === 'win32' }, () => {
  const [a, b] = [mkdtempSync(join(tmpdir(), 'unklog-')), mkdtempSync(join(tmpdir(), 'unklog-'))];
  assert.equal(findTool('kdiag', [a, b].join(delimiter)), undefined);
  writeFileSync(join(a, 'kdiag'), '');
  assert.equal(findTool('kdiag', a), undefined, 'not executable');
  writeFileSync(join(b, 'kubectl-kdiag'), '');
  chmodSync(join(b, 'kubectl-kdiag'), 0o755);
  assert.equal(findTool('kdiag', [a, b].join(delimiter)), join(b, 'kubectl-kdiag'));
  chmodSync(join(a, 'kdiag'), 0o755);
  assert.equal(findTool('kdiag', [a, b].join(delimiter)), join(a, 'kdiag'));
  assert.equal(findTool('file2pod', [a, b].join(delimiter)), undefined);
});

test('toolArgs: the pod, in its namespace, on the same cluster; file2pod also gets the container', () => {
  const h = { namespace: 'prod', pod: 'api-1', context: 'c1', container: 'app' };
  assert.deepEqual(toolArgs({ ...h, tool: 'kdiag' }), ['-n', 'prod', '--context', 'c1', 'api-1']);
  assert.deepEqual(toolArgs({ ...h, tool: 'kdiag', kubeconfig: '/k' }), ['-n', 'prod', '--context', 'c1', '--kubeconfig', '/k', 'api-1']);
  assert.deepEqual(toolArgs({ ...h, tool: 'file2pod' }), ['-n', 'prod', '--context', 'c1', '-c', 'app', 'api-1']);
});
