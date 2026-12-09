import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuery, selectorString, sortTargets } from './targets.ts';

test('parseQuery understands kind prefixes', () => {
  assert.deepEqual(parseQuery('api'), { kind: 'pod', name: 'api' });
  assert.deepEqual(parseQuery('deploy/api'), { kind: 'deployment', name: 'api' });
  assert.deepEqual(parseQuery('sts/db'), { kind: 'statefulset', name: 'db' });
  assert.throws(() => parseQuery('svc/api'), /unknown kind/);
});

test('selectorString renders labels and expressions', () => {
  assert.equal(
    selectorString({
      matchLabels: { app: 'api' },
      matchExpressions: [
        { key: 'tier', operator: 'In', values: ['web', 'edge'] },
        { key: 'canary', operator: 'DoesNotExist' },
      ],
    }),
    'app=api,tier in (web,edge),!canary',
  );
});

test('sortTargets puts unhealthy first', () => {
  const t = (name: string, healthy: boolean) => ({ name, healthy, namespace: 'ns' });
  assert.deepEqual(sortTargets([t('a', true), t('b', false), t('c', true)]).map((x) => x.name), ['b', 'a', 'c']);
});
