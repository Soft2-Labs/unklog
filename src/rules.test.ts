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
    ['events', '⚠ FailedScheduling 0/3 nodes are available: 3 Insufficient memory.', 'insufficient-resources'],
    ['events', '⚠ FailedAttachVolume Multi-Attach error for volume "pvc-1"', 'volume-attach'],
    ['events', '⚠ Unhealthy Liveness probe failed: HTTP probe failed with statuscode: 500', 'liveness-probe'],
    ['status', 'waiting: CreateContainerConfigError — secret "db-creds" not found', 'missing-config'],
    ['logs', 'panic: runtime error: invalid memory address or nil pointer dereference', 'app-crash'],
    ['logs', 'Exception in thread "main" java.lang.NullPointerException: Cannot invoke "String.length()" because "s" is null', 'java-npe'],
    ['logs', 'ERROR [http-nio-8080-exec-3] java.lang.NullPointerException', 'java-npe'],
    ['logs', "Error: EACCES: permission denied, open '/data/x'", 'permission-denied'],
    ['logs', 'Error: listen EADDRINUSE: address already in use :::3000', 'port-in-use'],
    ['logs', 'Exception in thread "main" java.lang.OutOfMemoryError: Java heap space', 'java-out-of-memory'],
    ['logs', 'Exception in thread "main" java.lang.NoClassDefFoundError: org/slf4j/LoggerFactory', 'java-class-mismatch'],
    ['logs', 'Error: LinkageError occurred while loading main class App\n\tjava.lang.UnsupportedClassVersionError: App has been compiled by a more recent version of the Java Runtime (class file version 65.0)', 'java-class-mismatch'],
    ['logs', 'initdb: error: directory "/var/lib/postgresql/data" exists but is not empty', 'postgres-data-dir'],
    ['logs', '2026-12-11 10:00:00.000 UTC [1] FATAL:  database files are incompatible with server', 'postgres-data-dir'],
    ['logs', 'ERROR:  could not resize shared memory segment "/PostgreSQL.1234" to 8388608 bytes: No space left on device', 'postgres-shared-memory'],
    ['logs', '2026-12-11T10:00:00.000000Z 1 [ERROR] [MY-012574] [InnoDB] Unable to lock ./ibdata1 error: 11', 'mysql-innodb-lock'],
    ['logs', "ERROR 1129 (HY000): Host '10.244.1.7' is blocked because of many connection errors; unblock with 'mariadb-admin flush-hosts'", 'mysql-host-blocked'],
    ['logs', '2026/12/11 10:00:00 [emerg] 1#1: host not found in upstream "api:8080" in /etc/nginx/conf.d/default.conf:12', 'nginx-emerg'],
    ['logs', 'nginx: [emerg] bind() to 0.0.0.0:80 failed (13: Permission denied)', 'nginx-emerg'],
    ['logs', '2026/12/11 10:00:00 [error] 29#29: *1 connect() failed (111: Connection refused) while connecting to upstream, client: 10.244.0.1, upstream: "http://10.244.1.5:8080/"', 'nginx-upstream'],
    ['logs', 'AH00526: Syntax error on line 52 of /usr/local/apache2/conf/httpd.conf:', 'apache-startup'],
    ['logs', '(98)Address already in use: AH00072: make_sock: could not bind to address [::]:80', 'apache-startup'],
    ['logs', '[proxy:error] [pid 10:tid 140] (111)Connection refused: AH00957: http: attempt to connect to 10.244.1.5:8080 (api) failed', 'apache-proxy-backend'],
  ];
  for (const [source, text, id] of cases) assert.equal(ruleFor(source, text), id, text);
});

test('pending pods are diagnosed by the scheduler\'s reason', () => {
  // Messages as Kubernetes 1.31 writes them, in FailedScheduling events and the PodScheduled condition.
  const pre = '0/1 nodes are available: ';
  const preempt = ' preemption: 0/1 nodes are available: 1 Preemption is not helpful for scheduling.';
  const cases: [Parameters<typeof ruleFor>[0], string, string][] = [
    ['events', `⚠ FailedScheduling ${pre}1 Insufficient memory.${preempt}`, 'insufficient-resources'],
    ['events', `⚠ FailedScheduling ${pre}2 Insufficient cpu, 1 Insufficient nvidia.com/gpu.${preempt}`, 'insufficient-resources'],
    ['events', `⚠ FailedScheduling ${pre}1 Too many pods.${preempt}`, 'insufficient-resources'],
    ['status', `status PodScheduled: Unschedulable ${pre}1 node(s) didn't match Pod's node affinity/selector.${preempt}`, 'node-selector'],
    ['events', `⚠ FailedScheduling ${pre}1 node(s) had untolerated taint {node-role.kubernetes.io/control-plane: }.${preempt}`, 'untolerated-taint'],
    ['events', `⚠ FailedScheduling ${pre}1 node(s) didn't match pod anti-affinity rules.${preempt}`, 'pod-affinity'],
    ['events', `⚠ FailedScheduling ${pre}3 node(s) didn't match pod topology spread constraints.${preempt}`, 'pod-affinity'],
    ['events', `⚠ FailedScheduling ${pre}1 node(s) didn't have free ports for the requested pod ports.${preempt}`, 'host-port'],
    ['events', `⚠ FailedScheduling ${pre}1 node(s) were unschedulable.${preempt}`, 'node-cordoned'],
    ['status', 'status PodScheduled: SchedulingGated Scheduling is blocked due to non-empty scheduling gates', 'scheduling-gated'],
    ['events', `⚠ FailedScheduling ${pre}persistentvolumeclaim "uploads" not found.${preempt}`, 'pvc-missing'],
    ['events', `⚠ FailedScheduling ${pre}pod has unbound immediate PersistentVolumeClaims.${preempt}`, 'pvc-pending'],
    ['events', `⚠ FailedScheduling ${pre}1 node(s) didn't find available persistent volumes to bind.${preempt}`, 'pvc-pending'],
    ['events', `⚠ FailedScheduling ${pre}1 node(s) had volume node affinity conflict.${preempt}`, 'volume-node-conflict'],
    ['events', '⚠ ProvisioningFailed storageclass.storage.k8s.io "fast-ssd" not found', 'storage-class-missing'],
    ['events', '⚠ FailedScheduling some reason this version of unklog does not know', 'unschedulable'],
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
  assert.throws(() => parseRules('- id: x\n  title: X\n  match:\n    - nginx: [emerg]'), /not a string/);
});

test('a missing --rules directory is an error', () => {
  assert.throws(() => loadRules(['/no/such/unklog-rules']), /--rules: no directory "\/no\/such\/unklog-rules"/);
});
