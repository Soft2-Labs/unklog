import { useEffect, useState } from 'react';
import type { Kube } from '../kube.ts';
import { type LogContext, LogHub } from '../logs.ts';
import { type Resource, type ResourceType, type Selectors, watchResource } from '../watch.ts';

const FRAME_MS = 100;

/** Live list of namespaced pods or events, with the last error while the watch is failing. */
/**
 * Live list of objects; `loaded` turns true once the first list has arrived.
 * Pass no resource to watch nothing (hooks can't be called conditionally).
 */
export function useWatch<R extends Resource>(kube: Kube, resource: R | undefined, namespace: string, selectors: Selectors = {}) {
  const [state, setState] = useState<{ items: ResourceType[R][]; error?: string; loaded: boolean }>({ items: [], loaded: false });
  const key = JSON.stringify(selectors);
  useEffect(
    () => (resource ? watchResource(kube, resource, namespace, JSON.parse(key), (items, error) => setState({ items, error, loaded: true })) : undefined),
    [kube, resource, namespace, key],
  );
  return state;
}

/** A LogHub for the component's lifetime, plus a counter that changes (at most every frame) when lines arrive. */
export function useLogHub(ctx: Omit<LogContext, 'onChange'>): [LogHub, number] {
  const [tick, setTick] = useState(0);
  const [hub] = useState(() => {
    let timer: NodeJS.Timeout | undefined;
    const onChange = () => {
      timer ??= setTimeout(() => {
        timer = undefined;
        setTick((t) => t + 1);
      }, FRAME_MS);
    };
    return new LogHub({ ...ctx, onChange });
  });
  useEffect(() => () => hub.close(), [hub]);
  return [hub, tick];
}
