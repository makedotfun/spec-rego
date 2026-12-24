// L095-annotations: the YAML subset a METADATA block is written in, as gopkg.in/yaml.v3 reads it for OPA: block
// mappings and sequences by indentation, flow collections, plain, quoted and block scalars, anchors and aliases.
// A mapping is a Map (keys may be any scalar), a sequence an array, a number a RegoNumber of its decimal text,
// null, booleans and strings themselves. Errors carry yaml.v3's message where this subset can name it.

import { num } from '../../core/number.js';

const BOOLS = { true: true, True: true, TRUE: true, false: false, False: false, FALSE: false };
const NULLS = new Set(['~', 'null', 'Null', 'NULL', '']);
const INT = /^[+-]?[0-9][0-9_]*$/;
const HEX = /^0x[0-9a-fA-F_]+$/;
const OCT = /^0o[0-7_]+$/;
const FLOAT = /^[+-]?(\.[0-9]+|[0-9][0-9_]*(\.[0-9_]*)?)([eE][+-]?[0-9]+)?$/;

export class YamlError extends Error {}

/** yaml.v3's tag of a parsed value, for its unmarshal errors. */
export function yamlTag(v) {
  if (v === null) return '!!null';
  if (typeof v === 'boolean') return '!!bool';
  if (typeof v === 'string') return '!!str';
  if (Array.isArray(v)) return '!!seq';
  if (v instanceof Map) return '!!map';
  return v.text.includes('.') || /[eE]/.test(v.text) ? '!!float' : '!!int';
}

/** How yaml.v3 quotes a scalar in an unmarshal error: backquoted, cut at ten characters. */
export function yamlQuote(v) {
  const text = v === null ? 'null' : String(v.text ?? v);
  return `\`${text.length > 10 ? `${text.slice(0, 7)}...` : text}\``;
}

function scalarValue(text) {
  if (NULLS.has(text)) return null;
  if (text in BOOLS) return BOOLS[text];
  if (HEX.test(text)) return num(BigInt(text.replaceAll('_', '')));
  if (OCT.test(text)) return num(BigInt(`0o${text.slice(2).replaceAll('_', '')}`));
  if (INT.test(text)) return num(text.replaceAll('_', '').replace(/^\+/, '').replace(/^(-?)0+(?=[0-9])/, '$1'));
  if (FLOAT.test(text) && /[.eE]/.test(text)) {
    let t = text.replaceAll('_', '').replace(/^\+/, '');
    if (t.startsWith('.')) t = `0${t}`;
    if (t.startsWith('-.')) t = `-0${t.slice(1)}`;
    return num(t.replace(/\.(?=[eE]|$)/, '.0'));
  }
  return text;
}

