// L095-annotations: the YAML of a METADATA block, as Go's yaml.v3 reads it into OPA's rawAnnotation: block and flow
// mappings and sequences, plain, quoted and block scalars, anchors, aliases and merge keys. A mapping is a Map (its
// keys keep their YAML types), a sequence an Array, a scalar null, a boolean, a number or a string. Anything Go's
// parser refuses throws YamlError; the caller turns it into OPA's rego_parse_error.

export class YamlError extends Error {}

export const fail = (message) => {
  throw new YamlError(message);
};

const NULLS = new Set(['', '~', 'null', 'Null', 'NULL']);
const BOOLS = new Map([['true', true], ['True', true], ['TRUE', true], ['false', false], ['False', false], ['FALSE', false]]);
const INT_RE = /^[+-]?[0-9][0-9_]*$/;
const FLOAT_RE = /^[+-]?(\.[0-9]+|[0-9][0-9_]*(\.[0-9_]*)?)([eE][+-]?[0-9]+)?$/;

// The value of a plain scalar: null, a boolean, a number (decimal, hex, octal, binary, float, .inf, .nan) or a string.
export function plainValue(text) {
  if (NULLS.has(text)) return null;
  if (BOOLS.has(text)) return BOOLS.get(text);
  const clean = text.replaceAll('_', '');
  if (/^[+-]?0x[0-9a-fA-F]+$/.test(clean)) return parseInt(clean, 16);
  if (/^[+-]?0o[0-7]+$/.test(clean)) return parseInt(clean.replace('0o', ''), 8) * (clean.startsWith('-') ? -1 : 1);
  if (/^[+-]?0b[01]+$/.test(clean)) return parseInt(clean.replace('0b', ''), 2) * (clean.startsWith('-') ? -1 : 1);
  if (/^0[0-7]+$/.test(clean)) return parseInt(clean, 8);
  if (INT_RE.test(text)) return Number(clean);
  if (/^[+-]?(\.inf|\.Inf|\.INF)$/.test(text)) return text.startsWith('-') ? -Infinity : Infinity;
  if (/^(\.nan|\.Nan|\.NaN|\.NAN)$/.test(text)) return NaN;
  if (FLOAT_RE.test(text) && /[.eE]/.test(text)) return Number(clean);
  return text;
}

const ESCAPES = { 0: '\0', a: '\x07', b: '\b', t: '\t', '\t': '\t', n: '\n', v: '\x0b', f: '\f', r: '\r', e: '\x1b', ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\x85', _: '\xa0' };

// A double-quoted scalar's text between its quotes, escapes read; a bad escape is a YAML error.
function doubleQuoted(body) {
  let out = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = body[++i];
    if (next === undefined) fail('found unexpected end of stream');
    if (next === 'x' || next === 'u' || next === 'U') {
      const width = next === 'x' ? 2 : next === 'u' ? 4 : 8;
      const hex = body.slice(i + 1, i + 1 + width);
      if (!new RegExp(`^[0-9a-fA-F]{${width}}$`).test(hex)) fail('did not find URI escaped octet');
      out += String.fromCodePoint(parseInt(hex, 16));
      i += width;
    } else if (Object.hasOwn(ESCAPES, next)) out += ESCAPES[next];
    else fail(`found unknown escape character ${next}`);
  }
  return out;
}


// A flow value reader over one string: [a, b], {k: v}, quoted and plain scalars, anchors, tags and aliases.
export class Flow {
  constructor(text, anchors) {
    this.s = text;
    this.i = 0;
    this.anchors = anchors;
  }

  ws() {
    while (this.i < this.s.length && ' \t\n'.includes(this.s[this.i])) this.i++;
    if (this.s[this.i] === '#') {
      while (this.i < this.s.length && this.s[this.i] !== '\n') this.i++;
      this.ws();
    }
  }

  peek() {
    this.ws();
    return this.s[this.i] ?? '';
  }

  // An anchor or tag before a value: returns the anchor name, or null.
  prefix() {
    let anchor = null;
    for (;;) {
      const ch = this.peek();
      if (ch === '&' || ch === '!') {
        const m = /^[&!][^\s[\]{},]*/.exec(this.s.slice(this.i));
        if (ch === '&') anchor = m[0].slice(1);
        this.i += m[0].length;
      } else return anchor;
    }
  }

