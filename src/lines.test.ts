import { test } from 'node:test';
import assert from 'node:assert/strict';
import { logsRemoved } from './lines.ts';

test('recognises the kubelet answer for logs of a removed container', () => {
  assert.ok(logsRemoved('unable to retrieve container logs for containerd://a05f782e0c52'));
  assert.ok(logsRemoved('unable to retrieve container logs for docker://4b264dfc4285\n'));
  assert.ok(!logsRemoved('2026-12-10T11:41:45.1Z unable to retrieve container logs for x://y'));
  assert.ok(!logsRemoved('2026-12-10T11:41:45.1Z ERROR dial tcp 10.0.4.7:5432: connection refused'));
  assert.ok(!logsRemoved(''));
});
