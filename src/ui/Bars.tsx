import { Box, Text } from 'ink';
import type { V1Pod } from '@kubernetes/client-node';
import { age } from '../lines.ts';
import { type Target, podHealthy, podStatus } from '../targets.ts';
import { type Issue, type PanelData, location, pack } from './model.ts';

export type Hint = [keys: string, what: string];
export type Mode = 'grid' | 'full' | 'search' | 'confirm' | 'help';

export const ORANGE = '#ff8700';

const SEARCH: Hint[] = [['type', 'search text'], ['tab ↓', 'next match'], ['shift-tab ↑', 'previous match'], ['enter', 'done'], ['esc', 'cancel']];

function moveHints(mode: Mode): Hint[] {
  return mode === 'full'
    ? [['↑ ↓ j k pgup pgdn', 'scroll'], ['← → tab', 'other panel'], ['esc', 'back to grid']]
    : [['← ↑ ↓ → tab', 'move between panels'], ['j k pgup pgdn', 'scroll'], ['enter', 'fullscreen']];
}

/** The essential keys of a mode, for the footer; the help dialog lists them all. */
export function footerHints(mode: Mode): Hint[] {
  if (mode === 'search') return SEARCH;
  if (mode === 'confirm') return [['y', 'yes, restart'], ['any other key', 'cancel']];
  if (mode === 'help') return [['any key', 'close help']];
  const move: Hint[] =
    mode === 'full' ? [['j k', 'scroll'], ['← → tab', 'other panel'], ['esc', 'back to grid']] : [['← ↑ ↓ → tab', 'move between panels'], ['j k', 'scroll'], ['enter', 'fullscreen']];
  return [...move, ['f', 'follow on/off'], ['1-9 e i', 'open/close panel'], ['/', 'search'], ['?', 'help'], ['q', 'quit']];
}

/** Every key of a mode, for the help dialog. */
export function hints(mode: Mode, workload: boolean): Hint[] {
  if (mode !== 'grid' && mode !== 'full') return footerHints(mode);
  return [
    ...moveHints(mode),
    ['1-9 e i', 'open/close panel'],
    ['x', 'close panel'],
    ['f', 'follow on/off'],
    ['/', 'search (tab/↓ ↑ cycle matches)'],
    ['n N', 'next/prev match'],
    ['] [', 'next/prev issue'],
    ['w', 'wrap'],
    ['t', 'timestamps'],
    ['l', 'layout'],
    ...(workload ? ([['p P', 'next/prev pod'], ['a', 'all pods'], ['c', 'container']] as Hint[]) : []),
    ['r', 'restart pod (asks first)'],
    ['?', 'help'],
    ['q', 'quit'],
  ];
}

const SEP = '  ';
export const packHints = (items: Hint[], width: number) => pack(items, ([k, w]) => k.length + w.length + 1 + SEP.length, width - 1);

export function KeyBar({ lines }: { lines: Hint[][] }) {
  return (
    <>
      {lines.map((line, i) => (
        <Text key={i} wrap="truncate-end">
          {' '}
          {line.map(([keys, what]) => (
            <Text key={keys}>
              <Text bold color="yellowBright">{keys}</Text> {what}
              {SEP}
            </Text>
          ))}
        </Text>
      ))}
    </>
  );
}

