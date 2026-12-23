// L095-annotations: the inline half of the YAML reader for METADATA blocks: plain, quoted and flow
// scalars and collections, anchors, aliases and tags, resolved as go.yaml.in/yaml/v3 resolves them
// (OPA v1.23.0's parser). A YAML value is a node: {t: 'scalar', tag, value, text, weak} with tag one
// of str, int, float, bool, null, binary, merge or a custom tag, {t: 'seq', items}, or
// {t: 'map', entries} of [key, value] node pairs. `weak` marks a YAML 1.1 boolean spelling (yes, on,
// n, ...): yaml.v3 reads it as a boolean only into a typed bool field, as a string everywhere else.

export class YamlError extends Error {}

export const fail = (message) => {
  throw new YamlError(message);
};

export const scalar = (tag, value, text = '', weak = false) => ({ t: 'scalar', tag, value, text, weak });
export const nullNode = () => scalar('null', null, '');
export const isScalar = (node) => node?.t === 'scalar';
export const isMap = (node) => node?.t === 'map';
export const isSeq = (node) => node?.t === 'seq';

const BOOLS = new Map([
  ...['y', 'Y', 'yes', 'Yes', 'YES', 'on', 'On', 'ON'].map((s) => [s, true]),
  ...['n', 'N', 'no', 'No', 'NO', 'off', 'Off', 'OFF'].map((s) => [s, false]),
]);
const TRUE_WORDS = new Set(['true', 'True', 'TRUE']);
const FALSE_WORDS = new Set(['false', 'False', 'FALSE']);
const NULL_WORDS = new Set(['', '~', 'null', 'Null', 'NULL']);
const FLOAT_WORDS = new Map([
  ...['.nan', '.NaN', '.NAN'].map((s) => [s, NaN]),
  ...['.inf', '.Inf', '.INF', '+.inf', '+.Inf', '+.INF'].map((s) => [s, Infinity]),
  ...['-.inf', '-.Inf', '-.INF'].map((s) => [s, -Infinity]),
]);

// The integer of yaml.v3's resolve: underscores dropped, Go's ParseInt with base 0 (0x, 0o, 0b and a
// leading 0 for octal), then ParseUint, as a BigInt; null when neither reads it.
function yamlInt(text) {
  const plain = text.replaceAll('_', '');
  const m = /^([+-]?)(0[xX][0-9a-fA-F]+|0[oO][0-7]+|0[bB][01]+|0[0-7]*|[1-9][0-9]*)$/.exec(plain);
  if (m === null) return null;
  const [, sign, digits] = m;
  let value;
  if (/^0[xX]/.test(digits)) value = BigInt(`0x${digits.slice(2)}`);
  else if (/^0[oO]/.test(digits)) value = BigInt(`0o${digits.slice(2)}`);
  else if (/^0[bB]/.test(digits)) value = BigInt(`0b${digits.slice(2)}`);
  else if (digits.length > 1 && digits[0] === '0') value = BigInt(`0o${digits}`);
  else value = BigInt(digits);
  if (sign === '-') value = -value;
  if (value < -(2n ** 63n) || value > 2n ** 64n - 1n) return null;
  return value;
}

// The float of yaml.v3's resolve: Go's ParseFloat over the underscore-free text, which also reads a
// leading-zero integer with an 8 or 9 (`08` is the float 8), hex floats and signed inf; null otherwise.
function yamlFloat(text) {
  const plain = text.replaceAll('_', '');
  if (/^[+-]?(inf|Inf|INF)$/.test(plain)) return plain[0] === '-' ? -Infinity : Infinity;
  if (/^0[xX][0-9a-fA-F]*(\.[0-9a-fA-F]*)?[pP][+-]?[0-9]+$/.test(plain)) return Number(plain);
  if (!/^[+-]?([0-9][0-9]*)?(\.[0-9]*)?([eE][+-]?[0-9]+)?$/.test(plain) || !/[0-9]/.test(plain)) return null;
  if (!/[.eE]/.test(plain) && !/^0[0-9]/.test(plain.replace(/^[+-]/, ''))) return null;
  const value = Number(plain);
  return Number.isNaN(value) ? null : value;
}

