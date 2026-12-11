import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syntaxSpans } from './syntax.ts';

/** The coloured pieces of a line as [text, colour or "dim"]. */
const pieces = (text: string) => syntaxSpans(text).map((s) => [text.slice(s.start, s.end), s.style.dimColor ? 'dim' : s.style.color]);

test('colours an access log line like highlight.js accesslog', () => {
  const line = '10.0.0.7 - - [11/Dec/2026:09:02:25 +0000] "GET /api/orders HTTP/1.1" 200 512';
  assert.deepEqual(pieces(line), [
    ['10.0.0.7', 'yellow'],
    ['[11/Dec/2026:09:02:25 +0000]', 'blue'],
    ['"GET /api/orders HTTP/1.1"', 'green'],
    ['200', 'yellow'],
    ['512', 'yellow'],
  ]);
});

test('colours levels, exceptions, keys and URLs', () => {
  assert.deepEqual(pieces('2026-12-07 10:20:18.864 ERROR java.lang.NullPointerException url=https://x.io/a'), [
    ['2026-12-07 10:20:18.864', 'blue'],
    ['ERROR', 'red'],
    ['java.lang.NullPointerException', 'red'],
    ['url', 'cyan'],
    ['https://x.io/a', 'cyan'],
  ]);
  assert.deepEqual(pieces('WARN retrying'), [['WARN', 'yellow']]);
  assert.deepEqual(pieces('Information is not a level'), []);
});

test('dims stack frames', () => {
  assert.deepEqual(pieces('\tat com.example.App.run(App.java:12)'), [['\tat com.example.App.run(App.java:12)', 'dim']]);
  assert.deepEqual(pieces('    ... 10 more'), [['    ... 10 more', 'dim']]);
});
