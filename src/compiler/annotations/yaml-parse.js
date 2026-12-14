// L095-annotations: the YAML of a METADATA block parsed as yaml.v3 parses it for yaml.Unmarshal: the first document
// only, its block mappings and sequences by their indentation, its flow collections and scalars. The answer is a tree
// of nodes, {kind: 'scalar', value, style, tag} | {kind: 'seq', items, tag} | {kind: 'map', pairs: [{key, value}],
// tag}, each with its line, or null for an empty document. An alias is the anchored node itself.

import { flowCollection } from './yaml-flow.js';
import { alias, emptyNode, readProperties, withProperties } from './yaml-props.js';
import {
  endOfNode, isBreak, isExplicitKey, isSeqEntry, isValueIndicator, Reader, skipComment, skipInline, skipToContent,
  YamlError,
} from './yaml-reader.js';
import { blockScalar, canStartPlain, plainScalar, quotedScalar } from './yaml-scalars.js';

/** A node whose content ends on its line: a flow collection, a quoted, block or plain scalar. */
function inlineContent(r, indent) {
  const c = r.ch();
  if (c === '[' || c === '{') return flowCollection(r);
  if (c === '"' || c === '\'') return quotedScalar(r);
  if (c === '|' || c === '>') return blockScalar(r, indent);
  if (canStartPlain(r, false)) return plainScalar(r, indent, false);
  return r.fail(`line ${r.line()}: found character that cannot start any token`);
}

/** The key of a block mapping, written on one line; the reader after it. */
function readKey(r) {
  const props = readProperties(r);
  const c = r.ch();
  if (c === '*') return alias(r);
  if (c === '"' || c === '\'') return withProperties(r, quotedScalar(r), props);
  if (c === '[' || c === '{') return withProperties(r, flowCollection(r), props);
  if (!canStartPlain(r, false)) r.fail('did not find expected key');
  return withProperties(r, plainScalar(r, Infinity, false), props);
}

/** Whether a key and its value indicator, `key:`, start at the position, on one line. */
function hasImplicitKey(r) {
  const { pos, anchors } = r;
  r.anchors = new Map(anchors);
  let found = false;
  try {
    readKey(r);
    skipInline(r);
    found = isValueIndicator(r) && !r.text.slice(pos, r.pos).includes('\n');
  } catch (error) {
    if (!(error instanceof YamlError)) throw error;
  }
  r.pos = pos;
  r.anchors = anchors;
  return found;
}

/**
 * The node at the position. `indent` is the indentation of the collection holding it; `mode` says where it stands:
 * 'line' first on its line, 'value' after a mapping's `key:`, 'item' after a sequence's `- ` or an explicit `? `.
 */
function parseNode(r, indent, mode) {
  if (isSeqEntry(r)) {
    if (mode === 'value') r.fail('block sequence entries are not allowed in this context');
    return blockSeq(r, r.column());
  }
  if (isExplicitKey(r) || hasImplicitKey(r)) {
    if (mode === 'value') r.fail('mapping values are not allowed in this context');
    return blockMap(r, r.column());
  }
  const props = readProperties(r);
  skipInline(r);
  skipComment(r);
  if (isBreak(r.ch())) return withProperties(r, nextLines(r, indent, mode), props);
  if (r.ch() === '*') return alias(r);
  return withProperties(r, inlineContent(r, indent), props);
}

/** A node written on the lines after its key or entry: one indented more than `indent`, else empty. */
function nextLines(r, indent, mode) {
  if (!skipToContent(r)) return emptyNode(r);
  const col = r.column();
  if (col > indent) return parseNode(r, indent, 'line');
  if (mode === 'value' && col === indent && isSeqEntry(r)) return blockSeq(r, col);
  return emptyNode(r);
}

/** Moves past an indicator (`-`, `?`, `:`) and the spaces after it; a tab there is refused. */
function afterIndicator(r) {
  r.pos += 1;
  skipInline(r, false);
  if (r.ch() === '\t') r.fail('found character that cannot start any token');
}

/** One `key: value` pair of a block mapping at column `col`. */
function implicitPair(r, col) {
  const key = readKey(r);
  skipInline(r);
  if (!isValueIndicator(r)) r.fail('could not find expected \':\'');
  r.pos += 1;
  skipInline(r);
  const value = parseNode(r, col, 'value');
  endOfNode(r);
  return { key, value };
}

