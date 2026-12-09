import { useEffect, useMemo, useState } from 'react';
import { Box, Text, useApp, useInput, useWindowSize } from 'ink';
import type { V1Pod } from '@kubernetes/client-node';
import { cannotRestart, owningDeployment, restartPod } from '../actions.ts';
import { type Kube, errorMessage } from '../kube.ts';
import type { Line } from '../lines.ts';
import type { Classify } from '../rules.ts';
import { type Target, podHealthy } from '../targets.ts';
import { Header, IssueBar, KeyBar, type Mode, ORANGE, PanelMenu, PodStrip, footerHints, packHints } from './Bars.tsx';
import { Help } from './Dialogs.tsx';
import { INFO_ID, infoPanel } from './info.ts';
import { useLogHub, useWatch } from './hooks.ts';
import {
  type Layout, type PanelData, EVENTS_ID, arrange, containerPanels, containersOf, defaultPanelIds, eventsPanel, findIssues, findLine, layoutRows, streamSpecs,
} from './model.ts';
import { Panel } from './Panel.tsx';

interface Props {
  kube: Kube;
  target: Target;
  classify: Classify;
  tail: number;
  sinceSeconds?: number;
  /** Show another target (after restarting a deployment's pod, which comes back under a new name). */
  onTarget: (target: Target) => void;
}

interface State {
  /** Open panels; undefined until the user opens or closes one, meaning "the defaults for the pod's state". */
  open?: string[];
  focusId?: string;
  full: boolean;
  wrap: boolean;
  timestamps: boolean;
  layout: Layout;
  dialog?: 'help';
  /** Pod waiting for the user to confirm its restart. */
  confirm?: string;
  /** One-line message shown until the next key. */
  notice?: { text: string; color: string };
  /** Index of the issue ] and [ jumped to last. */
  issue: number;
  editing: boolean;
  query: string;
  pod?: string;
  allPods: boolean;
  container?: string;
  /** Per panel: first line shown, or undefined to follow the end. */
  tops: Record<string, number | undefined>;
  /** Per panel: line selected by a jump or search. */
  marks: Record<string, number | undefined>;
}

