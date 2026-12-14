// L095-annotations: the scalars of yaml.v3's scanner: plain (block and flow), single and double quoted, and the
// literal and folded block scalars. Each answers the scalar node and leaves the reader after it.

import { isBlank, isBlankz, isBreak, isFlowIndicator } from './yaml-reader.js';

const scalar = (value, style, line) => ({ kind: 'scalar', value, style, tag: null, line });

/** The characters that cannot start a plain scalar, `-`, `?` and `:` aside (they can, before a non-blank). */
const INDICATORS = '-?:,[]{}#&*!|>\'"%@`';

/** Whether a plain scalar can start at the position (in the flow context when `flow`). */
export function canStartPlain(r, flow) {
  const c = r.ch();
  if (isBlankz(c)) return false;
  if (!INDICATORS.includes(c)) return true;
  if (c === '-') return !isBlankz(r.ch(1));
  if (c === '?' || c === ':') return !flow && !isBlankz(r.ch(1));
  return false;
}

/** Whether the plain scalar's line ends at the position: `: `, ` #`, and in the flow context its indicators. */
function plainStops(r, flow) {
  const c = r.ch();
  if (c === ':' && isBlankz(r.ch(1))) return true;
  if (c === '#' && isBlank(r.text[r.pos - 1] ?? '')) return true;
  return flow && (isFlowIndicator(c) || c === '?');
}

/** One line of a plain scalar from the position: its text without trailing blanks; the reader at its stop. */
function plainLine(r, flow) {
  const start = r.pos;
  let end = r.pos;
  while (!isBreak(r.ch()) && !plainStops(r, flow)) {
    if (!isBlank(r.ch())) end = r.pos + 1;
    r.pos += 1;
  }
  const text = r.text.slice(start, end);
  const broke = isBreak(r.ch());
  if (broke) r.pos = end;
  return { text, broke };
}

/**
 * Where a plain scalar's next line starts, or -1 when the scalar ends at this line break: a blank line folds, a
 * comment, a document marker or (in the block context) a line indented no more than `indent` ends it.
 */
function plainContinuation(r, indent, flow) {
  let p = r.pos;
  let breaks = 0;
  while (r.text[p] === '\n' || isBlank(r.text[p] ?? '')) {
    if (r.text[p] === '\n') breaks += 1;
    p += 1;
  }
  if (p >= r.text.length || r.text[p] === '#') return null;
  const col = r.column(p);
  if (col === 0 && (r.text.startsWith('---', p) || r.text.startsWith('...', p)) && isBlankz(r.text[p + 3] ?? '')) {
    return null;
  }
  if (!flow && col <= indent) return null;
  const lead = r.text.slice(p - col, p);
  if (!flow && lead.includes('\t') && lead.indexOf('\t') <= indent) r.fail('found a tab character that violates indentation');
  return { p, breaks };
}

/** A plain scalar: its lines folded, continued while indented more than `indent` (the flow context: any line). */
export function plainScalar(r, indent, flow) {
  const line = r.line();
  let { text: value, broke } = plainLine(r, flow);
  while (broke && !r.eof()) {
    const next = plainContinuation(r, indent, flow);
    if (next === null) break;
    r.pos = next.p;
    const more = plainLine(r, flow);
    value += (next.breaks > 1 ? '\n'.repeat(next.breaks - 1) : ' ') + more.text;
    broke = more.broke;
  }
  return scalar(value, 'plain', line);
}

/** The blanks and line breaks inside a quoted scalar, folded: one break is a space, n breaks are n-1 newlines. */
function quotedBreaks(r) {
  let breaks = 0;
  while (isBlank(r.ch()) || r.ch() === '\n') {
    if (r.ch() === '\n') breaks += 1;
    r.pos += 1;
  }
  if (r.atDocumentMarker()) r.fail('found unexpected document indicator');
  return breaks === 1 ? ' ' : '\n'.repeat(breaks - 1);
}

const SIMPLE_ESCAPES = new Map([
  ['0', '\0'], ['a', '\x07'], ['b', '\b'], ['t', '\t'], ['\t', '\t'], ['n', '\n'], ['v', '\v'], ['f', '\f'],
  ['r', '\r'], ['e', '\x1b'], [' ', ' '], ['"', '"'], ['/', '/'], ['\\', '\\'], ['N', '\u0085'], ['_', '\u00a0'],
  ['L', '\u2028'], ['P', '\u2029'],
]);
const HEX_ESCAPES = new Map([['x', 2], ['u', 4], ['U', 8]]);

