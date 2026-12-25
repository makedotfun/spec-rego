// L095-annotations: block YAML structure of a METADATA block: mappings, sequences and the document itself,
// over the comment lines with their `#` and one following space removed, as OPA hands them to go-yaml.
// Inline nodes (flow, quoted, plain and block scalars) are yaml-inline.js; decoding is decode.js.

import { inlineNode, scanFlow } from './yaml-inline.js';
import {
  YamlError, indentOf, isBlankOrComment, nullNode, significantFrom, stripComment,
} from './yaml-util.js';

const isDash = (content) => content === '-' || content.startsWith('- ') || content.startsWith('-\t');

// The mapping key standing at the start of `content` (a line without its indentation), as {key, rest} with
// rest the text after the colon, or null when the line holds no key. A plain key runs to the first `: ` or
// trailing colon; a quoted or flow key is read by the inline reader through a one-line state.
function keyOf(state, content) {
  const head = content[0];
  if ("'\"[{*&!".includes(head)) {
    let scanned;
    try {
      scanned = scanFlow(state, content, 0);
    } catch {
      return null;
    }
    const rest = content.slice(scanned.end);
    if (rest.startsWith(':') && (rest.length === 1 || rest[1] === ' ' || rest[1] === '\t')) {
      return { key: scanned.node, rest: rest.slice(1) };
    }
    return null;
  }
  if ('#|>%@`'.includes(head)) return null;
  for (let i = 0; i < content.length; i++) {
    const c = content[i];
    if (c === '#' && i > 0 && (content[i - 1] === ' ' || content[i - 1] === '\t')) return null;
    if (c === ':' && (i === content.length - 1 || content[i + 1] === ' ' || content[i + 1] === '\t')) {
      const key = content.slice(0, i).trimEnd();
      if (key === '') return null;
      return { key: { kind: 'scalar', value: key, style: 'plain', tag: null }, rest: content.slice(i + 1) };
    }
  }
  return null;
}

// A block node at indentation at least minIndent, or the null node when the next significant line is
// shallower or there is none. state.pos is left at the first line not consumed.
function blockNode(state, minIndent) {
  const at = significantFrom(state.lines, state.pos);
  state.pos = at;
  if (at >= state.lines.length) return nullNode();
  const line = state.lines[at];
  const indent = indentOf(line);
  if (indent < minIndent) return nullNode();
  const content = line.slice(indent);
  if (isDash(content)) return sequenceNode(state, indent);
  if (content === '?' || content.startsWith('? ') || content.startsWith('?\t') || keyOf(state, content) !== null) {
    return mappingNode(state, indent);
  }
  return inlineNode(state, content, minIndent - 1, (m) => blockNode(state, m));
}

function mappingValue(state, rest, indent) {
  if (stripComment(rest).trim() !== '') {
    return inlineNode(state, rest, indent, (m) => blockNode(state, m));
  }
  state.pos += 1;
  const at = significantFrom(state.lines, state.pos);
  if (at >= state.lines.length) {
    state.pos = at;
    return nullNode();
  }
  const nextIndent = indentOf(state.lines[at]);
  const nextContent = state.lines[at].slice(nextIndent);
  if (nextIndent > indent) return blockNode(state, indent + 1);
  if (nextIndent === indent && isDash(nextContent)) return sequenceNode(state, indent);
  state.pos = at;
  return nullNode();
}

