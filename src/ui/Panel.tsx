import { Box, Text } from 'ink';
import { type Line, clock } from '../lines.ts';
import { type PanelData, type Row, thumb } from './model.ts';

interface Props {
  panel: PanelData;
  label: string;
  rows: Row[];
  width: number;
  height: number;
  focused: boolean;
  paused: boolean;
  timestamps: boolean;
  mark?: number;
  search?: RegExp;
}

export function Panel({ panel, label, rows, width, height, focused, paused, timestamps, mark, search }: Props) {
  // A scrollbar on the left shows where the view is; always there, so the text doesn't shift when scrolling.
  const bar = rows.length ? thumb(rows[0]!.index, rows.at(-1)!.index - rows[0]!.index + 1, panel.lines.length, height - 3) : undefined;
  return (
    <Box flexDirection="column" width={width} height={height} borderStyle={focused ? 'bold' : 'round'} borderColor={focused ? 'cyanBright' : 'white'} overflow="hidden">
      <Box justifyContent="space-between">
        <Text wrap="truncate-end">
          <Text bold inverse={focused} color={focused ? 'cyanBright' : undefined}>
            {' '}{label} {panel.title}{' '}
          </Text>
          <Text color={panel.color}> {panel.state}</Text>
          {paused && <Text color="yellow"> ⏸ paused</Text>}
        </Text>
        {/* A full-width Ｘ fills two cells: about square in a terminal, with the X centred. */}
        <Text backgroundColor="red" color="whiteBright" bold>
          Ｘ
        </Text>
      </Box>
      {rows.length === 0 && height > 3 && <Text> no logs yet</Text>}
      {rows.map((row, i) => (
        <RowView key={i} row={row} timestamps={timestamps} marked={row.index === mark} search={search} bar={bar && (i >= bar[0] && i < bar[1] ? 'thumb' : 'track')} />
      ))}
      {paused && (
        <Box position="absolute" bottom={0} right={0}>
          <Text color="yellowBright" bold> b </Text>
          <Text color="yellow">↓ bottom </Text>
        </Box>
      )}
    </Box>
  );
}

const KIND_COLOR: Record<Line['kind'], string | undefined> = { log: undefined, prev: undefined, sep: 'cyan', info: 'yellow' };

interface RowProps {
  row: Row;
  timestamps: boolean;
  marked: boolean;
  search?: RegExp;
  bar?: 'thumb' | 'track';
}

function RowView({ row, timestamps, marked, search, bar }: RowProps) {
  const { line } = row;
  const severity = line.hit && (line.hit.rule.severity === 'error' ? 'red' : 'yellow');
  return (
    <Text wrap="truncate-end">
      {bar === 'thumb' && <Text color="cyanBright">┃</Text>}
      {bar === 'track' && <Text dimColor>│</Text>}
      <Text color={severity ?? 'cyan'}>{marked ? '›' : severity ? '▌' : ' '}</Text>
      {timestamps && <Text color="blueBright">{row.offset === 0 ? clock(line.ts) : ' '.repeat(8)} </Text>}
      <Text color={KIND_COLOR[line.kind]} italic={line.kind === 'info'}>
        <Highlighted row={row} color={severity} search={search} />
      </Text>
    </Text>
  );
}

interface Range {
  start: number;
  end: number;
  search: boolean;
}

/** Split the row's text so the rule match and search matches get their own styling. */
function Highlighted({ row, color, search }: { row: Row; color?: string; search?: RegExp }) {
  const { line, offset, text } = row;
  const ranges: Range[] = [];
  if (line.hit) ranges.push({ start: line.hit.start, end: line.hit.end, search: false });
  if (search) for (const m of line.text.matchAll(search)) ranges.push({ start: m.index, end: m.index + m[0].length, search: true });
  ranges.sort((a, b) => a.start - b.start);

  const parts = [];
  let pos = 0;
  for (const r of ranges) {
    const start = Math.max(r.start - offset, pos);
    const end = Math.min(r.end - offset, text.length);
    if (end <= start) continue;
    if (start > pos) parts.push(<Text key={parts.length}>{text.slice(pos, start)}</Text>);
    parts.push(
      r.search ? (
        <Text key={parts.length} backgroundColor="yellow" color="black">{text.slice(start, end)}</Text>
      ) : (
        <Text key={parts.length} color={color} bold underline>{text.slice(start, end)}</Text>
      ),
    );
    pos = end;
  }
  parts.push(<Text key={parts.length}>{text.slice(pos)}</Text>);
  return <>{parts}</>;
}
