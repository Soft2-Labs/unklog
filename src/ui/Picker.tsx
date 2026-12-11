import { useState } from 'react';
import { Box, Text, useApp, useInput, useWindowSize } from 'ink';
import { age } from '../lines.ts';
import type { Target } from '../targets.ts';

interface Props {
  targets: Target[];
  query: string;
  context: string;
  onPick: (t: Target) => void;
}

/** Choose one of several matches; typing filters the list. */
export function Picker({ targets, query, context, onPick }: Props) {
  const { exit } = useApp();
  const { rows, columns } = useWindowSize();
  const [filter, setFilter] = useState('');
  const [sel, setSel] = useState(0);
  const shown = targets.filter((t) => `${t.namespace}/${t.name}`.includes(filter));
  const current = Math.min(sel, shown.length - 1);

  useInput((input, key) => {
    if (key.escape) exit();
    else if (key.return && shown[current]) onPick(shown[current]);
    else if (key.upArrow) setSel(Math.max(0, current - 1));
    else if (key.downArrow) setSel(Math.min(shown.length - 1, current + 1));
    else if (key.backspace || key.delete) setFilter(filter.slice(0, -1));
    else if (input && !key.ctrl && !key.meta) setFilter(filter + input);
  });

  // Rows left for the list: padding (2), boxed top bar + gap (4), column header + rule (2), gap + rule + keys (3), slack (1).
  const height = Math.max(1, rows - 12);
  const rule = <Text dimColor>{'─'.repeat(Math.max(0, columns - 2))}</Text>;
  const start = Math.max(0, Math.min(current - Math.floor(height / 2), shown.length - height));
  const width = (key: keyof Target) => Math.max(key.length, ...targets.map((t) => String(t[key]).length)) + 2;
  const [ns, kind, name, status] = [width('namespace'), width('kind'), width('name'), width('status')];

  return (
    <Box flexDirection="column" paddingX={1} paddingY={1}>
      <Box marginBottom={1} borderStyle="round" borderColor="cyanBright" paddingX={1}>
        <Text wrap="truncate-end">
          <Text bold inverse color="cyanBright"> unklog </Text> › "{query}" · ctx {context} · {shown.length} matches · filter: <Text color="yellow">{filter}█</Text>
        </Text>
      </Box>
      <Text bold color="cyanBright">
        {'  '}
        {'NAMESPACE'.padEnd(ns)}
        {'KIND'.padEnd(kind)}
        {'NAME'.padEnd(name)}
        {'STATUS'.padEnd(status + 2)}AGE
      </Text>
      {rule}
      {shown.slice(start, start + height).map((t, i) => {
        const active = start + i === current;
        return (
          <Text key={`${t.kind}/${t.namespace}/${t.name}`} inverse={active} wrap="truncate-end">
            {active ? '▸ ' : '  '}
            {t.namespace.padEnd(ns)}
            {t.kind.padEnd(kind)}
            {t.name.padEnd(name)}
            <Text color={t.healthy ? 'green' : 'red'}>● {t.status.padEnd(status)}</Text>
            {age(t.created)}
          </Text>
        );
      })}
      <Box flexDirection="column" marginTop={1}>
        {rule}
        <Text>
          {' '}
          <Text bold color="yellowBright">type</Text> filter  <Text bold color="yellowBright">↑ ↓</Text> move  <Text bold color="yellowBright">enter</Text> open  <Text bold color="yellowBright">esc</Text> quit
        </Text>
      </Box>
    </Box>
  );
}
