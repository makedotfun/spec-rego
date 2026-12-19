// L095-annotations: the YAML of a METADATA block, read as go.yaml.in/yaml/v3 reads OPA's blocks: block mappings and
// sequences, flow collections, plain, quoted and block scalars, comments. The result is a tree of nodes, each with
// the YAML line it starts on: {kind: 'map', entries: [[key, value]]}, {kind: 'seq', items}, {kind: 'scalar', text,
// plain} (plain false for a quoted scalar). resolve() gives a node's value the way yaml.v3 decodes into `any`.

import { readFlowCollection, readQuoted } from './flow.js';
import { YamlError } from './yaml-error.js';

export { YamlError };

const scalar = (text, plain, line) => ({ kind: 'scalar', text, plain, line });
const isSeqItem = (text) => text === '-' || text.startsWith('- ');

// The text of `s` before its comment: a `#` at the start or after a blank, outside quotes.
function cutComment(s) {
  let quote = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote !== null) {
      if (ch === '\\' && quote === '"') i += 1;
      else if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      if (i === 0 || /[\s,[{:]/.test(s[i - 1])) quote = ch;
    } else if (ch === '#' && (i === 0 || s[i - 1] === ' ' || s[i - 1] === '\t')) {
      return s.slice(0, i).trimEnd();
    }
  }
  return s.trimEnd();
}

function splitLines(text) {
  const lines = [];
  text.split('\n').forEach((raw, i) => {
    const line = i + 1;
    const body = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const indent = body.length - body.trimStart().length;
    if (body[indent] === '\t' || /\t/.test(body.slice(0, indent))) {
      throw new YamlError(line, 'found a tab character where an indentation space is expected');
    }
    const content = cutComment(body.slice(indent));
    lines.push({ indent, raw: body, content, line, blank: content === '' });
  });
  return lines;
}

// The position of the `:` that ends a mapping key in `text`, or -1: a `:` followed by a blank or the end, outside
// quotes and flow brackets.
function keyColon(text) {
  let quote = null;
  let depth = 0;
  if (text.startsWith('[') || text.startsWith('{')) return -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote !== null) {
      if (ch === '\\' && quote === '"') i += 1;
      else if (ch === quote) quote = null;
    } else if ((ch === '"' || ch === "'") && i === 0) {
      quote = ch;
    } else if (ch === '[' || ch === '{') depth += 1;
    else if (ch === ']' || ch === '}') depth -= 1;
    else if (ch === ':' && depth === 0 && (i === text.length - 1 || text[i + 1] === ' ' || text[i + 1] === '\t')) return i;
  }
  return -1;
}

class Parser {
  constructor(lines) {
    this.lines = lines;
    this.i = 0;
  }

  peek() {
    while (this.i < this.lines.length && this.lines[this.i].blank) this.i += 1;
    return this.i < this.lines.length ? this.lines[this.i] : null;
  }

  take() {
    const l = this.peek();
    this.i += 1;
    return l;
  }

  // The node whose first line is the current one.
  parseBlock() {
    const l = this.peek();
    if (isSeqItem(l.content)) return this.parseSeq(l.indent);
    if (keyColon(l.content) >= 0) return this.parseMap(l.indent);
    this.take();
    return this.parseValue(l.content, l, -1);
  }

  parseSeq(indent) {
    const node = { kind: 'seq', items: [], line: this.peek().line };
    for (let l = this.peek(); l !== null && l.indent === indent && isSeqItem(l.content); l = this.peek()) {
      this.take();
      const rest = l.content.slice(1).trimStart();
      if (rest === '') {
        node.items.push(this.parseNested(indent, false));
      } else {
        const col = indent + l.content.length - rest.length;
        node.items.push(this.parseInline(rest, col, l, indent));
      }
    }
    this.checkDedent(indent);
    return node;
  }

  parseMap(indent) {
    const node = { kind: 'map', entries: [], line: this.peek().line };
    const seen = new Map();
    for (let l = this.peek(); l !== null && l.indent === indent; l = this.peek()) {
      const colon = keyColon(l.content);
      if (colon < 0 || isSeqItem(l.content)) throw new YamlError(l.line, 'did not find expected key');
      this.take();
      const key = this.parseKey(l.content.slice(0, colon).trim(), l);
      const id = `${key.plain ? 'p' : 'q'}:${key.text}`;
      if (seen.has(id)) throw new YamlError(l.line, `mapping key "${key.text}" already defined at line ${seen.get(id)}`);
      seen.set(id, l.line);
      const rest = l.content.slice(colon + 1).trim();
      const value = rest === '' ? this.parseNested(indent, true) : this.parseValue(rest, l, indent);
      node.entries.push([key, value]);
    }
    this.checkDedent(indent);
    return node;
  }

