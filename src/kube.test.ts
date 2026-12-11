import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { expandHome } from './kube.ts';

test('expandHome expands only a leading ~', () => {
  assert.equal(expandHome('~/.kube/config'), `${homedir()}/.kube/config`);
  assert.equal(expandHome('~'), homedir());
  assert.equal(expandHome('/etc/kube/~/config'), '/etc/kube/~/config');
  assert.equal(expandHome('~bob/config'), '~bob/config');
});
