import { Box, Text } from 'ink';
import { type Line, clock } from '../lines.ts';
import { type PanelData, type Row, thumb } from './model.ts';
import { type Span, type Style, syntaxSpans } from './syntax.ts';

interface Props {
  panel: PanelData;
  label: string;
  rows: Row[];
  width: number;
  height: number;
  focused: boolean;
  paused: boolean;
  timestamps: boolean;
  /** Colour log text (the C key). */
  colors: boolean;
  mark?: number;
  search?: RegExp;
}

export function Panel({ panel, label, rows, width, height, focused, paused, timestamps, colors, mark, search }: Props) {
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
        <RowView key={i} row={row} timestamps={timestamps} colors={colors} marked={row.index === mark} search={search} bar={bar && (i >= bar[0] && i < bar[1] ? 'thumb' : 'track')} />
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
  colors: boolean;
  marked: boolean;
  search?: RegExp;
  bar?: 'thumb' | 'track';
}

function RowView({ row, timestamps, colors, marked, search, bar }: RowProps) {
  const { line } = row;
  const severity = line.hit && (line.hit.rule.severity === 'error' ? 'red' : 'yellow');
  return (
    <Text wrap="truncate-end">
      {bar === 'thumb' && <Text color="cyanBright">┃</Text>}
      {bar === 'track' && <Text dimColor>│</Text>}
      <Text color={severity ?? 'cyan'}>{marked ? '›' : severity ? '▌' : ' '}</Text>
      {timestamps && <Text color="blueBright">{row.offset === 0 ? clock(line.ts) : ' '.repeat(8)} </Text>}
      <Text color={KIND_COLOR[line.kind]} italic={line.kind === 'info'}>
        <Highlighted row={row} color={severity} search={search} colors={colors} />
      </Text>
    </Text>
  );
}

// Syntax spans are worked out once per line (lines don't change), not on every render.
const spanCache = new WeakMap<Line, Span[]>();
const spansOf = (line: Line) => {
  let spans = spanCache.get(line);
  if (!spans) spanCache.set(line, (spans = syntaxSpans(line.text)));
  return spans;
};

/**
 * Style each character of the row: log colours (when on), then the rule match, then search
 * matches on top; consecutive characters with the same style share one Text.
 */
function Highlighted({ row, color, search, colors }: { row: Row; color?: string; search?: RegExp; colors: boolean }) {
  const { line, offset, text } = row;
  const styles: (Style | undefined)[] = new Array(text.length).fill(undefined);
  const paint = (start: number, end: number, style: Style) => {
    for (let i = Math.max(0, start - offset); i < Math.min(text.length, end - offset); i++) styles[i] = style;
  };
  if (colors && (line.kind === 'log' || line.kind === 'prev')) for (const sp of spansOf(line)) paint(sp.start, sp.end, sp.style);
  if (line.hit) paint(line.hit.start, line.hit.end, { color, bold: true, underline: true });
  if (search) for (const m of line.text.matchAll(search)) paint(m.index, m.index + m[0].length, { backgroundColor: 'yellow', color: 'black' });

  const parts = [];
  for (let start = 0; start < text.length; ) {
    let end = start + 1;
    while (end < text.length && styles[end] === styles[start]) end++;
    parts.push(<Text key={start} {...styles[start]}>{text.slice(start, end)}</Text>);
    start = end;
  }
  return <>{parts}</>;
}