  checkDedent(indent) {
    const l = this.peek();
    if (l !== null && l.indent > indent) throw new YamlError(l.line, 'did not find expected key');
  }

  parseKey(text, l) {
    if (text === '') throw new YamlError(l.line, 'did not find expected key');
    if (text[0] === '"' || text[0] === "'") {
      const [content, rest] = readQuoted(text, l.line);
      if (rest.trim() !== '') throw new YamlError(l.line, "did not find expected ':'");
      return scalar(content, false, l.line);
    }
    if (text[0] === '[' || text[0] === '{') throw new YamlError(l.line, 'did not find expected key');
    return scalar(text, true, l.line);
  }

  // The value of a key or item whose own line is done: the block below (indented deeper), a sequence at the same
  // indent under a key, or null.
  parseNested(indent, underKey) {
    const next = this.peek();
    if (next !== null && next.indent > indent) return this.parseBlock();
    if (underKey && next !== null && next.indent === indent && isSeqItem(next.content)) return this.parseSeq(indent);
    return scalar('', true, this.lines[this.i - 1]?.line ?? 1);
  }

  // A sequence item's text after `- `: a nested collection starting on the same line, or a value.
  parseInline(rest, col, l, indent) {
    if (isSeqItem(rest) || keyColon(rest) >= 0) {
      this.i -= 1;
      this.lines[this.i] = { ...l, indent: col, content: rest, raw: ' '.repeat(col) + rest };
      return this.parseBlock();
    }
    return this.parseValue(rest, l, indent);
  }

  // A value written on the line of its key or item: a block scalar, a flow collection, a quoted or plain scalar
  // (with its continuation lines, indented past `indent`).
  parseValue(text, l, indent) {
    if (text[0] === '|' || text[0] === '>') return this.parseBlockScalar(text, l, indent);
    if (text[0] === '[' || text[0] === '{') {
      const [node, end] = readFlowCollection(text, 0, l.line);
      if (text.slice(end).trim() !== '') throw new YamlError(l.line, "did not find expected '<document start>'");
      return node;
    }
    if (text[0] === '"' || text[0] === "'") {
      const [content, rest] = readQuoted(text, l.line);
      if (rest.trim() !== '') throw new YamlError(l.line, "did not find expected '<document start>'");
      return scalar(content, false, l.line);
    }
    if (/^[&*!%@`]/.test(text)) throw new YamlError(l.line, 'found character that cannot start any token');
    if (keyColon(text) >= 0) throw new YamlError(l.line, 'mapping values are not allowed in this context');
    let out = text;
    for (let next = this.peek(); next !== null && next.indent > indent; next = this.peek()) {
      if (keyColon(next.content) >= 0 && indent >= 0) throw new YamlError(next.line, 'mapping values are not allowed in this context');
      this.take();
      out += ` ${next.content}`;
    }
    return scalar(out, true, l.line);
  }

  parseBlockScalar(header, l, indent) {
    const m = /^([|>])([0-9]?)([+-]?)([0-9]?)\s*$/.exec(header);
    if (m === null) throw new YamlError(l.line, 'did not find expected comment or line break');
    const chomp = m[3];
    const body = [];
    let width = Number(m[2] || m[4]) || 0;
    while (this.i < this.lines.length) {
      const next = this.lines[this.i];
      const content = next.raw.trim() === '' ? '' : next.raw;
      if (content !== '' && next.indent <= indent) break;
      if (content !== '' && width === 0) width = next.indent;
      if (content !== '' && next.indent < width) throw new YamlError(next.line, 'did not find expected key');
      body.push(content === '' ? '' : next.raw.slice(width));
      this.i += 1;
    }
    let trailing = 0;
    while (body.length > 0 && body[body.length - 1] === '') {
      body.pop();
      trailing += 1;
    }
    let text = m[1] === '|' ? body.join('\n') : fold(body);
    if (body.length > 0) text += chomp === '-' ? '' : chomp === '+' ? '\n'.repeat(trailing + 1) : '\n';
    return scalar(text, false, l.line);
  }
}

// Folded block scalar text: single line breaks between lines become spaces, except around more-indented lines.
function fold(lines) {
  let out = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i === 0) out = line;
    else if (line === '') out += '\n';
    else if (lines[i - 1] === '' || /^\s/.test(line) || /^\s/.test(lines[i - 1])) out += (lines[i - 1] === '' ? '' : '\n') + line;
    else out += ` ${line}`;
  }
  return out;
}

/** The node tree of the YAML `text`, or null for an empty document; throws YamlError. */
export function parseYaml(text) {
  const p = new Parser(splitLines(text).filter((l) => !(l.indent === 0 && (l.content === '---' || l.content === '...'))));
  if (p.peek() === null) return null;
  const node = p.parseBlock();
  const extra = p.peek();
  if (extra !== null) throw new YamlError(extra.line, "did not find expected '<document start>'");
  return node;
}