const stripComment = (s) => {
  const i = s.search(/\s#/);
  return (i === -1 ? s : s.slice(0, i)).trimEnd();
};

// A quoted scalar at the start of s: [value, rest]. Double quotes take JSON-like escapes, single quotes double ''.
function quoted(s, line) {
  const quote = s[0];
  let out = '';
  for (let i = 1; i < s.length; i++) {
    const ch = s[i];
    if (quote === "'" && ch === "'" && s[i + 1] === "'") { out += "'"; i++; continue; }
    if (ch === quote) return [out, s.slice(i + 1)];
    if (quote === '"' && ch === '\\') {
      const esc = { n: '\n', t: '\t', r: '\r', 0: '\0', '\\': '\\', '"': '"', '/': '/', b: '\b', f: '\f' };
      if (s[i + 1] === 'u') { out += String.fromCharCode(parseInt(s.slice(i + 2, i + 6), 16)); i += 5; continue; }
      if (!(s[i + 1] in esc)) throw new YamlError(`yaml: line ${line}: found unknown escape character`);
      out += esc[s[i + 1]]; i++; continue;
    }
    out += ch;
  }
  throw new YamlError(`yaml: line ${line}: found unexpected end of stream`);
}

// Flow value at the start of s (after spaces): [value, rest]. Anchors are the caller's.
function flow(s, line, anchors) {
  s = s.replace(/^ +/, '');
  if (s.startsWith('[') || s.startsWith('{')) {
    const close = s[0] === '[' ? ']' : '}';
    const items = s[0] === '[' ? [] : new Map();
    let rest = s.slice(1).replace(/^ +/, '');
    if (rest.startsWith(close)) return [items, rest.slice(1)];
    for (;;) {
      const [v, r] = flow(rest, line, anchors);
      rest = r.replace(/^ +/, '');
      if (close === '}' && rest.startsWith(':')) {
        const [val, r2] = flow(rest.slice(1), line, anchors);
        items.set(v, val); rest = r2.replace(/^ +/, '');
      } else if (close === ']') items.push(v);
      else items.set(v, null);
      if (rest.startsWith(',')) { rest = rest.slice(1).replace(/^ +/, ''); continue; }
      if (rest.startsWith(close)) return [items, rest.slice(1)];
      throw new YamlError(`yaml: line ${line}: did not find expected ',' or '${close}'`);
    }
  }
  if (s[0] === '"' || s[0] === "'") return quoted(s, line);
  if (s[0] === '*') {
    const name = /^[\w-]+/.exec(s.slice(1))?.[0] ?? '';
    if (!anchors.has(name)) throw new YamlError(`yaml: unknown anchor '${name}' referenced`);
    return [anchors.get(name), s.slice(1 + name.length)];
  }
  const m = /^[^,\]}:#]+?(?=\s*(?:,|\]|\}|:($|[\s,\]}])|$))/.exec(s) ?? /^[^,\]}]+/.exec(s);
  const text = stripComment(m[0]).trim();
  return [scalarValue(text), s.slice(m[0].length)];
}

class Lines {
  constructor(text) {
    this.rows = text.split('\n').map((raw, i) => ({ raw, line: i + 1, indent: /^ */.exec(raw)[0].length }));
    this.i = 0;
    this.anchors = new Map();
    this.keyLines = new Map();
  }

  peek() {
    let j = this.i;
    while (j < this.rows.length && (this.rows[j].raw.trim() === '' || this.rows[j].raw.trimStart().startsWith('#'))) j++;
    return j < this.rows.length ? { ...this.rows[j], at: j } : null;
  }

  take() {
    const row = this.peek();
    if (row !== null) this.i = row.at + 1;
    return row;
  }

  fail(row, what) {
    throw new YamlError(`yaml: line ${row.line}: ${what}`);
  }

  // An inline value after `key:` or `- `: flow, quoted, anchored, or a plain scalar (folded continuations join).
  inline(s, row, indent) {
    s = stripComment(s).trim();
    const anchor = /^&([\w-]+)\s*(.*)$/.exec(s);
    if (anchor !== null) {
      const v = anchor[2] === '' ? this.block(indent + 1) : this.inline(anchor[2], row, indent);
      this.anchors.set(anchor[1], v);
      return v;
    }
    if (s.startsWith('[') || s.startsWith('{') || s[0] === '"' || s[0] === "'" || s[0] === '*') {
      const [v, rest] = flow(s, row.line, this.anchors);
      if (stripComment(rest).trim() !== '') this.fail(row, 'did not find expected node content');
      return v;
    }
    let text = s;
    for (;;) {
      const next = this.peek();
      if (next === null || next.indent <= indent || next.raw.trimStart().startsWith('- ')) break;
      if (/^[^:]+:(\s|$)/.test(next.raw.trim())) break;
      text += ` ${stripComment(next.raw).trim()}`;
      this.take();
    }
    return scalarValue(text);
  }