/** The escape after a backslash in a double-quoted scalar; the reader after it. */
function escape(r) {
  const c = r.ch();
  r.pos += 1;
  if (SIMPLE_ESCAPES.has(c)) return SIMPLE_ESCAPES.get(c);
  const width = HEX_ESCAPES.get(c);
  if (width === undefined) r.fail('found unknown escape character');
  const hex = r.text.slice(r.pos, r.pos + width);
  if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length !== width) r.fail('did not find expected hexdecimal number');
  r.pos += width;
  const code = Number.parseInt(hex, 16);
  if ((code >= 0xd800 && code <= 0xdfff) || code > 0x10ffff) r.fail('found invalid Unicode character escape code');
  return String.fromCodePoint(code);
}

/** The text of one quoted line's character run, `'`-doubled or `\`-escaped by its style. */
function quotedChar(r, single) {
  const c = r.ch();
  if (single && c === '\'' && r.ch(1) === '\'') {
    r.pos += 2;
    return '\'';
  }
  r.pos += 1;
  if (single || c !== '\\') return c;
  if (r.ch() === '\n') {
    r.pos += 1;
    while (isBlank(r.ch())) r.pos += 1;
    return '';
  }
  return escape(r);
}

/** A single- or double-quoted scalar, its lines folded. */
export function quotedScalar(r) {
  const line = r.line();
  const quote = r.ch();
  const single = quote === '\'';
  r.pos += 1;
  let value = '';
  let pending = '';
  for (;;) {
    if (r.eof()) r.fail(`line ${r.line()}: found unexpected end of stream`);
    const c = r.ch();
    if (c === quote && !(single && r.ch(1) === '\'')) break;
    if (isBlank(c) || c === '\n') {
      const start = r.pos;
      while (isBlank(r.ch())) r.pos += 1;
      if (r.ch() === '\n') pending = quotedBreaks(r);
      else pending = r.text.slice(start, r.pos);
      continue;
    }
    value += pending + quotedChar(r, single);
    pending = '';
  }
  r.pos += 1;
  return scalar(value + pending, single ? 'single' : 'double', line);
}

/** The header of a block scalar after `|` or `>`: its chomping (`+`, `-` or none) and indentation indicator. */
function blockHeader(r) {
  let chomp = '';
  let increment = 0;
  for (let i = 0; i < 2; i += 1) {
    const c = r.ch();
    if ((c === '+' || c === '-') && chomp === '') {
      chomp = c;
      r.pos += 1;
    } else if (c >= '0' && c <= '9' && increment === 0) {
      if (c === '0') r.fail('found an indentation indicator equal to 0');
      increment = Number(c);
      r.pos += 1;
    }
  }
  while (isBlank(r.ch())) r.pos += 1;
  if (r.ch() === '#') while (!isBreak(r.ch())) r.pos += 1;
  if (!isBreak(r.ch())) r.fail('did not find expected comment or line break');
  return { chomp, increment };
}

/** The lines of a block scalar indented at least `indent` (0: found from its first non-empty line). */
function blockLines(r, parentIndent, increment) {
  let indent = increment > 0 ? Math.max(parentIndent, 0) + increment : 0;
  const lines = [];
  while (r.ch() === '\n') {
    const start = r.pos + 1;
    let p = start;
    while (r.text[p] === ' ' && (indent === 0 || p - start < indent)) p += 1;
    const rest = r.text[p] ?? '';
    if (rest === '\t' && (indent === 0 || p - start < indent)) {
      r.fail('found a tab character where an indentation space is expected');
    }
    if (indent === 0 && !isBreak(rest)) indent = Math.max(p - start, parentIndent + 1, 1);
    if (!isBreak(rest) && p - start < indent) break;
    const end = r.text.indexOf('\n', p);
    lines.push(r.text.slice(p, end === -1 ? r.text.length : end));
    r.pos = end === -1 ? r.text.length : end;
  }
  return lines;
}

/** Folds a folded block scalar's lines: lines of text join with a space, more-indented and empty lines keep breaks. */
function fold(lines) {
  let out = '';
  lines.forEach((text, i) => {
    if (i === 0) out = text;
    else if (text === '' || isBlank(text[0]) || lines[i - 1] === '' || isBlank(lines[i - 1][0])) out += `\n${text}`;
    else out += ` ${text}`;
  });
  return out;
}

/** A literal (`|`) or folded (`>`) block scalar; `parentIndent` is the indentation of the node holding it. */
export function blockScalar(r, parentIndent) {
  const line = r.line();
  const literal = r.ch() === '|';
  r.pos += 1;
  const { chomp, increment } = blockHeader(r);
  const lines = blockLines(r, parentIndent, increment);
  let last = lines.length;
  while (last > 0 && lines[last - 1] === '') last -= 1;
  const body = literal ? lines.slice(0, last).join('\n') : fold(lines.slice(0, last));
  const trailing = lines.length - last;
  let value = body;
  if (last > 0 && chomp !== '-') value += '\n';
  if (chomp === '+') value += '\n'.repeat(trailing);
  return scalar(value, literal ? 'literal' : 'folded', line);
}
