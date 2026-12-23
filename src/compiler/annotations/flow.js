// L095-annotations: flow collections in a METADATA block's YAML ({...} and [...], spanning lines as
// they need), and the mapping bookkeeping block and flow mappings share: duplicate keys are a YAML
// error in yaml.v3, and a `<<` merge key folds the merged mapping's entries in under the explicit
// ones. Nodes are scan.js's.

import {
  applyPrefix, fail, hasPrefix, isMap, isScalar, isSeq, nullNode, plainCut, readPrefix, readQuoted,
  taggedScalar,
} from './scan.js';

// The identity of a mapping key for duplicate detection: its resolved tag and value, a weak boolean
// by its spelling (yes and true are different keys), a collection by its whole shape.
export function keyId(node) {
  if (isScalar(node)) {
    if (node.weak) return `weak:${node.text}`;
    return `${node.tag}:${node.tag === 'int' ? node.value.toString() : String(node.value)}`;
  }
  if (isSeq(node)) return `[${node.items.map(keyId).join(',')}]`;
  return `{${node.entries.map(([k, v]) => `${keyId(k)}=${keyId(v)}`).join(',')}}`;
}

// A mapping node from raw [key, value] entries: explicit duplicates fail, merge entries fold in.
export function buildMap(entries) {
  const out = [];
  const seen = new Set();
  const merges = [];
  for (const [key, value] of entries) {
    if (isScalar(key) && key.tag === 'merge') {
      merges.push(value);
      continue;
    }
    const id = keyId(key);
    if (seen.has(id)) fail(`mapping key ${JSON.stringify(key.text ?? '')} already defined`);
    seen.add(id);
    out.push([key, value]);
  }
  for (const merged of merges) {
    const sources = isSeq(merged) ? merged.items : [merged];
    for (const source of sources) {
      if (!isMap(source)) fail('merge key value must be a mapping or a sequence of mappings');
      for (const [key, value] of source.entries) {
        const id = keyId(key);
        if (!seen.has(id)) {
          seen.add(id);
          out.push([key, value]);
        }
      }
    }
  }
  return { t: 'map', entries: out };
}

// A reader over the flow text: the current line's remainder, pulling following lines (with their
// comments stripped outside quotes by the scanner itself) as the collection spans them.
class Flow {
  constructor(state, text) {
    this.state = state;
    this.text = text;
    this.i = 0;
  }

  more() {
    if (this.state.i >= this.state.lines.length) return false;
    this.text += `\n${this.state.lines[this.state.i].raw}`;
    this.state.i += 1;
    return true;
  }

  peek() {
    while (this.i >= this.text.length && this.more()) { /* pull the next line */ }
    return this.text[this.i] ?? '';
  }

  // Skips spaces, line breaks and comments between flow tokens.
  skip() {
    for (;;) {
      const ch = this.peek();
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') this.i += 1;
      else if (ch === '#') {
        while (this.peek() !== '' && this.peek() !== '\n') this.i += 1;
      } else return;
    }
  }

  expect(ch) {
    this.skip();
    if (this.peek() !== ch) fail(`did not find expected '${ch}'`);
    this.i += 1;
  }
}

// One flow node: a collection, a quoted or plain scalar, an alias, each with any anchor/tag prefix.
function flowNode(flow) {
  flow.skip();
  const rest = flow.text.slice(flow.i);
  const [prefix, after] = readPrefix(rest);
  if (hasPrefix(prefix)) {
    flow.i += rest.length - after.length;
    flow.skip();
  }
  const ch = flow.peek();
  let node;
  if (ch === '{') node = flowMap(flow);
  else if (ch === '[') node = flowSeq(flow);
  else if (ch === "'" || ch === '"') node = flowQuoted(flow, prefix);
  else if (ch === '*') node = flowAlias(flow);
  else if (ch === '|' || ch === '>') fail('block scalars are not allowed in flow collections');
  else node = flowPlain(flow, prefix);
  return applyPrefix(flow.state, prefix, node);
}

function flowQuoted(flow, prefix) {
  // readQuoted works on the state's lines; hand it the flow remainder as a one-line state and take
  // back whatever lines it pulled, by replaying them into the flow text.
  const sub = { lines: flow.state.lines, i: flow.state.i, anchors: flow.state.anchors };
  const [value, rest] = readQuoted(sub, flow.text.slice(flow.i));
  const pulled = flow.state.lines.slice(flow.state.i, sub.i).map((line) => line.raw);
  flow.state.i = sub.i;
  flow.text = `${flow.text.slice(0, flow.i)}${pulled.length > 0 ? `\n${pulled.join('\n')}` : rest}`;
  flow.i = flow.text.length - rest.length;
  return taggedScalar(value, 'single', prefix.tag);
}

