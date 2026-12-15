import { useEffect, useMemo, useState } from 'react';
import { Box, type Key, Text, useApp, useInput, useWindowSize } from 'ink';
import type { V1Pod } from '@kubernetes/client-node';
import { cannotRestart, owningDeployment, restartPod, rolloutRestart, scale } from '../actions.ts';
import { type Tool, findTool, installHint } from '../handoff.ts';
import type { Line } from '../lines.ts';
import type { Classify } from '../rules.ts';
import { type Kube, type Target, errorMessage, podHealthy } from 'k2ools-commons';
import { useWatch } from 'k2ools-commons/ui';
import { Header, IssueBar, KeyBar, type Mode, ORANGE, PanelMenu, footerHints, menuLines, packHints } from './Bars.tsx';
import { Help } from './Dialogs.tsx';
import { INFO_ID, infoPanel } from './info.ts';
import { useLogHub } from './hooks.ts';
import {
  type Layout, type PanelData, EVENTS_ID, arrange, containerPanels, defaultPanelIds, eventsPanel, findIssues, findLine, layoutRows, streamSpecs,
  workloadPanelIds,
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
  /** Leave the screen for kdiag or file2pod on a pod; unklog comes back when the tool quits. */
  onHandoff: (tool: Tool, pod: { namespace: string; name: string; container?: string }) => void;
  /** A message to show first, e.g. how the tool went. */
  notice?: State['notice'];
}

interface State {
  /** Open panels; undefined until the user opens or closes one, meaning "the defaults for the pod's state". */
  open?: string[];
  focusId?: string;
  full: boolean;
  wrap: boolean;
  timestamps: boolean;
  /** Log text in colour (C), off by default. */
  colors: boolean;
  layout: Layout;
  dialog?: 'help';
  /** An action waiting for the user to confirm it. */
  confirm?: Confirm;
  /** One-line message shown until the next key. */
  notice?: { text: string; color: string };
  /** Index of the issue ] and [ jumped to last. */
  issue: number;
  editing: boolean;
  query: string;
  /** Per panel: first line shown, or undefined to follow the end. */
  tops: Record<string, number | undefined>;
  /** Per panel: line selected by a jump or search. */
  marks: Record<string, number | undefined>;
}

/** Restart one pod, rollout-restart the workload, or scale it (`replicas` is what the user typed so far). */
type Confirm = { kind: 'restart'; pod: string } | { kind: 'rollout' } | { kind: 'scale'; replicas: string };

