import { Box, Text } from 'ink';
import type { V1Pod } from '@kubernetes/client-node';
import { type Target, age, podHealthy, podStatus } from 'k2ools-commons';
import { type Issue, type PanelData, location, pack } from './model.ts';

export type Hint = [keys: string, what: string];
export type Mode = 'grid' | 'full' | 'search' | 'confirm' | 'scale' | 'help';

export const ORANGE = '#ff8700';

const SEARCH: Hint[] = [['type', 'search text'], ['tab ↓', 'next match'], ['shift-tab ↑', 'previous match'], ['enter', 'done'], ['esc', 'cancel']];

function moveHints(mode: Mode): Hint[] {
  return mode === 'full'
    ? [['↑ ↓', 'scroll'], ['← →', 'page up/down'], ['b', 'bottom'], ['a d tab', 'other panel'], ['esc', 'back to grid']]
    : [['↑ ↓', 'scroll'], ['← →', 'page up/down'], ['b', 'bottom'], ['w a s d tab', 'move between panels'], ['enter', 'fullscreen']];
}

/** The essential keys of a mode, for the footer; the help dialog lists them all. */
export function footerHints(mode: Mode): Hint[] {
  if (mode === 'search') return SEARCH;
  if (mode === 'confirm') return [['y', 'yes'], ['any other key', 'cancel']];
  if (mode === 'scale') return [['0-9', 'replicas'], ['enter', 'scale'], ['esc', 'cancel']];
  if (mode === 'help') return [['any key', 'close help']];
  const move: Hint[] =
    mode === 'full'
      ? [['↑ ↓ ← →', 'scroll'], ['a d', 'other panel'], ['esc', 'back to grid']]
      : [['↑ ↓ ← →', 'scroll'], ['w a s d', 'move between panels'], ['enter', 'fullscreen']];
  return [...move, ['f', 'follow on/off'], ['1-9 e i', 'open/focus/close panel'], ['/', 'search'], ['?', 'help'], ['q', 'quit']];
}

/** Every key of a mode, for the help dialog. */
export function hints(mode: Mode, workload: boolean): Hint[] {
  if (mode !== 'grid' && mode !== 'full') return footerHints(mode);
  return [
    ...moveHints(mode),
    ['1-9 e i', 'open, focus, or close (if focused) a panel'],
    ['x', 'close panel'],
    ['f', 'follow on/off'],
    ['/', 'search (tab/↓ ↑ cycle matches)'],
    ['n N', 'next/prev match'],
    ['] [', 'next/prev issue'],
    ['W', 'wrap'],
    ['t', 'timestamps'],
    ['C', 'log colours on/off'],
    ['l', 'layout'],
    ['r', "restart the focused panel's pod (asks first)"],
    ['D', "diagnose the focused panel's pod's network (kdiag)"],
    ['F', "the focused panel's pod's files (file2pod)"],
    ...(workload ? ([['R', 'rollout restart (asks first)'], ['S', 'scale to N replicas (asks first)']] as Hint[]) : []),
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

/** `restart` names the pod r would restart, if any; a workload can also be rollout-restarted with R. */
export function Header({ target, pods, loaded, restart }: { target: Target; pods: V1Pod[]; loaded: boolean; restart?: string }) {
  const workload = target.kind !== 'pod';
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
        <Text color={ORANGE}>
          {'   '}
          <Text bold>r</Text> restart pod
        </Text>
      )}
      {workload && (
        <Text color={ORANGE}>
          {'   '}
          <Text bold>R</Text> rollout
        </Text>
      )}
    </Text>
  );
}

const MENU_LABEL = 'PANELS';
const menuItemWidth = (p: PanelData, keys: Map<string, string>) => ` │  ${keys.get(p.id) || ' '} ${p.title} ✓ `.length;

/** The panel menu's items, split into lines that fit the terminal (inside its border and padding). */
export const menuLines = (panels: PanelData[], keys: Map<string, string>, columns: number) =>
  pack(panels, (p) => menuItemWidth(p, keys), columns - 4 - MENU_LABEL.length);

/** Every panel that can be shown, with its key; the focused one filled in, open ones bold. Wraps onto more lines when needed. */
export function PanelMenu({ lines, keys, open, focusedId }: { lines: PanelData[][]; keys: Map<string, string>; open: Set<string>; focusedId?: string }) {
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="cyanBright" paddingX={1}>
      {lines.map((line, i) => (
        <Text key={i} wrap="truncate-end">
          {i === 0 ? <Text bold color="cyanBright">{MENU_LABEL}</Text> : ' '.repeat(MENU_LABEL.length)}
          {line.map((p) => {
            // Only the focused panel is filled in (and marked ▸), so focus shows whatever the colour theme;
            // other open panels are bold, closed ones dim.
            const shown = open.has(p.id);
            const focused = p.id === focusedId;
            return (
              <Text key={p.id}>
                <Text color="cyanBright"> │ </Text>
                <Text inverse={focused} bold={shown} dimColor={!shown} color={focused ? 'cyanBright' : undefined}>
                  {focused ? '▸' : ' '}
                  <Text color="yellowBright">{keys.get(p.id) || ' '}</Text> {p.title}{' '}
                  <Text color={p.color}>{p.color === 'green' ? '✓' : p.color === 'red' ? '✖' : '●'}</Text>{' '}
                </Text>
              </Text>
            );
          })}
        </Text>
      ))}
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