function flowAlias(flow) {
  const m = /^\*([^\s[\]{},#]+)/.exec(flow.text.slice(flow.i));
  if (m === null) fail('did not find expected alphabetic or numeric character');
  flow.i += m[0].length;
  const node = flow.state.anchors.get(m[1]);
  if (node === undefined) fail(`unknown anchor '${m[1]}' referenced`);
  return node;
}

function flowPlain(flow, prefix) {
  const rest = flow.text.slice(flow.i);
  if (rest === '' || ',[]{}'.includes(rest[0])) return nullNode();
  if (/^[!&*[\]{},#|>@`%]/.test(rest) || /^[-?:](\s|[,[\]{}])/.test(rest)) {
    fail(`found character that cannot start any token: ${rest[0]}`);
  }
  let cut = plainCut(rest, true);
  // A plain scalar may span lines in flow context: fold following lines that hold no delimiter.
  let text = rest.slice(0, cut);
  flow.i += cut;
  while (/^[ \t]*\n/.test(flow.text.slice(flow.i)) || flow.i >= flow.text.length) {
    const saved = flow.i;
    flow.skip();
    const next = flow.text.slice(flow.i);
    if (next === '' || ',[]{}:'.includes(next[0])) {
      flow.i = saved;
      break;
    }
    cut = plainCut(next, true);
    text += ` ${next.slice(0, cut).trim()}`;
    flow.i += cut;
  }
  return taggedScalar(text.trim(), 'plain', prefix.tag);
}

function flowSeq(flow) {
  flow.i += 1; // [
  const items = [];
  flow.skip();
  if (flow.peek() === ']') {
    flow.i += 1;
    return { t: 'seq', items };
  }
  for (;;) {
    items.push(flowEntry(flow, false));
    flow.skip();
    const ch = flow.peek();
    if (ch === ',') {
      flow.i += 1;
      flow.skip();
      if (flow.peek() === ']') {
        flow.i += 1;
        return { t: 'seq', items };
      }
      continue;
    }
    if (ch === ']') {
      flow.i += 1;
      return { t: 'seq', items };
    }
    fail("did not find expected ',' or ']'");
  }
}

function flowMap(flow) {
  flow.i += 1; // {
  const entries = [];
  flow.skip();
  if (flow.peek() === '}') {
    flow.i += 1;
    return buildMap(entries);
  }
  for (;;) {
    entries.push(flowPair(flow));
    flow.skip();
    const ch = flow.peek();
    if (ch === ',') {
      flow.i += 1;
      flow.skip();
      if (flow.peek() === '}') {
        flow.i += 1;
        return buildMap(entries);
      }
      continue;
    }
    if (ch === '}') {
      flow.i += 1;
      return buildMap(entries);
    }
    fail("did not find expected ',' or '}'");
  }
}

// One flow sequence entry, which may itself be a one-pair mapping (key: value) as YAML allows.
function flowEntry(flow, inMap) {
  flow.skip();
  if (flow.peek() === '?') {
    const after = flow.text[flow.i + 1] ?? '';
    if (after === '' || /[\s,[\]{}]/.test(after)) {
      flow.i += 1;
      const key = flowNode(flow);
      flow.skip();
      let value = nullNode();
      if (flow.peek() === ':') {
        flow.i += 1;
        value = flowEntryValue(flow);
      }
      return inMap ? [key, value] : buildMap([[key, value]]);
    }
  }
  const key = flowNode(flow);
  flow.skip();
  if (flow.peek() === ':') {
    const after = flow.text[flow.i + 1] ?? '';
    if (after === '' || /[\s,[\]{}]/.test(after) || isScalar(key)) {
      flow.i += 1;
      const value = flowEntryValue(flow);
      return inMap ? [key, value] : buildMap([[key, value]]);
    }
  }
  return inMap ? [key, nullNode()] : key;
}

function flowEntryValue(flow) {
  flow.skip();
  const ch = flow.peek();
  if (ch === '' || ',]}'.includes(ch)) return nullNode();
  return flowNode(flow);
}

function flowPair(flow) {
  const pair = flowEntry(flow, true);
  return pair;
}

/**
 * Reads a flow collection at the start of `text` (the remainder of the state's current line, already
 * consumed by the caller), pulling lines as needed; answers [node, rest of the last line touched].
 */
export function readFlow(state, text) {
  const flow = new Flow(state, text);
  const node = flowNode(flow);
  return [node, flow.text.slice(flow.i).replace(/^[^\n]*/, (line) => line)];
}