const LAYOUTS: Layout[] = ['grid', 'rows', 'columns'];
const RESET_VIEW = { open: undefined, focusId: undefined, full: false, tops: {}, marks: {} } satisfies Partial<State>;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function Viewer({ kube, target, classify, tail, sinceSeconds, onTarget, onHandoff, notice }: Props) {
  const { exit } = useApp();
  const { columns, rows: termRows } = useWindowSize();
  const [s, setState] = useState<State>({
    full: false, wrap: false, timestamps: true, colors: false, layout: 'grid', issue: -1, editing: false, query: '', tops: {}, marks: {}, notice,
  });
  const set = (patch: Partial<State>) => setState((prev) => ({ ...prev, ...patch }));
  /** Change state from its latest value, so keys that arrive faster than renders (a held key) all count. */
  const update = (change: (prev: State) => Partial<State>) => setState((prev) => ({ ...prev, ...change(prev) }));

  const isPod = target.kind === 'pod';
  const podSelector = isPod ? { fieldSelector: `metadata.name=${target.name}` } : { labelSelector: target.selector };
  const pods = useWatch(kube, 'pods', target.namespace, podSelector);
  const events = useWatch(kube, 'events', target.namespace);
  const workloads = useWatch(kube, isPod ? undefined : target.kind === 'deployment' ? 'deployments' : 'statefulsets', target.namespace, {
    fieldSelector: `metadata.name=${target.name}`,
  });
  const [hub] = useLogHub({ kube, classify, tail, sinceSeconds });

  // Pods unhealthy first and terminating last.
  const viewPods = useMemo(() => {
    const rank = (p: V1Pod) => (p.metadata?.deletionTimestamp ? 2 : podHealthy(p) ? 1 : 0);
    return [...pods.items].sort((a, b) => rank(a) - rank(b) || a.metadata!.name!.localeCompare(b.metadata!.name!));
  }, [pods.items]);

  // Stream every container in the menu, open or not, so issues are found in closed panels too.
  const specs = useMemo(() => streamSpecs(viewPods), [viewPods]);
  useEffect(() => hub.sync(specs), [hub, specs]);

  // Every panel that can be shown (listed in the menu), and the ones that are open.
  const sources = useMemo<PanelData[]>(() => {
    const lines = (key: string) => hub.lines(key);
    // A workload's panels are labelled by pod: "api-7d9f8b6c4-x2kqp" → "x2kqp"; statefulset pods keep their name ("db-0").
    const label = (pod: V1Pod) => (isPod ? undefined : target.kind === 'statefulset' ? pod.metadata!.name! : pod.metadata!.name!.split('-').pop());
    const owns = (name: string) => !isPod && (name === target.name || name.startsWith(`${target.name}-`));
    return [
      ...viewPods.flatMap((pod) => containerPanels(pod, lines, classify, { label: label(pod) })),
      eventsPanel(events.items, viewPods, owns, classify, !isPod),
    ];
  }, [hub.version, viewPods, events.items]);
  const issues = useMemo(() => findIssues(sources), [sources]);
  const info = infoPanel(target, workloads.items[0], viewPods, issues, sources);
  const panels = [...sources, info];
  const eventsAlert = !!sources.at(-1)?.alert;
  const workload = workloads.items[0];
  // A workload is fully up when it has all its replicas ready and every pod is healthy.
  const ready = (workload?.status?.readyReplicas ?? 0) >= (workload?.spec?.replicas ?? 1) && viewPods.every(podHealthy);
  const fullyUp = (workloads.loaded ? ready : viewPods.every(podHealthy)) && viewPods.length > 0;
  const defaults = isPod ? (viewPods[0] ? defaultPanelIds(viewPods[0], eventsAlert) : [EVENTS_ID]) : workloadPanelIds(viewPods, fullyUp);
  const openIds = new Set(s.open ?? defaults);
  const visible = panels.filter((p) => openIds.has(p.id));
  const keys = new Map(panels.map((p, i) => [p.id, p.id === EVENTS_ID ? 'e' : p.id === INFO_ID ? 'i' : i < 9 ? String(i + 1) : '']));


  /** The focused panel for a state: the one chosen last, else the first one open. */
  const focusIn = (state: State) => visible.find((p) => p.id === state.focusId) ?? visible[0];
  const focused = focusIn(s);
  /** The pod r restarts from a panel: the panel's pod; for a single pod, that pod whatever is focused. */
  const podOf = (panel?: PanelData) => viewPods.find((p) => panel?.id.startsWith(`${p.metadata!.name}/`)) ?? (isPod ? viewPods[0] : undefined);
  const mode: Mode = s.editing ? 'search' : s.confirm?.kind === 'scale' ? 'scale' : s.confirm ? 'confirm' : (s.dialog ?? (s.full ? 'full' : 'grid'));
  const restartable = podOf(focused);
  const kindName = `${target.kind}/${target.name}`;
  const footer = packHints(footerHints(mode), columns);
  const menu = menuLines(panels, keys, columns);

  // Layout: header, panel menu, the panel grid (or one fullscreen panel), then search line, issues, rule and keys.
  const headerHeight = 1 + 2 + menu.length;
  const bottomHeight = (s.editing || s.confirm || s.notice ? 1 : 0) + 2 + footer.length;
  const bodyHeight = Math.max(4, termRows - headerHeight - bottomHeight);
  const grid = s.full && focused ? [[focused]] : arrange(visible, s.layout, columns);
  const boxes = grid.flatMap((row, r) =>
    row.map((panel, c) => {
      const base = Math.floor(columns / row.length);
      const width = base + (c === row.length - 1 ? columns % row.length : 0);
      const height = Math.floor(bodyHeight / grid.length) + (r === grid.length - 1 ? bodyHeight % grid.length : 0);
      // Borders (2), the severity marker (1) and the scrollbar (1), then the timestamp column.
      const textWidth = width - 4 - (s.timestamps && !panel.plain ? 9 : 0);
      const rows = layoutRows(panel.lines, s.tops[panel.id], height - 3, textWidth, s.wrap);
      return { panel, width, height, rows, row: r, center: base * c + width / 2 };
    }),
  );
  const view = boxes.find((b) => b.panel === focused);

  // A panel scrolled to its oldest loaded line loads older ones, keeping the same lines on screen.
  const atTop = JSON.stringify(boxes.filter((b) => s.tops[b.panel.id] !== undefined && b.rows[0]).map((b) => [b.panel.id, b.rows[0]!.index]));
  useEffect(() => {
    for (const [id, index] of JSON.parse(atTop) as [string, number][]) {
      hub.loadEarlier(id, index, (at, count) => {
        const shift = (by: Record<string, number | undefined>) => (by[id] !== undefined && by[id]! >= at ? { ...by, [id]: by[id]! + count } : by);
        setState((prev) => ({ ...prev, tops: shift(prev.tops), marks: shift(prev.marks) }));
      });
    }
  }, [hub, atTop]);

  const search = s.query ? new RegExp(escapeRegExp(s.query), 'gi') : undefined;
  const matcher = (query: string) => (l: Line) => !!query && l.text.toLowerCase().includes(query.toLowerCase());
  const matches = matcher(s.query);

  /** Open or close a panel; an opened panel gets the focus. */
  const toggle = (id: string) => {
    const opening = !openIds.has(id);
    const open = panels.filter((p) => (p.id === id ? opening : openIds.has(p.id))).map((p) => p.id);
    set({ open, focusId: opening ? id : s.focusId === id ? undefined : s.focusId, full: opening ? s.full : false });
  };
  /** A panel's key: open it, or focus it if it is open, or close it if it is focused. */
  const pick = (id: string) => {
    if (openIds.has(id) && focused?.id !== id) set({ focusId: id, full: s.full });
    else toggle(id);
  };
  /** Focus a neighbouring panel: left/right in reading order, up/down to the closest panel in that row. */
  const move = (dRow: number, dCol: number) =>
    update((prev) => {
      // From the latest focus, so moves pressed faster than renders all count.
      const from = boxes.find((b) => b.panel === focusIn(prev));
      if (!from) return {};
      if (dCol) {
        const i = visible.indexOf(from.panel);
        return { focusId: visible[(i + dCol + visible.length) % visible.length]!.id };
      }
      const candidates = boxes.filter((b) => b.row === from.row + dRow);
      const best = candidates.sort((a, b) => Math.abs(a.center - from.center) - Math.abs(b.center - from.center))[0];
      return best ? { focusId: best.panel.id } : {};
    });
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
  /** Scroll the focused panel by `delta` lines; reaching the end follows it again. */
  const scroll = (delta: number) => {
    if (!view) return;
    const { panel, rows } = view;
    const id = panel.id;
    const first = rows[0]?.index ?? 0;
    const span = (rows.at(-1)?.index ?? 0) - first;
    // Near the end the rows start above `top` (filled from above), so start from what is on screen.
    const lastTop = Math.max(0, panel.lines.length - 1 - span);
    update((prev) => {
      const top = Math.min(prev.tops[id] ?? first, lastTop) + delta;
      const follow = delta > 0 && (prev.tops[id] === undefined || top >= lastTop);
      return { tops: { ...prev.tops, [id]: follow ? undefined : Math.max(0, top) } };
    });
  };
  /** Back to the end of the focused panel, following it. */
  const bottom = () => {
    if (!view) return;
    const id = view.panel.id;
    update((prev) => ({ tops: { ...prev.tops, [id]: undefined }, marks: { ...prev.marks, [id]: undefined } }));
  };
  /** Pause the focused panel where it is, or follow its end again. */
  const toggleFollow = () => {
    if (!view) return;
    const id = view.panel.id;
    const first = view.rows[0]?.index ?? 0;
    update((prev) => ({ tops: { ...prev.tops, [id]: prev.tops[id] === undefined ? first : undefined }, marks: { ...prev.marks, [id]: undefined } }));
  };
  /**
   * Run a confirmed action and report how it went. A workload's pods change afterwards, so its
   * view goes back to the default panels, which follow the new pods.
   */
  const act = async (start: string, run: () => Promise<string | void>, done: string, failed: string) => {
    set({ confirm: undefined, notice: { text: start, color: 'yellow' } });
    try {
      const message = await run();
      set({ ...(isPod ? {} : RESET_VIEW), notice: { text: message ?? done, color: 'green' } });
    } catch (err) {
      set({ notice: { text: `${failed}: ${errorMessage(err)}`, color: 'red' } });
    }
  };
  const restart = (pod: V1Pod) => {
    const name = pod.metadata!.name;
    void act(`restarting pod ${name}…`, async () => {
      await restartPod(kube, pod);
      const deployment = isPod ? await owningDeployment(kube, pod).catch(() => undefined) : undefined;
      if (deployment) onTarget(deployment);
    }, `pod ${name} deleted; its controller is starting a new one`, `restart of pod ${name} failed`);
  };
  /** Ask to restart the focused panel's pod, or say why it can't be. */
  const askRestart = () =>
    update((prev) => {
      // The pod of the panel focused now, even if the screen hasn't caught up with the last key yet.
      const pod = podOf(focusIn(prev));
      if (!pod) return { notice: { text: 'focus a pod panel (its key is in the panels menu) to restart that pod', color: 'yellow' } };
      const name = pod.metadata!.name!;
      const why = cannotRestart(pod);
      return why ? { notice: { text: `can't restart ${name}: ${why}`, color: 'red' } } : { confirm: { kind: 'restart', pod: name } };
    });

  /** Hand the terminal to kdiag or file2pod for the focused panel's pod (and container), or say why not. */
  const handOff = (tool: Tool) => {
    const pod = podOf(focused);
    const what = tool === 'kdiag' ? 'diagnose its network' : 'open its files';
    if (!pod) return set({ notice: { text: `focus a pod panel (its key is in the panels menu) to ${what}`, color: 'yellow' } });
    if (!findTool(tool)) return set({ notice: { text: installHint(tool), color: 'red' } });
    const name = pod.metadata!.name!;
    const container = focused?.id.startsWith(`${name}/`) ? focused.id.slice(name.length + 1) : undefined;
    const running = pod.spec?.containers.some((c) => c.name === container);
    onHandoff(tool, { namespace: pod.metadata!.namespace!, name, container: running ? container : undefined });
    exit();
  };

  const handleKey = (input: string, key: Key) => {
    const c = s.confirm;
    if (c?.kind === 'scale') {
      if (key.return && c.replicas) {
        const replicas = Number(c.replicas);
        void act(`scaling ${kindName} to ${replicas}…`, () => scale(kube, target, replicas), `${kindName} scaled to ${replicas} replicas`, `scaling ${kindName} failed`);
      } else if (key.escape) set({ confirm: undefined });
      else if (key.backspace || key.delete) set({ confirm: { ...c, replicas: c.replicas.slice(0, -1) } });
      else if (/^\d+$/.test(input) && c.replicas.length + input.length <= 4) set({ confirm: { ...c, replicas: String(Number(c.replicas + input)) } });
      return;
    }
    if (c) {
      const pod = c.kind === 'restart' ? viewPods.find((p) => p.metadata!.name === c.pod) : undefined;
      if (input === 'y' && pod) return restart(pod);
      if (input === 'y' && c.kind === 'rollout') {
        return void act(`restarting ${kindName}…`, () => rolloutRestart(kube, target), `rollout restart of ${kindName} started: its pods are being replaced`, `rollout restart of ${kindName} failed`);
      }
      // Any other key cancels, and still does its own job (d moves on, r asks again for the focused pod).
      set({ confirm: undefined });
      if (key.escape || input === 'y') return;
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
    else if (byKey) pick(byKey.id);
    else if (input === 'x' && focused) toggle(focused.id);
    else if (key.escape) set(s.full ? { full: false } : { query: '', marks: {} });
    else if (key.return) set({ full: !s.full });
    else if ((key.tab && key.shift) || input === 'a') move(0, -1);
    else if (key.tab || (input === 'd' && !key.ctrl)) move(0, 1);
    else if (input === 'w') move(-1, 0);
    else if (input === 's') move(1, 0);
    else if (key.upArrow || input === 'k') scroll(-1);
    else if (key.downArrow || input === 'j') scroll(1);
    else if (key.leftArrow || key.pageUp || (key.ctrl && input === 'u')) scroll(-page);
    else if (key.rightArrow || key.pageDown || (key.ctrl && input === 'd')) scroll(page);
    else if (input === 'b') bottom();
    else if (input === 'f') toggleFollow();
    else if (input === 'r') askRestart();
    else if (input === 'D') handOff('kdiag');
    else if (input === 'F') handOff('file2pod');
    else if (!isPod && input === 'R') set({ confirm: { kind: 'rollout' } });
    else if (!isPod && input === 'S') set({ confirm: { kind: 'scale', replicas: '' } });
    else if (input === '/') set({ editing: true, query: '' });
    else if (input === 'n' || input === 'N') s.query && findNext(input === 'n' ? 1 : -1, matches);
    else if ((input === ']' || input === '[') && issues.length) {
      const i = (s.issue + (input === ']' ? 1 : -1) + issues.length) % issues.length;
      jump(issues[i]!.panelId, issues[i]!.index, { issue: i });
    }
    else if (input === 'W') set({ wrap: !s.wrap });
    else if (input === 't') set({ timestamps: !s.timestamps });
    else if (input === 'C') update((prev) => ({ colors: !prev.colors }));
    else if (input === 'l') set({ layout: LAYOUTS[(LAYOUTS.indexOf(s.layout) + 1) % LAYOUTS.length]! });
  };
  useInput((input, key) => {
    // Letters typed while a render is busy arrive together as one string; outside text entry, take them one by one.
    const typing = s.editing || s.confirm?.kind === 'scale';
    if (!typing && input.length > 1 && !key.ctrl && !key.meta && /^[\x21-\x7e]+$/.test(input)) {
      for (const ch of input) handleKey(ch, { ...key, shift: /[A-Z]/.test(ch) });
    } else handleKey(input, key);
  });

  const errors = [pods.error && `pods: ${pods.error}`, events.error && `events: ${events.error}`].filter(Boolean);

  return (
    <Box flexDirection="column" height={termRows}>
      <Header target={target} pods={viewPods} loaded={pods.loaded} restart={restartable?.metadata!.name} />
      <PanelMenu lines={menu} keys={keys} open={openIds} focusedId={focused?.id} />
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
                    colors={s.colors}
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
            {s.confirm.kind === 'scale' ? ' ⇅ ' : ' ⟳ '}
          </Text>
          {s.confirm.kind === 'restart' && (
            <Text>
              <Text bold> Restart pod {s.confirm.pod}?</Text> Only this pod is deleted; its controller starts a new one.{' '}
              <Text bold color="yellowBright">y</Text> yes, any other key cancels
            </Text>
          )}
          {s.confirm.kind === 'rollout' && (
            <Text>
              <Text bold> Rollout restart {kindName}?</Text> All its pods are replaced, a few at a time.{' '}
              <Text bold color="yellowBright">y</Text> yes, any other key cancels
            </Text>
          )}
          {s.confirm.kind === 'scale' && (
            <Text>
              <Text bold> Scale {kindName}</Text> (now {workload?.spec?.replicas ?? '?'} replicas) to: <Text color="yellow">{s.confirm.replicas}█</Text>
              {s.confirm.replicas === '0' && <Text color={ORANGE}> stops every pod</Text>}{'  '}
              <Text bold color="yellowBright">enter</Text> scale  <Text bold color="yellowBright">esc</Text> cancel
            </Text>
          )}
        </Text>
      )}
      {s.notice && !s.confirm && <Text color={s.notice.color} wrap="truncate-end"> {s.notice.text}</Text>}
      {errors.length ? <Text color="red" wrap="truncate-end"> {errors.join(' · ')}</Text> : <IssueBar issues={issues} panels={panels} />}
      <Text>{'─'.repeat(columns)}</Text>
      <KeyBar lines={footer} />
    </Box>
  );
}