/** The node of a plain scalar's text, resolved as yaml.v3 resolves it into an untyped value. */
export function resolvePlain(text) {
  if (NULL_WORDS.has(text)) return nullNode();
  if (TRUE_WORDS.has(text)) return scalar('bool', true, text);
  if (FALSE_WORDS.has(text)) return scalar('bool', false, text);
  if (BOOLS.has(text)) return scalar('bool', BOOLS.get(text), text, true);
  if (FLOAT_WORDS.has(text)) return scalar('float', FLOAT_WORDS.get(text), text);
  if (text === '<<') return scalar('merge', '<<', text);
  if (/^[0-9+\-.]/.test(text)) {
    const int = yamlInt(text);
    if (int !== null) return scalar('int', int, text);
    const float = yamlFloat(text);
    if (float !== null) return scalar('float', float, text);
  }
  return scalar('str', text, text);
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

// The string a !!binary scalar decodes to: base64 bytes read as UTF-8, lossily, as a Go string cast
// of the bytes would print in JSON. Invalid base64 is a YAML error, as the decoder reports it.
export function decodeBinary(text) {
  const compact = text.replace(/\s/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact) || compact.length % 4 === 1) fail('illegal base64 data');
  const bytes = [];
  let acc = 0;
  let bits = 0;
  for (const ch of compact.replace(/=+$/, '')) {
    acc = (acc << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
    }
  }
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i];
    const width = b < 0x80 ? 1 : b < 0xe0 ? 2 : b < 0xf0 ? 3 : 4;
    let cp = width === 1 ? b : b & (0x7f >> width);
    let ok = i + width <= bytes.length;
    for (let k = 1; ok && k < width; k++) {
      ok = (bytes[i + k] & 0xc0) === 0x80;
      cp = (cp << 6) | (bytes[i + k] & 0x3f);
    }
    out += ok && cp <= 0x10ffff ? String.fromCodePoint(cp) : '\ufffd';
    i += ok ? width : 1;
  }
  return out;
}

// The node of a scalar read in `style` ('plain', 'single', 'double', 'literal', 'folded') under an
// explicit tag ('' for none): !!str and quoted styles stay strings, a resolvable tag must agree with
// the plain resolution, an unknown tag keeps the text as a string.
export function taggedScalar(text, style, tag) {
  if (tag === '' || tag === '!') return style === 'plain' ? resolvePlain(text) : scalar('str', text, text);
  const name = tag.startsWith('!!') ? tag.slice(2) : tag;
  if (name === 'str') return scalar('str', text, text);
  if (name === 'binary') return scalar('binary', decodeBinary(text), text);
  if (name === 'null') {
    if (style === 'plain' && NULL_WORDS.has(text)) return nullNode();
    fail(`cannot decode !!str \`${text}\` as a !!null`);
  }
  if (['int', 'float', 'bool'].includes(name)) {
    const node = resolvePlain(text);
    if (node.tag !== name) fail(`cannot decode !!${node.tag} \`${text}\` as a !!${name}`);
    return node;
  }
  if (name === 'merge' && text === '<<') return scalar('merge', '<<', text);
  return scalar(name, text, text);
}

// Applies an anchor/tag prefix to a parsed node: the anchor is remembered for aliases, a tag on a
// collection must be !!seq, !!map, !!set or an unknown tag, as the decoder accepts.
export function applyPrefix(state, prefix, node) {
  if (prefix.tag !== '' && node.t !== 'scalar') {
    const name = prefix.tag.startsWith('!!') ? prefix.tag.slice(2) : prefix.tag;
    if (['str', 'int', 'float', 'bool', 'null', 'binary'].includes(name)) fail(`cannot decode !!${node.t} as a !!${name}`);
  }
  if (prefix.anchor !== '') state.anchors.set(prefix.anchor, node);
  return node;
}

