// L095-annotations: the block half of the YAML reader for METADATA blocks, as go.yaml.in/yaml/v3
// reads the comment text OPA hands it: block mappings and sequences by indentation, block scalars,
// document markers (only the first document is decoded, as yaml.Unmarshal does), and inline values
// from scan.js and flow.js. The result is one node; a syntax error is a YamlError.

import { buildMap, readFlow } from './flow.js';
import {
  applyPrefix, fail, hasPrefix, isBlankRest, nullNode, plainCut, readPlain, readPrefix,
  readQuoted, taggedScalar,
} from './scan.js';

export { YamlError } from './scan.js';

// The lines of the YAML text: raw, indent (spaces), content past the indent, and whether the line is
// blank or a comment alone. A tab in the indentation of a content line is a YAML error.
function linesOf(text) {
  return text.split('\n').map((raw) => {
    const indent = /^ */.exec(raw)[0].length;
    const content = raw.slice(indent);
    if (content.startsWith('\t') && content.trim() !== '') fail('found character that cannot start any token: tab');
    return { raw, indent, content, blank: content.trim() === '' || content.startsWith('#') };
  });
}

function peek(state) {
  let i = state.i;
  while (i < state.lines.length && state.lines[i].blank) i += 1;
  return state.lines[i];
}

function take(state) {
  while (state.i < state.lines.length && state.lines[state.i].blank) state.i += 1;
  const line = state.lines[state.i];
  state.i += 1;
  return line;
}

const isDocMark = (line, mark) => line !== undefined && line.indent === 0 &&
  (line.content === mark || line.content.startsWith(`${mark} `) || line.content.startsWith(`${mark}\t`));

/** parseYAML(text): the first YAML document of `text` as a node, or a YamlError. */
export function parseYAML(text) {
  const state = { lines: linesOf(text), i: 0, anchors: new Map() };
  let line = peek(state);
  while (line !== undefined && line.indent === 0 && line.content.startsWith('%')) {
    take(state);
    line = peek(state);
  }
  if (isDocMark(line, '---')) {
    const rest = line.content.slice(3).trim();
    take(state);
    if (rest !== '') {
      state.lines.splice(state.i, 0, { raw: rest, indent: 0, content: rest, blank: false });
    }
  }
  line = peek(state);
  if (line === undefined || isDocMark(line, '...') || isDocMark(line, '---')) return nullNode();
  const node = parseBlock(state, line.indent);
  line = peek(state);
  if (line !== undefined && !isDocMark(line, '...') && !isDocMark(line, '---')) {
    fail('did not find expected <document start>');
  }
  return node;
}

// A block node whose lines sit at `indent` or deeper: a sequence, a mapping, or a lone scalar.
function parseBlock(state, indent) {
  const line = peek(state);
  if (line === undefined || line.indent < indent) return nullNode();
  if (isSeqItem(line)) return parseSeq(state, line.indent);
  if (mapKeyAt(state, line) !== null) return parseMap(state, line.indent);
  take(state);
  return parseInline(state, line.content, line.indent - 1, true);
}

const isSeqItem = (line) => line.content === '-' || line.content.startsWith('- ') || line.content.startsWith('-\t');