  value() {
    const anchor = this.prefix();
    const ch = this.peek();
    let out;
    if (ch === '[') out = this.sequence();
    else if (ch === '{') out = this.mapping();
    else if (ch === '*') {
      const m = /^\*[^\s[\]{},]*/.exec(this.s.slice(this.i));
      this.i += m[0].length;
      if (!this.anchors.has(m[0].slice(1))) fail(`unknown anchor '${m[0].slice(1)}' referenced`);
      out = this.anchors.get(m[0].slice(1));
    } else if (ch === '"' || ch === "'") out = this.quoted();
    else out = plainValue(this.plain());
    if (anchor !== null) this.anchors.set(anchor, out);
    return out;
  }

  plain() {
    const start = this.i;
    while (this.i < this.s.length && !',]}'.includes(this.s[this.i])) {
      if (this.s[this.i] === ':' && /[\s,}\]]/.test(this.s[this.i + 1] ?? ' ')) break;
      if (this.s[this.i] === ' #'[0] && this.s[this.i - 1] === ' ') break;
      this.i++;
    }
    const text = this.s.slice(start, this.i).trim();
    if (text === '' && this.s[start] !== undefined && !',]}:'.includes(this.s[start])) fail('did not find expected node content');
    return text;
  }

  quoted() {
    const quote = this.s[this.i];
    let body = '';
    this.i++;
    for (;;) {
      if (this.i >= this.s.length) fail('found unexpected end of stream');
      const ch = this.s[this.i];
      if (ch === quote) {
        if (quote === "'" && this.s[this.i + 1] === "'") {
          body += "'";
          this.i += 2;
          continue;
        }
        this.i++;
        return quote === '"' ? doubleQuoted(body) : body;
      }
      if (ch === '\\' && quote === '"') {
        body += ch + (this.s[this.i + 1] ?? '');
        this.i += 2;
        continue;
      }
      body += ch;
      this.i++;
    }
  }

  sequence() {
    this.i++;
    const out = [];
    if (this.peek() === ']') {
      this.i++;
      return out;
    }
    for (;;) {
      if (this.peek() === '?') this.i++;
      const item = this.value();
      if (this.peek() === ':') {
        this.i++;
        const map = new Map([[item, this.peek() === ',' || this.peek() === ']' ? null : this.value()]]);
        out.push(map);
      } else out.push(item);
      const ch = this.peek();
      if (ch === ',') {
        this.i++;
        if (this.peek() === ']') {
          this.i++;
          return out;
        }
      } else if (ch === ']') {
        this.i++;
        return out;
      } else fail('did not find expected comma or closing bracket');
    }
  }

  mapping() {
    this.i++;
    const out = new Map();
    if (this.peek() === '}') {
      this.i++;
      return out;
    }
    for (;;) {
      if (this.peek() === '?') this.i++;
      const key = this.value();
      let val = null;
      if (this.peek() === ':') {
        this.i++;
        if (this.peek() !== ',' && this.peek() !== '}') val = this.value();
      }
      put(out, key, val, this.anchors);
      const ch = this.peek();
      if (ch === ',') {
        this.i++;
        if (this.peek() === '}') {
          this.i++;
          return out;
        }
      } else if (ch === '}') {
        this.i++;
        return out;
      } else fail('did not find expected comma or closing brace');
    }
  }
}

const keyId = (key) => `${typeof key}:${String(key)}`;

// map[key] = val, a merge key (<<) merged in, a key already present an error as yaml.v3 has it.
export function put(map, key, val, anchors) {
  if (key === '<<') {
    for (const src of Array.isArray(val) ? val : [val]) {
      if (!(src instanceof Map)) fail('merge key value is not a mapping');
      for (const [k, v] of src) if (![...map.keys()].some((x) => keyId(x) === keyId(k))) map.set(k, v);
    }
    return;
  }
  if ([...map.keys()].some((x) => keyId(x) === keyId(key))) fail(`mapping key "${String(key)}" already defined`);
  map.set(key, val);
  void anchors;
}

// The index of the ':' that ends a block mapping key in `text`, or -1: a colon at the end or before a space,
// outside quotes and flow collections. A plain key holds no ': ' of its own.
export function keyColon(text) {
  let depth = 0;
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote !== null) {
      if (ch === quote && text[i - 1] !== '\\') quote = null;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if ('[{'.includes(ch)) depth++;
    else if (']}'.includes(ch)) depth--;
    else if (ch === ':' && depth === 0 && (i === text.length - 1 || text[i + 1] === ' ' || text[i + 1] === '\t')) return i;
    else if (ch === '#' && i > 0 && text[i - 1] === ' ' && depth === 0) return -1;
  }
  return -1;
}
