// L095-annotations: inline YAML nodes of a METADATA block: flow collections, quoted and plain scalars
// (block scalars are yaml-block.js; see yaml-util.js for the node shapes). An inline value starts on the line state.pos names,
// as the text after a mapping key or a sequence dash, and may run over the lines below it; state.pos is left
// at the first line it did not consume.

import {
  YamlError, aliasNode, finishNode, indentOf, isBlankOrComment, nullNode, readPrefixes, significantFrom,
  stripComment,
} from './yaml-util.js';
import { blockScalar } from './yaml-block.js';

const ESCAPES = {
  0: '\0', a: '\x07', b: '\b', t: '\t', '\t': '\t', n: '\n', v: '\x0b', f: '\f', r: '\r', e: '\x1b',
  ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\x85', _: '\xa0', L: '\u2028', P: '\u2029',
};

// The text of the lines from state.pos on, `first` standing for the current line's remainder, and a way back
// from a consumed length to the line it ends on and that line's leftover.
function streamOf(state, first) {
  const parts = [first, ...state.lines.slice(state.pos + 1)];
  const starts = [];
  let at = 0;
  for (const part of parts) {
    starts.push(at);
    at += part.length + 1;
  }
  return {
    text: parts.join('\n'),
    finish(consumed) {
      let i = starts.length - 1;
      while (i > 0 && starts[i] > consumed) i -= 1;
      const leftover = parts[i].slice(consumed - starts[i]);
      if (stripComment(leftover).trim() !== '') {
        throw new YamlError('yaml: did not find expected node content');
      }
      state.pos += i + 1;
    },
  };
}

// YAML line folding inside a quoted scalar: a single break is a space, k breaks are k-1 newlines, and the
// blanks around a break are trimmed.
function foldBreaks(text) {
  return text.replace(/[ \t]*\n([ \t]*\n)*/g, (m) => {
    const breaks = m.split('\n').length - 1;
    return breaks === 1 ? ' ' : '\n'.repeat(breaks - 1);
  });
}

function scanSingleQuoted(text, at) {
  let out = '';
  let i = at + 1;
  for (;;) {
    if (i >= text.length) throw new YamlError('yaml: found unexpected end of stream');
    if (text[i] === "'") {
      if (text[i + 1] === "'") {
        out += "'";
        i += 2;
      } else return { value: foldBreaks(out), end: i + 1 };
    } else {
      out += text[i];
      i += 1;
    }
  }
}

function scanEscape(text, i) {
  const c = text[i + 1];
  if (c === '\n') return { value: '', end: i + 2 + /^[ \t]*/.exec(text.slice(i + 2))[0].length, raw: true };
  if (Object.hasOwn(ESCAPES, c)) return { value: ESCAPES[c], end: i + 2 };
  const hex = { x: 2, u: 4, U: 8 }[c];
  if (hex !== undefined && new RegExp(`^[0-9a-fA-F]{${hex}}$`).test(text.slice(i + 2, i + 2 + hex))) {
    return { value: String.fromCodePoint(parseInt(text.slice(i + 2, i + 2 + hex), 16)), end: i + 2 + hex };
  }
  throw new YamlError('yaml: found unknown escape character');
}

function scanDoubleQuoted(text, at) {
  const pieces = [];
  let current = '';
  let i = at + 1;
  for (;;) {
    if (i >= text.length) throw new YamlError('yaml: found unexpected end of stream');
    const c = text[i];
    if (c === '"') {
      pieces.push(foldBreaks(current));
      return { value: pieces.join(''), end: i + 1 };
    }
    if (c === '\\') {
      const esc = scanEscape(text, i);
      if (esc.raw) {
        pieces.push(foldBreaks(current.replace(/[ \t]+$/, '')));
        current = '';
      } else current += esc.value;
      i = esc.end;
    } else {
      current += c;
      i += 1;
    }
  }
}

const scanQuoted = (text, at) => (text[at] === "'" ? scanSingleQuoted(text, at) : scanDoubleQuoted(text, at));

// A plain scalar in flow context, from `at`: it ends at a flow indicator or at the `: ` of a flow pair.
function scanFlowPlain(text, at) {
  let i = at;
  while (i < text.length && !',]}'.includes(text[i])) {
    if (text[i] === ':' && (text[i + 1] === ' ' || text[i + 1] === '\n' || ',]}'.includes(text[i + 1] ?? ''))) break;
    if (text[i] === '#' && (text[i - 1] === ' ' || text[i - 1] === '\t')) break;
    i += 1;
  }
  const raw = text.slice(at, i);
  if (raw.trim() === '') throw new YamlError('yaml: did not find expected node content');
  return { value: foldBreaks(raw.trim()), end: i };
}

function skipFlowSpace(text, at) {
  let i = at;
  for (;;) {
    while (i < text.length && ' \t\n'.includes(text[i])) i += 1;
    if (text[i] !== '#') return i;
    while (i < text.length && text[i] !== '\n') i += 1;
  }
}