const LAYOUTS: Layout[] = ['grid', 'rows', 'columns'];
const RESET_VIEW = { open: undefined, focusId: undefined, full: false, tops: {}, marks: {} } satisfies Partial<State>;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function Viewer({ kube, target, classify, tail, sinceSeconds, onTarget }: Props) {
  const { exit } = useApp();
  const { columns, rows: termRows } = useWindowSize();
  const [s, setState] = useState<State>({
    full: false, wrap: false, timestamps: true, layout: 'grid', issue: -1, editing: false, query: '', allPods: false, tops: {}, marks: {},
  });
  const set = (patch: Partial<State>) => setState((prev) => ({ ...prev, ...patch }));

  const isPod = target.kind === 'pod';
  const podSelector = isPod ? { fieldSelector: `metadata.name=${target.name}` } : { labelSelector: target.selector };
  const pods = useWatch(kube, 'pods', target.namespace, podSelector);
  const events = useWatch(kube, 'events', target.namespace);
  const workloads = useWatch(kube, isPod ? undefined : target.kind === 'deployment' ? 'deployments' : 'statefulsets', target.namespace, {
    fieldSelector: `metadata.name=${target.name}`,
  });
  const [hub, tick] = useLogHub({ kube, classify, tail, sinceSeconds });

  // Pods unhealthy first and terminating last; the selected pod, or every pod in "all pods" mode.
  const sorted = useMemo(() => {
    const rank = (p: V1Pod) => (p.metadata?.deletionTimestamp ? 2 : podHealthy(p) ? 1 : 0);
    return [...pods.items].sort((a, b) => rank(a) - rank(b) || a.metadata!.name!.localeCompare(b.metadata!.name!));
  }, [pods.items]);
  const selected = sorted.find((p) => p.metadata!.name === s.pod) ?? sorted[0];
  const containerNames = sorted[0] ? containersOf(sorted[0]).map((c) => c.name) : [];
  const container = s.container ?? containersOf(sorted[0] ?? {}).find((c) => !c.init)?.name;
  const viewPods = useMemo(() => (s.allPods ? sorted : selected ? [selected] : []), [sorted, selected, s.allPods]);

  // Stream every container in the menu, open or not, so issues are found in closed panels too.
  const specs = useMemo(() => streamSpecs(viewPods, s.allPods ? container : undefined), [viewPods, s.allPods, container]);
  useEffect(() => hub.sync(specs), [hub, specs]);

  // Every panel that can be shown (listed in the menu), and the ones that are open.
  const sources = useMemo<PanelData[]>(() => {
    const lines = (key: string) => hub.lines(key);
    // Short pod label: "api-7d9f8b6c4-x2kqp" → "x2kqp", "db-0" → "0".
    const short = (pod: V1Pod) => pod.metadata!.name!.replace(`${target.name}-`, '').split('-').pop();
    const owns = (name: string) => !isPod && (name === target.name || name.startsWith(`${target.name}-`));
    return [
      ...viewPods.flatMap((pod) => containerPanels(pod, lines, classify, s.allPods ? { only: container, label: short(pod) } : {})),
      eventsPanel(events.items, viewPods, owns, classify, !isPod),
    ];
  }, [tick, viewPods, events.items, s.allPods, container]);
  const issues = useMemo(() => findIssues(sources), [sources]);
  const info = infoPanel(target, workloads.items[0], viewPods, issues, sources);
  const panels = [...sources, info];
  const eventsAlert = !!sources.at(-1)?.alert;
  const openIds = new Set(s.open ?? (s.allPods ? panels.map((p) => p.id) : selected ? defaultPanelIds(selected, eventsAlert) : [EVENTS_ID]));
  const visible = panels.filter((p) => openIds.has(p.id));
  const keys = new Map(panels.map((p, i) => [p.id, p.id === EVENTS_ID ? 'e' : p.id === INFO_ID ? 'i' : i < 9 ? String(i + 1) : '']));


  const focused = visible.find((p) => p.id === s.focusId) ?? visible[0];
  const mode: Mode = s.editing ? 'search' : s.confirm ? 'confirm' : (s.dialog ?? (s.full ? 'full' : 'grid'));
  // The pod r restarts: the focused container's pod, else the selected pod.
  const restartable = viewPods.find((p) => focused?.id.startsWith(`${p.metadata!.name}/`)) ?? selected;
  const footer = packHints(footerHints(mode), columns);

  // Layout: header bars, the panel grid (or one fullscreen panel), then search line, issues, rule and keys.
  const headerHeight = isPod ? 4 : 5;
  const bottomHeight = (s.editing || s.confirm || s.notice ? 1 : 0) + 2 + footer.length;
  const bodyHeight = Math.max(4, termRows - headerHeight - bottomHeight);
  const grid = s.full && focused ? [[focused]] : arrange(visible, s.layout, columns);
  const boxes = grid.flatMap((row, r) =>
    row.map((panel, c) => {
      const base = Math.floor(columns / row.length);
      const width = base + (c === row.length - 1 ? columns % row.length : 0);
      const height = Math.floor(bodyHeight / grid.length) + (r === grid.length - 1 ? bodyHeight % grid.length : 0);
      const textWidth = width - 3 - (s.timestamps && !panel.plain ? 9 : 0);
      const rows = layoutRows(panel.lines, s.tops[panel.id], height - 3, textWidth, s.wrap);
      return { panel, width, height, rows, row: r, center: base * c + width / 2 };
    }),
  );
  const view = boxes.find((b) => b.panel === focused);

  const search = s.query ? new RegExp(escapeRegExp(s.query), 'gi') : undefined;
  const matcher = (query: string) => (l: Line) => !!query && l.text.toLowerCase().includes(query.toLowerCase());
  const matches = matcher(s.query);

  /** Open or close a panel; an opened panel gets the focus. */
  const toggle = (id: string) => {
    const opening = !openIds.has(id);
    const open = panels.filter((p) => (p.id === id ? opening : openIds.has(p.id))).map((p) => p.id);
    set({ open, focusId: opening ? id : s.focusId === id ? undefined : s.focusId, full: opening ? s.full : false });
  };
  /** Focus a neighbouring panel: left/right in reading order, up/down to the closest panel in that row. */
  const move = (dRow: number, dCol: number) => {
    if (!view) return;
    if (dCol) {
      const i = visible.indexOf(view.panel);
      return set({ focusId: visible[(i + dCol + visible.length) % visible.length]!.id });
    }
    const candidates = boxes.filter((b) => b.row === view.row + dRow);
    const best = candidates.sort((a, b) => Math.abs(a.center - view.center) - Math.abs(b.center - view.center))[0];
    if (best) set({ focusId: best.panel.id });
  };
  /** Open and focus panel `id`, and show line `index` a third of the way down, marked. */
  const jump = (id: string, index: number, patch: Partial<State> = {}) => {
    const height = view ? view.height - 3 : bodyHeight;
    set({
      ...patch,
      open: panels.filter((p) => p.id === id || openIds.has(p.id)).map((p) => p.id),
      focusId: id,
      tops: { ...s.tops, [id]: Math.max(0, index - Math.floor(height / 3)) },
      marks: { ...s.marks, [id]: index },
    });
  };
  /** Jump to the next line passing `test` after the marked line (or from it, when `inclusive`). */
  const findNext = (dir: 1 | -1, test: (l: Line) => boolean, inclusive = false) => {
    if (!view) return;
    const first = view.rows[0]?.index ?? 0;
    const last = view.rows.at(-1)?.index ?? -1;
    const mark = s.marks[view.panel.id];
    const from = mark !== undefined && mark >= first && mark <= last ? mark - (inclusive ? dir : 0) : dir > 0 ? first - 1 : last + 1;
    const index = findLine(view.panel.lines, from, dir, test);
    if (index !== undefined) jump(view.panel.id, index);
  };
  const scroll = (delta: number) => {
    if (!view) return;
    const { panel, rows } = view;
    const top = s.tops[panel.id];
    const atEnd = (rows.at(-1)?.index ?? 0) >= panel.lines.length - 1;
    if (delta > 0 && (top === undefined || atEnd)) return set({ tops: { ...s.tops, [panel.id]: undefined } });
    set({ tops: { ...s.tops, [panel.id]: Math.max(0, (top ?? rows[0]?.index ?? 0) + delta) } });
  };
  /** Pause the focused panel where it is, or follow its end again. */
  const toggleFollow = () => {
    if (!view) return;
    const id = view.panel.id;
    const following = s.tops[id] === undefined;
    set({ tops: { ...s.tops, [id]: following ? (view.rows[0]?.index ?? 0) : undefined }, marks: { ...s.marks, [id]: undefined } });
  };
  const restart = async (pod: V1Pod) => {
    const name = pod.metadata!.name;
    set({ confirm: undefined, notice: { text: `restarting ${name}…`, color: 'yellow' } });
    try {
      await restartPod(kube, pod);
      const deployment = isPod ? await owningDeployment(kube, pod).catch(() => undefined) : undefined;
      if (deployment) return onTarget(deployment);
      set({ notice: { text: `pod ${name} deleted; its controller is starting a new one`, color: 'green' } });
    } catch (err) {
      set({ notice: { text: `restart of ${name} failed: ${errorMessage(err)}`, color: 'red' } });
    }
  };
  const switchPod = (dir: number) => {
    const next = sorted[(sorted.indexOf(selected!) + dir + sorted.length) % sorted.length];
    if (next) set({ ...RESET_VIEW, pod: next.metadata!.name });
  };

  useInput((input, key) => {
    if (s.confirm) {
      const pod = viewPods.find((p) => p.metadata!.name === s.confirm);
      if (input === 'y' && pod) void restart(pod);
      else set({ confirm: undefined });
      return;
    }
    if (s.notice) set({ notice: undefined });
    if (s.editing) {
      const type = (query: string) => {
        set({ query });
        findNext(1, matcher(query), true);
      };
      if (key.return) set({ editing: false });
      else if (key.escape) set({ editing: false, query: '' });
      else if ((key.tab && key.shift) || key.upArrow) findNext(-1, matches);
      else if (key.tab || key.downArrow) findNext(1, matches);
      else if (key.backspace || key.delete) type(s.query.slice(0, -1));
      else if (input && !key.ctrl && !key.meta) type(s.query + input);
      return;
    }
    if (s.dialog === 'help') return set({ dialog: undefined });

    const page = Math.max(1, (view?.height ?? 8) - 4);
    const byKey = input ? panels.find((p) => keys.get(p.id) === input) : undefined;
    if (input === 'q') exit();
    else if (input === '?') set({ dialog: 'help' });
    else if (byKey) toggle(byKey.id);
    else if (input === 'x' && focused) toggle(focused.id);
    else if (key.escape) set(s.full ? { full: false } : { query: '', marks: {} });
    else if (key.return) set({ full: !s.full });
    else if ((key.tab && key.shift) || key.leftArrow) move(0, -1);
    else if (key.tab || key.rightArrow) move(0, 1);
    else if (key.upArrow) s.full ? scroll(-1) : move(-1, 0);
    else if (key.downArrow) s.full ? scroll(1) : move(1, 0);
    else if (input === 'k') scroll(-1);
    else if (input === 'j') scroll(1);
    else if (key.pageUp || (key.ctrl && input === 'u')) scroll(-page);
    else if (key.pageDown || (key.ctrl && input === 'd')) scroll(page);
    else if (input === 'f') toggleFollow();
    else if (input === 'r' && restartable) {
      const name = restartable.metadata!.name;
      const why = cannotRestart(restartable);
      set(why ? { notice: { text: `can't restart ${name}: ${why}`, color: 'red' } } : { confirm: name });
    }
    else if (input === '/') set({ editing: true, query: '' });
    else if (input === 'n' || input === 'N') s.query && findNext(input === 'n' ? 1 : -1, matches);
    else if ((input === ']' || input === '[') && issues.length) {
      const i = (s.issue + (input === ']' ? 1 : -1) + issues.length) % issues.length;
      jump(issues[i]!.panelId, issues[i]!.index, { issue: i });
    }
    else if (input === 'w') set({ wrap: !s.wrap });
    else if (input === 't') set({ timestamps: !s.timestamps });
    else if (input === 'l') set({ layout: LAYOUTS[(LAYOUTS.indexOf(s.layout) + 1) % LAYOUTS.length]! });
    else if (!isPod && (input === 'p' || input === 'P')) switchPod(input === 'p' ? 1 : -1);
    else if (!isPod && input === 'a') set({ ...RESET_VIEW, allPods: !s.allPods });
    else if (!isPod && input === 'c' && s.allPods) {
      set({ ...RESET_VIEW, container: containerNames[(containerNames.indexOf(container ?? '') + 1) % containerNames.length] });
    }
  });

  const errors = [pods.error && `pods: ${pods.error}`, events.error && `events: ${events.error}`].filter(Boolean);

  return (
    <Box flexDirection="column" height={termRows}>
      <Header target={target} pods={sorted} loaded={pods.loaded} restart={!!restartable} />
      {!isPod && <PodStrip pods={sorted} loaded={pods.loaded} selected={selected} allPods={s.allPods} container={container} />}
      <PanelMenu panels={panels} keys={keys} open={openIds} focusedId={focused?.id} />
      {s.dialog === 'help' ? (
        <Help height={bodyHeight} workload={!isPod} />
      ) : visible.length === 0 ? (
        <Box height={bodyHeight} borderStyle="round" borderColor="white" justifyContent="center" alignItems="center">
          <Text>No panels open. Press a key from the panels menu above (1-9, e, i) to open one.</Text>
        </Box>
      ) : (
        <Box flexDirection="column" height={bodyHeight}>
          {grid.map((_, r) => (
            <Box key={r}>
              {boxes
                .filter((b) => b.row === r)
                .map((b) => (
                  <Panel
                    key={b.panel.id}
                    panel={b.panel}
                    label={keys.get(b.panel.id) ?? ''}
                    rows={b.rows}
                    width={b.width}
                    height={b.height}
                    focused={b.panel === focused}
                    paused={s.tops[b.panel.id] !== undefined}
                    timestamps={s.timestamps && !b.panel.plain}
                    mark={s.marks[b.panel.id]}
                    search={search}
                  />
                ))}
            </Box>
          ))}
        </Box>
      )}
      {s.editing && (
        <Text>
          <Text color="yellowBright" bold> search: </Text>
          {s.query}█  {s.query && focused ? `${focused.lines.filter(matches).length} matches in ${focused.title}` : ''}
        </Text>
      )}
      {s.confirm && (
        <Text wrap="truncate-end">
          <Text backgroundColor={ORANGE} color="black" bold>
            {' ⟳ '}
          </Text>
          <Text bold> Restart pod {s.confirm}?</Text> It will be deleted and its controller starts a new one.{' '}
          <Text bold color="yellowBright">y</Text> yes, any other key cancels
        </Text>
      )}
      {s.notice && !s.confirm && <Text color={s.notice.color} wrap="truncate-end"> {s.notice.text}</Text>}
      {errors.length ? <Text color="red" wrap="truncate-end"> {errors.join(' · ')}</Text> : <IssueBar issues={issues} panels={panels} />}
      <Text>{'─'.repeat(columns)}</Text>
      <KeyBar lines={footer} />
    </Box>
  );
}
