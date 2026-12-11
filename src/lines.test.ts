import { test } from 'node:test';
import assert from 'node:assert/strict';
import { logLine, logsRemoved, normTs } from './lines.ts';

test('recognises the kubelet answer for logs of a removed container', () => {
  assert.ok(logsRemoved('unable to retrieve container logs for containerd://a05f782e0c52'));
  assert.ok(logsRemoved('unable to retrieve container logs for docker://4b264dfc4285\n'));
  assert.ok(!logsRemoved('2026-12-10T11:41:45.1Z unable to retrieve container logs for x://y'));
  assert.ok(!logsRemoved('2026-12-10T11:41:45.1Z ERROR dial tcp 10.0.4.7:5432: connection refused'));
  assert.ok(!logsRemoved(''));
});

test('logLine reads timestamps in UTC and with an offset', () => {
  const none = () => undefined;
  assert.equal(logLine('2026-12-11T07:02:25.6283Z hello', 'log', none).ts, '2026-12-11T07:02:25.6283Z');
  const local = logLine('2026-12-11T09:02:25.628351337+02:00 [x] INFO started', 'log', none);
  assert.equal(local.ts, '2026-12-11T09:02:25.628351337+02:00');
  assert.equal(local.text, '[x] INFO started');
});

test('normTs compares offsets in UTC', () => {
  assert.equal(normTs('2026-12-11T09:02:25.628351337+02:00'), '2026-12-11T07:02:25.628351337Z');
  assert.ok(normTs('2026-12-11T09:02:25.1+02:00') < normTs('2026-12-11T07:02:25.2Z'));
});