/** One `? key` pair of a block mapping at column `col`, its `: value` on a line of its own. */
function explicitPair(r, col) {
  afterIndicator(r);
  const key = parseNode(r, col, 'item');
  endOfNode(r);
  if (!skipToContent(r) || r.column() !== col || !isValueIndicator(r)) return { key, value: emptyNode(r) };
  afterIndicator(r);
  const value = parseNode(r, col, 'item');
  endOfNode(r);
  return { key, value };
}

/** A block mapping whose keys stand at column `col`. */
function blockMap(r, col) {
  const node = { kind: 'map', pairs: [], tag: null, line: r.line() };
  for (;;) {
    node.pairs.push(isExplicitKey(r) ? explicitPair(r, col) : implicitPair(r, col));
    if (!skipToContent(r) || r.atDocumentBoundary()) return node;
    const c = r.column();
    if (c < col) return node;
    if (c > col || isSeqEntry(r)) r.fail(`line ${r.line()}: did not find expected key`);
    if (!isExplicitKey(r) && !hasImplicitKey(r)) r.fail(`line ${r.line()}: could not find expected ':'`);
  }
}

/** A block sequence whose `-` entries stand at column `col`. */
function blockSeq(r, col) {
  const node = { kind: 'seq', items: [], tag: null, line: r.line() };
  for (;;) {
    afterIndicator(r);
    node.items.push(parseNode(r, col, 'item'));
    endOfNode(r);
    if (!skipToContent(r) || r.atDocumentBoundary()) return node;
    const c = r.column();
    if (c < col || (c === col && !isSeqEntry(r))) return node;
    if (c > col) r.fail(`line ${r.line()}: did not find expected key`);
  }
}

/** One directive line: `%YAML 1.1` (once) or `%TAG`; any other name or version is refused. */
function directive(r, line, seen) {
  const name = /^%([0-9A-Za-z_-]+)(?:[ \t]|$)/.exec(line)?.[1];
  if (name === 'TAG') return;
  if (name !== 'YAML') r.fail('found unknown directive name');
  if (seen.has('YAML')) r.fail('found duplicate %YAML directive');
  if (!/^%YAML[ \t]+1\.1(?:[ \t]|#|$)/.test(line)) r.fail('found incompatible YAML document');
  seen.add('YAML');
}

/** The directives before a document: `%YAML 1.1` and `%TAG` lines; then `---` must start it. */
function directives(r) {
  const seen = new Set();
  while (r.ch() === '%' && r.column() === 0) {
    const end = r.text.indexOf('\n', r.pos);
    directive(r, r.text.slice(r.pos, end === -1 ? r.text.length : end), seen);
    seen.add('any');
    r.pos = end === -1 ? r.text.length : end;
    if (!skipToContent(r)) break;
  }
  if (seen.has('any') && !r.text.startsWith('---', r.pos)) r.fail('did not find expected <document start>');
}

/**
 * What follows the first document is never parsed, but the token after it must be one the scanner can start: no
 * indicator of a block entry, key or value where the line has gone on, no tab after a `-`.
 */
function afterDocument(r) {
  skipInline(r);
  const sameLine = !r.atIndent() && !isBreak(r.ch()) && r.ch() !== '#';
  if (!skipToContent(r)) return;
  if ('@`'.includes(r.ch()) || (r.ch() === '%' && r.column() !== 0)) {
    r.fail(`line ${r.line()}: found character that cannot start any token`);
  }
  if (sameLine && (isSeqEntry(r) || isExplicitKey(r) || isValueIndicator(r))) {
    r.fail('block sequence entries are not allowed in this context');
  }
  if (isSeqEntry(r) && r.ch(1) === '\t') r.fail('found character that cannot start any token');
  if (r.ch() === '%' && !/^%(?:YAML[ \t]+\d+\.\d+|TAG[ \t])/.test(r.text.slice(r.pos, r.pos + 64))) {
    r.fail('found unknown directive name');
  }
}

/** The root node of the first document of `text`, or null when it has none. Throws a YamlError. */
export function parseYaml(text) {
  const r = new Reader(text);
  if (!skipToContent(r)) return null;
  directives(r);
  let mode = 'line';
  if (r.atDocumentMarker() && r.text.startsWith('---', r.pos)) {
    r.pos += 3;
    skipInline(r);
    skipComment(r);
    if (isBreak(r.ch()) && !skipToContent(r)) return null;
    if (!r.atIndent()) mode = 'value';
  }
  if (r.atDocumentMarker()) return null;
  const root = parseNode(r, -1, mode);
  afterDocument(r);
  return root;
}