// The key of a mapping entry starting `line`, as [keyNode, restAfterColon], or null when the line
// starts no mapping. Reading a quoted or flow key does not consume state lines past this one: such a
// key spanning lines is left to fail as a scalar, which no annotation field accepts anyway.
function mapKeyAt(state, line) {
  const { content } = line;
  if (content.startsWith('? ') || content === '?') return ['explicit', content.slice(1).trim()];
  const [prefix, rest] = readPrefix(content);
  const body = hasPrefix(prefix) ? rest : content;
  if (body.startsWith("'") || body.startsWith('"')) {
    const sub = { lines: [], i: 0, anchors: state.anchors };
    try {
      const [value, after] = readQuoted(sub, body);
      const m = /^[ \t]*:(?:[ \t]+(.*))?$/.exec(after);
      return m === null ? null : [taggedScalar(value, 'single', prefix.tag), m[1] ?? ''];
    } catch {
      return null;
    }
  }
  if (body.startsWith('{') || body.startsWith('[')) {
    const sub = { lines: [], i: 0, anchors: new Map(state.anchors) };
    try {
      const [node, after] = readFlow(sub, body);
      const m = /^[ \t]*:(?:[ \t]+(.*))?$/.exec(after);
      return m === null ? null : [node, m[1] ?? ''];
    } catch {
      return null;
    }
  }
  if (body.startsWith('*')) {
    const m = /^(\*[^\s[\]{},#]+)[ \t]*:(?:[ \t]+(.*))?$/.exec(body);
    if (m === null) return null;
    const node = state.anchors.get(m[1].slice(1));
    if (node === undefined) fail(`unknown anchor '${m[1].slice(1)}' referenced`);
    return [node, m[2] ?? ''];
  }
  const cut = plainCut(body, false);
  if (cut >= body.length || body[cut] !== ':') return null;
  const keyText = body.slice(0, cut).trim();
  if (keyText === '' || /^[!&*[\]{},#|>@`%]/.test(keyText) || /^[-?:](\s|$)/.test(keyText)) return null;
  const after = body.slice(cut + 1);
  if (after !== '' && !/^[ \t]/.test(after)) return null;
  return [taggedScalar(keyText, 'plain', prefix.tag), after.trim()];
}

function parseMap(state, indent) {
  const entries = [];
  for (;;) {
    const line = peek(state);
    if (line === undefined || line.indent !== indent) break;
    const found = mapKeyAt(state, line);
    if (found === null) break;
    take(state);
    if (found[0] === 'explicit') {
      entries.push(explicitPair(state, indent, found[1]));
      continue;
    }
    const [key, rest] = found;
    entries.push([key, parseValue(state, rest, indent)]);
  }
  if (entries.length === 0) fail('could not find expected node content');
  return buildMap(entries);
}

// An explicit `? key` entry: the key inline or as a block below, then a `: value` line at `indent`.
function explicitPair(state, indent, rest) {
  const key = rest === '' ? parseBlock(state, indent + 1) : parseInline(state, rest, indent, true);
  const line = peek(state);
  if (line === undefined || line.indent !== indent || !(line.content === ':' || line.content.startsWith(': '))) {
    return [key, nullNode()];
  }
  take(state);
  return [key, parseValue(state, line.content.slice(1).trim(), indent)];
}

function parseSeq(state, indent) {
  const items = [];
  for (;;) {
    const line = peek(state);
    if (line === undefined || line.indent !== indent || !isSeqItem(line)) break;
    take(state);
    const after = line.content.slice(1);
    const spaces = /^[ \t]*/.exec(after)[0].length;
    const content = after.slice(spaces);
    if (content === '' || content.startsWith('#')) {
      const next = peek(state);
      items.push(next !== undefined && next.indent > indent ? parseBlock(state, next.indent) : nullNode());
      continue;
    }
    // The item's content sits at its own column; a mapping or sequence there aligns to that column.
    const column = indent + 1 + Math.max(spaces, 1);
    state.lines.splice(state.i, 0, { raw: `${' '.repeat(column)}${content}`, indent: column, content, blank: false });
    items.push(parseBlock(state, column));
  }
  return { t: 'seq', items };
}

// The value of a mapping entry: inline after the colon, a nested block below, a block sequence at
// the key's own indentation, or null.
function parseValue(state, rest, indent) {
  if (rest !== '' && !rest.startsWith('#')) return parseInline(state, rest, indent, false);
  const next = peek(state);
  if (next === undefined) return nullNode();
  if (next.indent > indent) return parseBlock(state, next.indent);
  if (next.indent === indent && isSeqItem(next)) return parseSeq(state, indent);
  return nullNode();
}

// An inline value on a line already taken: a flow collection, a quoted or plain scalar, a block
// scalar, an alias, each with any anchor/tag prefix; a prefix alone takes the block below it.
// `minIndent` bounds plain continuations and block scalar content. `lone` is a root scalar, whose
// continuations may sit at its own indentation.
function parseInline(state, text, minIndent, lone) {
  const [prefix, rest] = readPrefix(text);
  if (rest === '' || rest.startsWith('#')) {
    if (!hasPrefix(prefix)) fail('could not find expected node content');
    const next = peek(state);
    const node = next !== undefined && next.indent > minIndent ? parseBlock(state, next.indent) : nullNode();
    return applyPrefix(state, prefix, node);
  }
  let node;
  let tail;
  if (rest.startsWith('{') || rest.startsWith('[')) [node, tail] = readFlow(state, rest);
  else if (rest.startsWith("'") || rest.startsWith('"')) {
    const [value, after] = readQuoted(state, rest);
    node = taggedScalar(value, 'single', prefix.tag);
    tail = after;
  } else if (rest.startsWith('*')) {
    const m = /^\*([^\s[\]{},#]+)/.exec(rest);
    if (m === null) fail('did not find expected alphabetic or numeric character');
    node = state.anchors.get(m[1]);
    if (node === undefined) fail(`unknown anchor '${m[1]}' referenced`);
    tail = rest.slice(m[0].length);
  } else if (/^[|>][+-]?[1-9]?[ \t]*(#.*)?$/.test(rest) || /^[|>][1-9][+-]?[ \t]*(#.*)?$/.test(rest)) {
    node = taggedScalar(blockScalar(state, rest, minIndent), rest[0] === '|' ? 'literal' : 'folded', prefix.tag);
    tail = '';
  } else {
    const [value, after] = readPlain(state, rest, lone ? minIndent : minIndent);
    node = taggedScalar(value, 'plain', prefix.tag);
    tail = after;
  }
  if (!isBlankRest(tail)) fail(`did not find expected node content: ${tail.trim()}`);
  return applyPrefix(state, prefix, node);
}

// A literal (|) or folded (>) block scalar: the lines below, indented past `minIndent`, with the
// header's chomping (+ keep, - strip, default clip) and explicit indentation digit.
function blockScalar(state, header, minIndent) {
  const folded = header[0] === '>';
  const chomp = header.includes('+') ? 'keep' : header.includes('-') ? 'strip' : 'clip';
  const digit = /[1-9]/.exec(header);
  let blockIndent = digit === null ? null : minIndent + 1 + Number(digit[0]) - 1;
  const rows = [];
  while (state.i < state.lines.length) {
    const line = state.lines[state.i];
    if (line.raw.trim() === '') {
      rows.push('');
      state.i += 1;
      continue;
    }
    if (blockIndent === null) {
      if (line.indent <= minIndent) break;
      blockIndent = line.indent;
    }
    if (line.indent < blockIndent) break;
    rows.push(line.raw.slice(blockIndent));
    state.i += 1;
  }
  let trailing = 0;
  while (rows.length > 0 && rows[rows.length - 1] === '') {
    rows.pop();
    trailing += 1;
  }
  let body = folded ? foldBlock(rows) : rows.join('\n');
  if (rows.length > 0 && chomp === 'clip') body += '\n';
  if (rows.length > 0 && chomp === 'keep') body += `\n${'\n'.repeat(trailing)}`;
  return body;
}

// Folded block scalar lines: single breaks fold to spaces, blank lines to newlines, and lines that
// are themselves indented keep their breaks.
function foldBlock(rows) {
  const parts = [];
  let blanks = 0;
  for (const row of rows) {
    if (row === '') {
      blanks += 1;
      continue;
    }
    if (parts.length === 0) parts.push(row);
    else if (blanks > 0) parts.push(`${'\n'.repeat(blanks)}${row}`);
    else if (row.startsWith(' ') || parts[parts.length - 1].endsWith(' ')) parts.push(`\n${row}`);
    else parts.push(` ${row}`);
    blanks = 0;
  }
  return parts.join('');
}

