// L095-annotations: the in-line pieces of a METADATA block's YAML: quoted scalars ('...' with '' for a quote, "..."
// with the escapes) and flow collections ([a, b], {k: v}), read from a string.

import { YamlError } from './yaml-error.js';

const scalar = (text, plain, line) => ({ kind: 'scalar', text, plain, line });

const ESCAPES = {
  0: '\0', a: '\x07', b: '\b', t: '\t', n: '\n', v: '\v', f: '\f', r: '\r', e: '\x1b', ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\u0085', _: '\u00a0', L: '\u2028', P: '\u2029',
};

function readEscape(text, i, line) {
  const e = text[i + 1];
  const width = e === 'x' ? 2 : e === 'u' ? 4 : e === 'U' ? 8 : 0;
  if (width > 0) {
    const hex = text.slice(i + 2, i + 2 + width);
    if (hex.length !== width || !/^[0-9a-fA-F]+$/.test(hex)) throw new YamlError(line, 'did not find expected hexdecimal number');
    return [String.fromCodePoint(parseInt(hex, 16)), i + 1 + width];
  }
  if (ESCAPES[e] === undefined) throw new YamlError(line, 'found unknown escape character');
  return [ESCAPES[e], i + 1];
}

/** The quoted scalar at the start of `text`: [its content, the text after the closing quote]. */
export function readQuoted(text, line) {
  const q = text[0];
  let out = '';
  for (let i = 1; i < text.length; i++) {
    const ch = text[i];
    if (ch === q) {
      if (q === "'" && text[i + 1] === "'") {
        out += "'";
        i += 1;
      } else return [out, text.slice(i + 1)];
    } else if (q === '"' && ch === '\\') {
      const [decoded, next] = readEscape(text, i, line);
      out += decoded;
      i = next;
    } else out += ch;
  }
  throw new YamlError(line, 'found unexpected end of stream');
}

// A flow collection or scalar read from `text` at `pos`: [node, the position after it].
function readFlow(text, pos, line, inMap) {
  let i = pos;
  while (text[i] === ' ') i += 1;
  const ch = text[i];
  if (ch === '[' || ch === '{') return readFlowCollection(text, i, line);
  if (ch === '"' || ch === "'") {
    const [content, rest] = readQuoted(text.slice(i), line);
    return [scalar(content, false, line), text.length - rest.length];
  }
  let end = i;
  const keyEnd = (k) => inMap && text[k] === ':' && /^[\s,\]}]?$/.test(text[k + 1] ?? '');
  while (end < text.length && !/[,\]}]/.test(text[end]) && !keyEnd(end)) end += 1;
  const plain = text.slice(i, end).trim();
  if (plain === '' && !inMap) throw new YamlError(line, 'did not find expected node content');
  return [scalar(plain, true, line), end];
}

/** The flow collection starting at `pos` in `text` (a `[` or `{`): [its node, the position after it]. */
export function readFlowCollection(text, pos, line) {
  const open = text[pos];
  const close = open === '[' ? ']' : '}';
  const node = open === '[' ? { kind: 'seq', items: [], line } : { kind: 'map', entries: [], line };
  let i = pos + 1;
  for (;;) {
    while (text[i] === ' ') i += 1;
    if (i >= text.length) throw new YamlError(line, `did not find expected ',' or '${close}'`);
    if (text[i] === close) return [node, i + 1];
    if (open === '[') {
      const [item, next] = readFlow(text, i, line, false);
      node.items.push(item);
      i = next;
    } else {
      const [key, afterKey] = readFlow(text, i, line, true);
      i = afterKey;
      while (text[i] === ' ') i += 1;
      let value = scalar('', true, line);
      if (text[i] === ':') [value, i] = readFlow(text, i + 1, line, true);
      node.entries.push([key, value]);
    }
    while (text[i] === ' ') i += 1;
    if (text[i] === ',') i += 1;
    else if (text[i] !== close) throw new YamlError(line, `did not find expected ',' or '${close}'`);
  }
}
