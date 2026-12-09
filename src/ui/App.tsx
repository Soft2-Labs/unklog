import { useState } from 'react';
import type { Kube } from '../kube.ts';
import type { Classify } from '../rules.ts';
import type { Target } from '../targets.ts';
import { Picker } from './Picker.tsx';
import { Viewer } from './Viewer.tsx';

interface Props {
  kube: Kube;
  classify: Classify;
  query: string;
  targets: Target[];
  tail: number;
  sinceSeconds?: number;
}

/** Pick a target when the query matched several, then show it. */
export function App({ kube, classify, query, targets, tail, sinceSeconds }: Props) {
  const [target, setTarget] = useState(targets.length === 1 ? targets[0] : undefined);
  if (!target) return <Picker targets={targets} query={query} context={kube.context} onPick={setTarget} />;
  const key = `${target.kind}/${target.namespace}/${target.name}`;
  return <Viewer key={key} kube={kube} target={target} classify={classify} tail={tail} sinceSeconds={sinceSeconds} onTarget={setTarget} />;
}
