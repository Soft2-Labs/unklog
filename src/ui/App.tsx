import { useState } from 'react';
import type { Classify } from '../rules.ts';
import type { Kube, Target } from 'k2ools-commons';
import { Picker } from 'k2ools-commons/ui';
import type { Tool } from '../handoff.ts';
import { Viewer } from './Viewer.tsx';

interface Props {
  kube: Kube;
  classify: Classify;
  query: string;
  targets: Target[];
  tail: number;
  sinceSeconds?: number;
  onHandoff: (tool: Tool, pod: { namespace: string; name: string; container?: string }, target: Target) => void;
  notice?: { text: string; color: string };
}

/** Pick a target when the query matched several, then show it. */
export function App({ kube, classify, query, targets, tail, sinceSeconds, onHandoff, notice }: Props) {
  const [target, setTarget] = useState(targets.length === 1 ? targets[0] : undefined);
  if (!target) return <Picker tool="unklog" targets={targets} query={query} context={kube.context} onPick={setTarget} />;
  const key = `${target.kind}/${target.namespace}/${target.name}`;
  return (
    <Viewer
      key={key}
      kube={kube}
      target={target}
      classify={classify}
      tail={tail}
      sinceSeconds={sinceSeconds}
      onTarget={setTarget}
      onHandoff={(tool, pod) => onHandoff(tool, pod, target)}
      notice={notice}
    />
  );
}