function mappingNode(state, indent) {
  const pairs = [];
  for (;;) {
    const at = significantFrom(state.lines, state.pos);
    state.pos = at;
    if (at >= state.lines.length) break;
    const line = state.lines[at];
    const lineIndent = indentOf(line);
    if (lineIndent < indent) break;
    const content = line.slice(lineIndent);
    if (lineIndent === 0 && (content.startsWith('---') || content.startsWith('...'))) break;
    if (lineIndent > indent) throw new YamlError('yaml: did not find expected key');
    if (isDash(content)) break;
    if (content === '?' || content.startsWith('? ') || content.startsWith('?\t')) {
      const key = mappingValue(state, content.slice(1), indent);
      const colonAt = significantFrom(state.lines, state.pos);
      const colonLine = state.lines[colonAt] ?? '';
      if (indentOf(colonLine) !== indent || !colonLine.slice(indent).startsWith(':')) {
        throw new YamlError("yaml: did not find expected ':'");
      }
      state.pos = colonAt;
      pairs.push([key, mappingValue(state, colonLine.slice(indent + 1), indent)]);
      continue;
    }
    const found = keyOf(state, content);
    if (found === null) throw new YamlError("yaml: could not find expected ':'");
    pairs.push([found.key, mappingValue(state, found.rest, indent)]);
  }
  return { kind: 'map', pairs, tag: null };
}

function sequenceNode(state, indent) {
  const items = [];
  for (;;) {
    const at = significantFrom(state.lines, state.pos);
    state.pos = at;
    if (at >= state.lines.length) break;
    const line = state.lines[at];
    const lineIndent = indentOf(line);
    if (lineIndent === 0 && (line.startsWith('---') || line.startsWith('...'))) break;
    if (lineIndent !== indent || !isDash(line.slice(lineIndent))) break;
    const afterDash = line.slice(lineIndent + 1);
    const spaces = /^[ \t]*/.exec(afterDash)[0].length;
    const itemText = afterDash.slice(spaces);
    if (stripComment(itemText).trim() === '') {
      state.pos = at + 1;
      items.push(blockNode(state, indent + 1));
    } else if (isDash(itemText) || keyOf(state, itemText) !== null
      || itemText === '?' || itemText.startsWith('? ')) {
      // A nested block whose first line shares the dash's: rewrite it at the column its content starts.
      const column = lineIndent + 1 + Math.max(spaces, 1);
      state.lines[at] = `${' '.repeat(column)}${itemText}`;
      state.pos = at;
      items.push(blockNode(state, column));
    } else {
      state.pos = at;
      items.push(inlineNode(state, itemText, indent, (m) => blockNode(state, m)));
    }
  }
  return { kind: 'seq', items, tag: null };
}

/**
 * parseYaml(lines): the YAML document of a METADATA block's lines, as a node (yaml-util.js). Only the first
 * document is read, as go-yaml's Unmarshal reads it; a second document after `---` is left alone.
 */
export function parseYaml(lines) {
  for (const line of lines) {
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(line)) {
      throw new YamlError('yaml: control characters are not allowed');
    }
  }
  const state = { lines: [...lines], pos: 0, anchors: new Map() };
  let at = significantFrom(state.lines, 0);
  while (at < state.lines.length && state.lines[at].startsWith('%')) {
    const directive = state.lines[at];
    const version = /^%YAML[ \t]+([0-9]+)\.([0-9]+)/.exec(directive);
    if (version !== null && (Number(version[1]) !== 1 || Number(version[2]) > 1)) {
      throw new YamlError('yaml: found incompatible YAML document');
    }
    at = significantFrom(state.lines, at + 1);
    if (at >= state.lines.length || !state.lines[at].startsWith('---')) {
      throw new YamlError('yaml: did not find expected <document start>');
    }
  }
  state.pos = at;
  if (at < state.lines.length && (state.lines[at] === '---' || state.lines[at].startsWith('--- '))) {
    const rest = state.lines[at].slice(3).trim();
    if (rest === '') state.pos = at + 1;
    else state.lines[at] = rest;
  }
  const node = blockNode(state, 0);
  const end = significantFrom(state.lines, state.pos);
  if (end < state.lines.length) {
    const rest = state.lines[end];
    if (!rest.startsWith('---') && !rest.startsWith('...')) {
      throw new YamlError('yaml: did not find expected <document start>');
    }
  }
  return node;
}