// One flow node in `text` from `at`: a flow sequence or mapping, a quoted or plain scalar, an alias, any of
// them with anchor/tag prefixes.
export function scanFlow(state, text, at) {
  let i = skipFlowSpace(text, at);
  const { anchor, tag, rest } = readPrefixes(text.slice(i));
  i = text.length - rest.length;
  if (rest === '') throw new YamlError('yaml: did not find expected node content');
  let node;
  let end;
  const head = rest[0];
  if (head === '[' || head === '{') {
    ({ node, end } = head === '[' ? scanFlowSeq(state, text, i) : scanFlowMap(state, text, i));
  } else if (head === "'" || head === '"') {
    const q = scanQuoted(text, i);
    node = { kind: 'scalar', value: q.value, style: head === "'" ? 'single' : 'double', tag: null };
    end = q.end;
  } else if (head === '*') {
    const name = /^[^\s[\]{},]+/.exec(rest.slice(1))?.[0] ?? '';
    node = aliasNode(state, name);
    end = i + 1 + name.length;
  } else if (head === '?' && (rest[1] === ' ' || rest[1] === undefined)) {
    throw new YamlError('yaml: mapping keys are not allowed in this context');
  } else {
    const p = scanFlowPlain(text, i);
    node = { kind: 'scalar', value: p.value, style: 'plain', tag: null };
    end = p.end;
  }
  return { node: finishNode(state, node, anchor, tag), end };
}

function scanFlowSeq(state, text, at) {
  const items = [];
  let i = skipFlowSpace(text, at + 1);
  if (text[i] === ']') return { node: { kind: 'seq', items, tag: null }, end: i + 1 };
  for (;;) {
    const item = scanFlow(state, text, i);
    items.push(item.node);
    i = skipFlowSpace(text, item.end);
    if (text[i] === ']') return { node: { kind: 'seq', items, tag: null }, end: i + 1 };
    if (text[i] !== ',') throw new YamlError("yaml: did not find expected ',' or ']'");
    i = skipFlowSpace(text, i + 1);
    if (text[i] === ']') return { node: { kind: 'seq', items, tag: null }, end: i + 1 };
  }
}

function scanFlowMap(state, text, at) {
  const pairs = [];
  let i = skipFlowSpace(text, at + 1);
  if (text[i] === '}') return { node: { kind: 'map', pairs, tag: null }, end: i + 1 };
  for (;;) {
    let explicit = false;
    if (text[i] === '?' && text[i + 1] === ' ') {
      explicit = true;
      i += 2;
    }
    const key = scanFlow(state, text, i);
    i = skipFlowSpace(text, key.end);
    let value = nullNode();
    if (text[i] === ':') {
      const v = scanFlow(state, text, i + 1);
      value = v.node;
      i = skipFlowSpace(text, v.end);
    } else if (explicit) throw new YamlError("yaml: did not find expected ':'");
    pairs.push([key.node, value]);
    if (text[i] === '}') return { node: { kind: 'map', pairs, tag: null }, end: i + 1 };
    if (text[i] !== ',') throw new YamlError("yaml: did not find expected ',' or '}'");
    i = skipFlowSpace(text, i + 1);
    if (text[i] === '}') return { node: { kind: 'map', pairs, tag: null }, end: i + 1 };
  }
}

const PLAIN_FORBIDDEN_START = ',[]{}#&*!|>\'"%@`';

// A plain scalar starting as `text` on the current line, folded with its more-indented continuation lines.
function plainScalar(state, text, parentIndent) {
  const first = stripComment(text);
  const head = first[0];
  if (PLAIN_FORBIDDEN_START.includes(head)) {
    throw new YamlError('yaml: found character that cannot start any token');
  }
  if ((head === '-' || head === '?' || head === ':') && (first[1] === ' ' || first[1] === undefined)) {
    const what = head === '-' ? 'block sequence entries' : head === '?' ? 'mapping keys' : 'mapping values';
    throw new YamlError(`yaml: ${what} are not allowed in this context`);
  }
  const pieces = [first];
  let i = state.pos + 1;
  let blanks = 0;
  for (; i < state.lines.length; i++) {
    const line = state.lines[i];
    if (line.trim() === '') {
      blanks += 1;
      continue;
    }
    if (isBlankOrComment(line) || indentOf(line) <= parentIndent) break;
    pieces.push('\n'.repeat(blanks), stripComment(line.trim()));
    blanks = 0;
  }
  state.pos = i - blanks;
  const value = pieces.join(' ').replace(/ (\n+) /g, (m, breaks) => '\n'.repeat(breaks.length));
  if (value.includes(': ') || value.includes(':\t') || value.endsWith(':')) {
    throw new YamlError('yaml: mapping values are not allowed in this context');
  }
  return { kind: 'scalar', value, style: 'plain', tag: null };
}

/**
 * The inline node of `text`, the remainder of the current line, in block context under `parentIndent`.
 * `blockBelow(minIndent)` reads a nested block node when only anchor/tag prefixes stand on the line.
 */
export function inlineNode(state, text, parentIndent, blockBelow) {
  const { anchor, tag, rest } = readPrefixes(text);
  if (rest === '' || stripComment(rest).trim() === '') {
    state.pos += 1;
    const next = significantFrom(state.lines, state.pos);
    const node = next < state.lines.length && indentOf(state.lines[next]) > parentIndent
      ? blockBelow(parentIndent + 1)
      : nullNode();
    return finishNode(state, node, anchor, tag);
  }
  const head = rest[0];
  let node;
  if (head === '[' || head === '{' || head === "'" || head === '"') {
    const stream = streamOf(state, rest);
    const scanned = scanFlow(state, stream.text, 0);
    node = scanned.node;
    stream.finish(scanned.end);
  } else if (head === '|' || head === '>') {
    node = blockScalar(state, rest, parentIndent);
  } else if (head === '*') {
    const name = /^[^\s[\]{},]+/.exec(rest.slice(1))?.[0] ?? '';
    if (stripComment(rest.slice(1 + name.length)).trim() !== '') {
      throw new YamlError('yaml: did not find expected comment or line break');
    }
    node = aliasNode(state, name);
    state.pos += 1;
  } else {
    node = plainScalar(state, rest, parentIndent);
  }
  return finishNode(state, node, anchor, tag);
}