// Reads leading &anchor and !tag tokens from `text`; answers [prefix, rest]. A token alone at the end
// of the line leaves rest empty, for a block value below.
export function readPrefix(text) {
  const prefix = { anchor: '', tag: '' };
  let rest = text;
  for (;;) {
    const m = /^(&[^\s[\]{}#,]+|!(?:![A-Za-z0-9-]+|[A-Za-z0-9!/-]*)?)(?:[ \t]+|$)/.exec(rest);
    if (m === null) return [prefix, rest];
    if (m[1][0] === '&') {
      if (prefix.anchor !== '') fail('duplicate anchor');
      prefix.anchor = m[1].slice(1);
    } else {
      if (prefix.tag !== '') fail('duplicate tag');
      prefix.tag = m[1];
    }
    rest = rest.slice(m[0].length);
    if (rest === '') return [prefix, rest];
  }
}

export const hasPrefix = (prefix) => prefix.anchor !== '' || prefix.tag !== '';

// Whether `rest` is only spaces and a comment: what may follow a value on its line.
export const isBlankRest = (rest) => /^[ \t]*(#.*)?$/.test(rest);

const DQ_ESCAPES = new Map(Object.entries({
  0: '\0', a: '\x07', b: '\b', t: '\t', '\t': '\t', n: '\n', v: '\x0b', f: '\f', r: '\r',
  e: '\x1b', ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\x85', _: '\xa0',
}));

// Folds the line breaks inside a quoted or plain multiline scalar: one break is a space, each blank
// line past it a newline, and the indentation of continuation lines is dropped.
export function foldLines(parts) {
  let out = parts[0].replace(/[ \t]+$/, '');
  let blanks = 0;
  for (const part of parts.slice(1)) {
    const trimmed = part.replace(/^[ \t]+/, '').replace(/[ \t]+$/, '');
    if (trimmed === '') blanks += 1;
    else {
      out += blanks === 0 ? ` ${trimmed}` : `${'\n'.repeat(blanks)}${trimmed}`;
      blanks = 0;
    }
  }
  return out;
}

// Reads a quoted scalar at the start of `text`, pulling further lines from the state as it spans
// them; answers [value, rest]. The state cursor moves past every line the scalar touches.
export function readQuoted(state, text) {
  const quote = text[0];
  const parts = [];
  let line = text.slice(1);
  for (;;) {
    let i = 0;
    let buf = '';
    while (i < line.length) {
      const ch = line[i];
      if (quote === "'" && ch === "'") {
        if (line[i + 1] === "'") {
          buf += "'";
          i += 2;
          continue;
        }
        parts.push(buf);
        return [foldLines(parts), line.slice(i + 1)];
      }
      if (quote === '"' && ch === '"') {
        parts.push(buf);
        return [foldLines(parts), line.slice(i + 1)];
      }
      if (quote === '"' && ch === '\\') {
        const esc = readEscape(line, i);
        if (esc === null) break; // a backslash at the line's end: the break itself is escaped
        buf += esc[0];
        i = esc[1];
        continue;
      }
      buf += ch;
      i += 1;
    }
    parts.push(buf);
    if (state.i >= state.lines.length) fail('found unexpected end of stream');
    line = state.lines[state.i].raw;
    state.i += 1;
  }
}

// One double-quoted escape at `line[i]` (a backslash): [decoded, next index], or null for a backslash
// that ends the line, whose line break the caller folds away.
function readEscape(line, i) {
  const ch = line[i + 1];
  if (ch === undefined) return null;
  if (DQ_ESCAPES.has(ch)) return [DQ_ESCAPES.get(ch), i + 2];
  const widths = { x: 2, u: 4, U: 8 };
  if (Object.hasOwn(widths, ch)) {
    const hex = line.slice(i + 2, i + 2 + widths[ch]);
    if (!new RegExp(`^[0-9a-fA-F]{${widths[ch]}}$`).test(hex)) fail('did not find URI escaped octet');
    return [String.fromCodePoint(parseInt(hex, 16)), i + 2 + widths[ch]];
  }
  if (ch === 'L') return ['\u2028', i + 2];
  if (ch === 'P') return ['\u2029', i + 2];
  fail(`found unknown escape character ${JSON.stringify(ch)}`);
}

// Reads a plain scalar at the start of `text` in block context, with its more-indented continuation
// lines folded in; answers [text, rest]. `minIndent` is the indentation a continuation must exceed.
export function readPlain(state, text, minIndent) {
  if (/^[!&*[\]{},#|>@`%]/.test(text) || /^[-?:](\s|$)/.test(text) || text.startsWith('--- ') || text === '---') {
    fail(`found character that cannot start any token: ${text[0]}`);
  }
  const cut = plainCut(text, false);
  const parts = [text.slice(0, cut).replace(/[ \t]+$/, '')];
  let rest = text.slice(cut);
  if (parts[0] === '') fail('could not find expected node content');
  while (isBlankRest(rest)) {
    let look = state.i;
    while (look < state.lines.length && state.lines[look].raw.trim() === '') look += 1;
    const next = state.lines[look];
    if (next === undefined || next.blank || next.indent <= minIndent) break;
    if (plainCut(next.content, false) < next.content.length && /:\s/.test(next.content)) {
      fail('mapping values are not allowed in this context');
    }
    for (let k = state.i; k < look; k++) parts.push('');
    parts.push(next.content);
    state.i = look + 1;
    rest = '';
  }
  return [foldLines(parts), rest];
}

// Where a plain scalar in `text` ends: at a ` #` comment, at `: ` or a trailing `:` (a mapping key's
// end, reported by the caller in block context), and in flow context at , [ ] { } too.
export function plainCut(text, flow) {
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '#' && i > 0 && /[ \t]/.test(text[i - 1])) return i - 1;
    const colonEnd = i + 1 === text.length || /[ \t]/.test(text[i + 1]) ||
      (flow && ',[]{}'.includes(text[i + 1]));
    if (ch === ':' && colonEnd) return i;
    if (flow && ',[]{}'.includes(ch)) return i;
  }
  return text.length;
}

