import { useEffect, useState } from 'react';
import { type LogContext, LogHub } from '../logs.ts';

const FRAME_MS = 100;

/** A LogHub for the component's lifetime, re-rendering (at most every frame) when lines arrive. */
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
