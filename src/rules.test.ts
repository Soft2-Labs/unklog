import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifier, loadRules, parseRules } from './rules.ts';

const classify = classifier(loadRules());
const ruleFor = (source: 'logs' | 'events' | 'status', text: string) => classify(source, text)?.rule.id;

test('built-in rules load and have unique ids', () => {
  const rules = loadRules();
  assert.ok(rules.length > 10);
  assert.equal(new Set(rules.map((r) => r.id)).size, rules.length);
});

test('built-in rules recognise common failures', () => {
  const cases: [Parameters<typeof ruleFor>[0], string, string][] = [
    ['status', 'waiting: ImagePullBackOff — Back-off pulling image "nginx:nope"', 'image-pull'],
    ['events', '⚠ Failed Failed to pull image "x": manifest for x:nope not found: manifest unknown', 'image-pull'],
    ['status', '── restart #3 · OOMKilled · exit 137 ──', 'oom-killed'],
    ['logs', 'ERROR dial tcp 10.0.4.7:5432: connect: connection refused', 'db-connection'],
    ['logs', 'FATAL: password authentication failed for user "app"', 'db-auth'],
    ['logs', 'connect ECONNREFUSED 10.0.0.1:8080', 'connection-refused'],
    ['logs', 'dial tcp: lookup db.prod on 10.96.0.10:53: no such host', 'dns'],
    ['events', '⚠ FailedScheduling 0/3 nodes are available: 3 Insufficient memory.', 'unschedulable'],
    ['events', '⚠ FailedAttachVolume Multi-Attach error for volume "pvc-1"', 'volume-attach'],
    ['events', '⚠ Unhealthy Liveness probe failed: HTTP probe failed with statuscode: 500', 'liveness-probe'],
    ['status', 'waiting: CreateContainerConfigError — secret "db-creds" not found', 'missing-config'],
    ['logs', 'panic: runtime error: invalid memory address or nil pointer dereference', 'app-crash'],
    ['logs', 'Exception in thread "main" java.lang.NullPointerException: Cannot invoke "String.length()" because "s" is null', 'java-npe'],
    ['logs', 'ERROR [http-nio-8080-exec-3] java.lang.NullPointerException', 'java-npe'],
    ['logs', "Error: EACCES: permission denied, open '/data/x'", 'permission-denied'],
    ['logs', 'Error: listen EADDRINUSE: address already in use :::3000', 'port-in-use'],
  ];
  for (const [source, text, id] of cases) assert.equal(ruleFor(source, text), id, text);
});

test('error codes match only as whole words', () => {
  // "HibernateAccessException" contains "eAccess", which matched EACCES case-insensitively.
  const frame = '\tat org.springframework.orm.hibernate5.SessionFactoryUtils.convertHibernateAccessException(SessionFactoryUtils.java:287)';
  assert.equal(ruleFor('logs', frame), undefined);
});

test('rules only look at their sources', () => {
  assert.equal(ruleFor('logs', 'Liveness probe failed'), undefined);
  assert.equal(ruleFor('logs', 'all good'), undefined);
});

test('hit range points at the matched text', () => {
  const text = 'boom: OOMKilled';
  const hit = classify('status', text)!;
  assert.equal(text.slice(hit.start, hit.end), 'OOMKilled');
});

test('parseRules applies defaults and validates', () => {
  const [rule] = parseRules('- id: x\n  title: X\n  match: foo');
  assert.deepEqual(rule!.sources, ['logs', 'events', 'status']);
  assert.equal(rule!.severity, 'error');
  assert.ok(rule!.match[0]!.test('FOO'));
  assert.throws(() => parseRules('- id: x\n  title: X'), /match/);
  assert.throws(() => parseRules('id: x'), /list/);
});

test('a missing --rules directory is an error', () => {
  assert.throws(() => loadRules(['/no/such/unklog-rules']), /--rules: no directory "\/no\/such\/unklog-rules"/);
});