  blockScalar(header, row, indent) {
    const folded = header.startsWith('>');
    const strip = header.includes('-');
    const keep = header.includes('+');
    const parts = [];
    let base = null;
    while (this.i < this.rows.length) {
      const r = this.rows[this.i];
      if (r.raw.trim() !== '' && r.indent <= indent) break;
      if (r.raw.trim() !== '' && base === null) base = r.indent;
      parts.push(r.raw.trim() === '' ? '' : r.raw.slice(base ?? indent + 1));
      this.i++;
    }
    while (parts.length > 0 && parts.at(-1) === '') parts.pop();
    let text = folded ? parts.join('\n').replace(/([^\n])\n(?=[^\n])/g, '$1 ') : parts.join('\n');
    if (parts.length > 0 && !strip) text += '\n';
    if (keep && parts.length > 0) text += '\n';
    return text;
  }

  // The value of a `key:` or `-` with nothing after it: a nested block, a same-indent sequence, or null.
  nested(row, indent) {
    const next = this.peek();
    if (next === null || next.indent < indent) return null;
    if (next.indent === indent && !next.raw.trimStart().startsWith('-')) return null;
    return this.block(next.indent);
  }

  sequence(indent) {
    const items = [];
    for (;;) {
      const row = this.peek();
      if (row === null || row.indent !== indent || !row.raw.trimStart().startsWith('-')) break;
      const after = row.raw.slice(indent + 1);
      if (after !== '' && !after.startsWith(' ')) break;
      this.take();
      const rest = after.trim();
      if (rest === '') items.push(this.nested(row, indent + 1));
      else if (/^("(?:[^"\\]|\\.)*"|'[^']*'|[^:\s][^:]*?):(\s|$)/.test(rest)) {
        // A mapping whose first key shares the dash line: rewrite the row at its key's indent and read a block.
        this.rows.splice(this.i, 0, { raw: ' '.repeat(indent + 2) + rest, line: row.line, indent: indent + 2 });
        items.push(this.block(indent + 2));
      } else if (rest.startsWith('|') || rest.startsWith('>')) items.push(this.blockScalar(rest, row, indent));
      else items.push(this.inline(rest, row, indent));
    }
    return items;
  }

  mapping(indent, top) {
    const map = new Map();
    for (;;) {
      const row = this.peek();
      if (row === null || row.indent !== indent) break;
      const text = row.raw.slice(indent);
      if (text.startsWith('- ') || text === '-') break;
      const m = /^("(?:[^"\\]|\\.)*"|'[^']*'|[^:]+?):(?:\s+(.*)|\s*)$/.exec(text);
      if (m === null) this.fail(row, 'could not find expected \':\'');
      this.take();
      const key = m[1].startsWith('"') || m[1].startsWith("'") ? quoted(m[1], row.line)[0] : scalarValue(m[1].trim());
      if (top) this.keyLines.set(key, row.line);
      const rest = (m[2] ?? '').trim();
      let value;
      if (rest === '') value = this.nested(row, indent);
      else if (rest.startsWith('|') || rest.startsWith('>')) value = this.blockScalar(rest, row, indent);
      else value = this.inline(rest, row, indent);
      if (key === '<<' && value instanceof Map) {
        for (const [k, v] of value) if (!map.has(k)) map.set(k, v);
      } else map.set(key, value);
    }
    return map;
  }

  block(indent, top = false) {
    const row = this.peek();
    if (row === null) return null;
    if (row.indent < indent) return null;
    const text = row.raw.slice(row.indent);
    if (text.startsWith('- ') || text === '-') return this.sequence(row.indent);
    if (/^("(?:[^"\\]|\\.)*"|'[^']*'|[^:\s][^:]*?):(\s|$)/.test(text)) return this.mapping(row.indent, top);
    this.take();
    return this.inline(text, row, row.indent - 1);
  }
}

/** parseYaml(text): {value, keyLines}, the YAML document of a METADATA block and each top key's line in it. */
export function parseYaml(text) {
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) throw new YamlError('yaml: control characters are not allowed');
  const lines = new Lines(text);
  const value = lines.block(0, true);
  const rest = lines.peek();
  if (rest !== null) lines.fail(rest, 'did not find expected key');
  return { value, keyLines: lines.keyLines };
}