export function Header({ target, pods, loaded, restart }: { target: Target; pods: V1Pod[]; loaded: boolean; restart: boolean }) {
  const pod = pods[0];
  const bits: [string, string?][] = [];
  if (target.kind === 'pod' && pod) {
    const restarts = (pod.status?.containerStatuses ?? []).reduce((n, c) => n + c.restartCount, 0);
    bits.push([`● ${podStatus(pod)}`, podHealthy(pod) ? 'green' : 'red']);
    if (restarts) bits.push([`↻ ${restarts}`, 'yellow']);
    bits.push([age(pod.metadata?.creationTimestamp)]);
  } else if (!loaded) {
    bits.push(['loading…', 'yellow']);
  } else if (target.kind === 'pod') {
    bits.push(['pod not found (deleted?)', 'red']);
  } else {
    const healthy = pods.filter(podHealthy).length;
    bits.push([`● ${healthy}/${pods.length} pods healthy`, healthy === pods.length && pods.length > 0 ? 'green' : 'red']);
  }
  const kind = target.kind === 'pod' ? '' : `${target.kind === 'deployment' ? 'deploy' : 'sts'}/`;
  return (
    <Text wrap="truncate-end">
      <Text bold inverse color="cyanBright"> unklog </Text>
      <Text bold> {target.namespace}/{kind}{target.name}</Text>
      {bits.map(([text, color], i) => (
        <Text key={i} color={color}>   {text}</Text>
      ))}
      {restart && (
        <Text>
          {'   '}
          <Text backgroundColor={ORANGE} color="black" bold>
            {' ⟳ '}
          </Text>
          <Text color={ORANGE} bold> r</Text>
        </Text>
      )}
    </Text>
  );
}

export function PodStrip(props: { pods: V1Pod[]; loaded: boolean; selected?: V1Pod; allPods: boolean; container?: string }) {
  const { pods, loaded, selected, allPods, container } = props;
  return (
    <Text wrap="truncate-end">
      <Text bold> pods </Text>
      {allPods && <Text color="cyanBright">[all · container {container}] </Text>}
      {loaded && pods.length === 0 && <Text color="yellow">no pods match the selector</Text>}
      {pods.map((pod) => {
        const active = !allPods && pod === selected;
        return (
          <Text key={pod.metadata!.uid}>
            <Text inverse={active} bold={active}> {pod.metadata!.name} </Text>
            <Text color={podHealthy(pod) ? 'green' : 'red'}>● {podStatus(pod)}  </Text>
          </Text>
        );
      })}
    </Text>
  );
}

/** Every panel that can be shown, with its key; open panels are highlighted. */
export function PanelMenu({ panels, keys, open, focusedId }: { panels: PanelData[]; keys: Map<string, string>; open: Set<string>; focusedId?: string }) {
  return (
    <Box borderStyle="round" borderColor="cyanBright" paddingX={1}>
      <Text wrap="truncate-end">
        <Text bold color="cyanBright">PANELS</Text>
        {panels.map((p) => {
          const shown = open.has(p.id);
          return (
            <Text key={p.id}>
              <Text color="cyanBright"> │ </Text>
              <Text inverse={shown} bold={shown} color={p.id === focusedId ? 'cyanBright' : undefined}>
                {' '}
                <Text color="yellowBright">{keys.get(p.id) ?? ' '}</Text> {p.title}{' '}
                <Text color={p.color}>{p.color === 'green' ? '✓' : p.color === 'red' ? '✖' : '●'}</Text>{' '}
              </Text>
            </Text>
          );
        })}
      </Text>
    </Box>
  );
}

export const severityColor = (issue: Issue) => (issue.rule.severity === 'error' ? 'red' : 'yellow');
export const severityIcon = (issue: Issue) => (issue.rule.severity === 'error' ? '✖' : '⚠');

export function IssueBar({ issues, panels }: { issues: Issue[]; panels: PanelData[] }) {
  const label = (
    <Text bold inverse color={issues.length ? 'redBright' : 'green'}>
      {' '}ISSUES{' '}
    </Text>
  );
  if (issues.length === 0) {
    return (
      <Text>
        {label}
        <Text color="green"> ✓ no known issues detected</Text>
      </Text>
    );
  }
  return (
    <Text wrap="truncate-end">
      {label}{' '}
      {issues.map((issue) => (
        <Text key={issue.rule.id}>
          <Text color={severityColor(issue)} bold>
            {severityIcon(issue)} {issue.rule.title}
          </Text>
          <Text> {location(issue, panels)}   </Text>
        </Text>
      ))}
      <Text color="yellowBright" bold>i</Text>
      <Text> info  </Text>
      <Text color="yellowBright" bold>]</Text>
      <Text> go to</Text>
    </Text>
  );
}
