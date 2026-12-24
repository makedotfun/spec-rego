// L095-annotations: the flow style of a METADATA block's YAML ([...] and {...}) and its quoted scalars, as
// yaml.v3 reads them: nested flow collections, plain scalars, anchors and aliases, single-pair mappings in a
// sequence, merge keys. A mapping is a Map, a sequence an Array (yaml.js).

import { YamlError, YamlNumber, resolvePlain } from './scalar.js';

const fail = (why) => { throw new YamlError(why); };
const isMap = (v) => v instanceof Map;

export function keyId(key) {
  if (key instanceof YamlNumber) return `n:${key.text}`;
  return `${typeof key}:${String(key)}`;
}

// A parsed mapping with merge keys folded in (earlier sources win, explicit keys win over merged).
export function finishMap(map) {
  const out = new Map();
  const merges = [];
  for (const [key, value] of map.values()) {
    if (key === '<<') merges.push(value);
    else out.set(key, value);
  }
  for (const source of merges.flatMap((v) => (Array.isArray(v) ? v : [v]))) {
    if (!isMap(source)) fail('merge of non-mapping');
    for (const [key, value] of source) if (!out.has(key)) out.set(key, value);
  }
  return out;
}

// The index just past the quoted scalar at `start`, or null when it does not close on this text.
export function quotedEnd(text, start) {
  const quote = text[start];
  for (let i = start + 1; i < text.length; i += 1) {
    if (quote === '"' && text[i] === '\\') i += 1;
    else if (text[i] === quote) {
      if (quote === "'" && text[i + 1] === "'") i += 1;
      else return i + 1;
    }
  }
  return null;
}

export function unquote(text) {
  if (text[0] === "'") return text.slice(1, -1).replace(/''/g, "'");
  return text.slice(1, -1).replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)/g, (whole, esc) => {
    const simple = { 0: '\0', a: '\x07', b: '\b', t: '\t', '\t': '\t', n: '\n', v: '\v', f: '\f', r: '\r', e: '\x1b', ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\x85', _: '\xa0' };
    if (esc[0] === 'x' || esc[0] === 'u' || esc[0] === 'U') return String.fromCodePoint(parseInt(esc.slice(1), 16));
    if (!(esc in simple)) fail('bad escape');
    return simple[esc];
  });
}

export function flowClosed(text) {
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      const end = quotedEnd(text, i);
      if (end === null) return false;
      i = end - 1;
    } else if (ch === '[' || ch === '{') depth += 1;
    else if (ch === ']' || ch === '}') depth -= 1;
  }
  return depth <= 0;
}

function skipFlowSpace(state) {
  while (state.i < state.text.length && ' \t'.includes(state.text[state.i])) state.i += 1;
}

function flowValue(state, parser) {
  skipFlowSpace(state);
  const ch = state.text[state.i];
  if (ch === '[') return flowSequence(state, parser);
  if (ch === '{') return flowMapping(state, parser);
  if (ch === '"' || ch === "'") {
    const end = quotedEnd(state.text, state.i);
    if (end === null) fail('unterminated quote');
    const value = unquote(state.text.slice(state.i, end));
    state.i = end;
    return value;
  }
  if (ch === '*') {
    const m = /^\*(\S+?)(?=[,\]}]|\s|$)/.exec(state.text.slice(state.i));
    if (m === null || !parser.anchors.has(m[1])) fail('unknown alias');
    state.i += m[0].length;
    return parser.anchors.get(m[1]);
  }
  if (ch === '&' || ch === '!') {
    const m = /^(&\S+|!\S+)\s+/.exec(state.text.slice(state.i));
    if (m !== null) {
      state.i += m[0].length;
      const value = flowValue(state, parser);
      if (m[1].startsWith('&')) parser.anchors.set(m[1].slice(1), value);
      return value;
    }
  }
  const start = state.i;
  while (state.i < state.text.length && !',]}'.includes(state.text[state.i])) {
    if (state.text[state.i] === ':' && ',]} '.includes(state.text[state.i + 1] ?? ' ')) break;
    state.i += 1;
  }
  const text = state.text.slice(start, state.i).trim();
  if (text === '') return null;
  return resolvePlain(text);
}

function flowSequence(state, parser) {
  state.i += 1;
  const items = [];
  skipFlowSpace(state);
  if (state.text[state.i] === ']') { state.i += 1; return items; }
  for (;;) {
    items.push(flowEntry(state, parser));
    skipFlowSpace(state);
    if (state.text[state.i] === ']') { state.i += 1; return items; }
    if (state.text[state.i] !== ',') fail('expected , or ]');
    state.i += 1;
    skipFlowSpace(state);
    if (state.text[state.i] === ']') { state.i += 1; return items; }
  }
}

// A flow sequence entry: a value, or a single-pair mapping `key: value`.
function flowEntry(state, parser) {
  const value = flowValue(state, parser);
  skipFlowSpace(state);
  if (state.text[state.i] !== ':') return value;
  state.i += 1;
  const map = new Map([[value, flowValue(state, parser)]]);
  return finishMap(new Map([[keyId(value), [value, map.get(value)]]]));
}

function flowMapping(state, parser) {
  state.i += 1;
  const map = new Map();
  skipFlowSpace(state);
  if (state.text[state.i] === '}') { state.i += 1; return new Map(); }
  for (;;) {
    skipFlowSpace(state);
    const key = state.text.startsWith('<<', state.i) && ':, }'.includes(state.text[state.i + 2] ?? ' ')
      ? (state.i += 2, '<<') : flowValue(state, parser);
    skipFlowSpace(state);
    let value = null;
    if (state.text[state.i] === ':') {
      state.i += 1;
      value = flowValue(state, parser);
    }
    if (map.has(keyId(key))) fail('duplicate key');
    map.set(keyId(key), [key, value]);
    skipFlowSpace(state);
    if (state.text[state.i] === '}') { state.i += 1; return finishMap(map); }
    if (state.text[state.i] !== ',') fail('expected , or }');
    state.i += 1;
    skipFlowSpace(state);
    if (state.text[state.i] === '}') { state.i += 1; return finishMap(map); }
  }
}

/** The flow value `text` (a [...] or {...}), with `anchors` read and written as yaml.v3's aliases do. */
export function parseFlow(text, anchors) {
  const state = { text, i: 0 };
  const parser = { anchors };
  const value = flowValue(state, parser);
  skipFlowSpace(state);
  const tail = text.slice(state.i);
  if (tail.trim() !== '' && !/^\s*#/.test(tail)) fail('trailing content');
  return value;
}


export function foldLines(lines) {
  let out = '';
  lines.forEach((line, i) => {
    if (i === 0) out = line;
    else if (line === '' || lines[i - 1] === '') out += `\n${line}`;
    else out += ` ${line}`;
  });
  return out;
}
