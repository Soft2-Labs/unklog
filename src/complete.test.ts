import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completion, parseWords, reply } from './complete.ts';

test('parseWords tells a query from flags and flag values', () => {
  assert.deepEqual(parseWords(['ap']), { cur: 'ap', expects: 'query', flags: {} });
  assert.deepEqual(parseWords(['']), { cur: '', expects: 'query', flags: {} });
  assert.deepEqual(parseWords(['--na']).expects, 'flag');
  assert.deepEqual(parseWords(['-n', 'pr']).expects, 'namespace');
  assert.deepEqual(parseWords(['--context', '']).expects, 'context');
  assert.deepEqual(parseWords(['--kubeconfig', '~/']).expects, 'kubeconfig');
  assert.deepEqual(parseWords(['--tail', '100', 'ap']).expects, 'query');
});

test('parseWords collects the connection flags given before the last word', () => {
  assert.deepEqual(parseWords(['-n', 'prod', '--context=kind', '--kubeconfig', '/k', 'ap']).flags, {
    namespace: 'prod',
    context: 'kind',
    kubeconfig: '/k',
  });
});

test('reply keeps matching candidates and adds no space after a kind prefix', () => {
  assert.equal(reply('a', ['api-1', 'api-1', 'db-0', 'deploy/']), 'api-1\n:4\n');
  assert.equal(reply('d', ['api-1', 'db-0', 'deploy/']), 'db-0\ndeploy/\n:4\n');
  assert.equal(reply('de', ['api-1', 'db-0', 'deploy/']), 'deploy/\n:6\n');
  assert.equal(reply('x', ['api-1']), ':4\n');
});

test('completion prints scripts for unklog and unk, and refuses other shells', () => {
  assert.match(completion('bash'), /complete -F _unklog unklog unk$/);
  assert.match(completion('zsh'), /compdef _unklog unklog unk$/);
  assert.throws(() => completion('fish'), /usage/);
});
