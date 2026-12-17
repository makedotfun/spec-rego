// L095-annotations: YAML 1.2 scalars and flow collections for METADATA blocks (the subset
// yaml.v3 accepts for annotations: quoted/plain scalars, booleans, null, numbers, {..}, [..]).

export class YamlNum {
  constructor(text) {
    this.text = text;
  }
}

export function yamlError(message) {
  return new Error(message);
}

const NUMBER_TEXT = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/;

function goFloat(value) {
  if (value === 0) return '0';
  const sign = value < 0 ? '-' : '';
  const parts = Math.abs(value).toExponential().split('e');
  const exp = Number(parts[1]);
  const digits = parts[0].replace('.', '');
  if (exp < -4 || exp >= 6) {
    const mant = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    const e = Math.abs(exp).toString().padStart(2, '0');
    return `${sign}${mant}e${exp < 0 ? '-' : '+'}${e}`;
  }
  if (exp >= 0) {
    if (digits.length <= exp + 1) return `${sign}${digits}${'0'.repeat(exp + 1 - digits.length)}`;
    return `${sign}${digits.slice(0, exp + 1)}.${digits.slice(exp + 1)}`;
  }
  return `${sign}0.${'0'.repeat(-exp - 1)}${digits}`;
}

function normalizeNumber(text) {
  const isFloat = /[.eE]/.test(text);
  if (isFloat) return goFloat(Number(text));
  let s = text[0] === '+' ? text.slice(1) : text;
  s = s.replace(/^(-?)0+([0-9])/, '$1$2');
  return s;
}

export function plainScalar(text) {
  const t = text.trim();
  if (t === '' || t === '~' || t === 'null' || t === 'Null' || t === 'NULL') return null;
  if (t === 'true' || t === 'True' || t === 'TRUE') return true;
  if (t === 'false' || t === 'False' || t === 'FALSE') return false;
  if (NUMBER_TEXT.test(t)) return new YamlNum(normalizeNumber(t));
  return t;
}

function hexChar(code, len) {
  const h = code.slice(0, len);
  if (h.length !== len || !/^[0-9a-fA-F]+$/.test(h)) throw yamlError('bad escape');
  return String.fromCharCode(parseInt(h, 16));
}

function doubleEscape(s, i) {
  const c = s[i];
  const simple = {
    n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f',
    a: '\u0007', v: '\v', e: '\u001b', ' ': ' ', N: '\u0085', _: '\u00a0', L: '\u2028', P: '\u2029',
  };
  if (Object.hasOwn(simple, c)) return [simple[c], i + 1];
  if (c === 'x') return [hexChar(s.slice(i + 1, i + 3), 2), i + 3];
  if (c === 'u') return [hexChar(s.slice(i + 1, i + 5), 4), i + 5];
  if (c === 'U') {
    const cp = parseInt(s.slice(i + 1, i + 9), 16);
    if (!Number.isFinite(cp)) throw yamlError('bad escape');
    return [String.fromCodePoint(cp), i + 9];
  }
  throw yamlError(`bad escape \\${String(c)}`);
}

/** parseQuoted(s, start): { value, next } for a YAML double- or single-quoted scalar. */
export function parseQuoted(s, start) {
  const quote = s[start];
  if (quote === '"') {
    let out = '';
    let i = start + 1;
    while (i < s.length) {
      const c = s[i];
      if (c === '"') return { value: out, next: i + 1 };
      if (c === '\\') {
        const [text, next] = doubleEscape(s, i + 1);
        out += text;
        i = next;
        continue;
      }
      out += c;
      i += 1;
    }
    throw yamlError('unterminated double-quoted string');
  }
  if (quote === "'") {
    let out = '';
    let i = start + 1;
    while (i < s.length) {
      const c = s[i];
      if (c === "'") {
        if (s[i + 1] === "'") {
          out += "'";
          i += 2;
          continue;
        }
        return { value: out, next: i + 1 };
      }
      out += c;
      i += 1;
    }
    throw yamlError('unterminated single-quoted string');
  }
  throw yamlError('not a quoted scalar');
}

/** findMapColon(text): the index of the `key: value` colon outside quotes and flow brackets, or -1. */
export function findMapColon(text) {
  let quote = null;
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quote !== null) {
      if (c === quote) {
        if (quote === "'" && text[i + 1] === "'") i += 1;
        else quote = null;
      } else if (quote === '"' && c === '\\') i += 1;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === '{' || c === '[') depth += 1;
    else if (c === '}' || c === ']') depth -= 1;
    else if (c === ':' && depth === 0 && (i + 1 === text.length || text[i + 1] === ' ' || text[i + 1] === '\t')) {
      return i;
    }
  }
  return -1;
}

class Flow {
  constructor(text) {
    this.s = text;
    this.i = 0;
  }

  skip() {
    while (this.i < this.s.length && (this.s[this.i] === ' ' || this.s[this.i] === '\t')) this.i += 1;
  }

  value() {
    this.skip();
    const c = this.s[this.i];
    if (c === '{') return this.map();
    if (c === '[') return this.array();
    if (c === '"' || c === "'") {
      const r = parseQuoted(this.s, this.i);
      this.i = r.next;
      return r.value;
    }
    return this.plain();
  }

  plain(stopAtColon = false) {
    const start = this.i;
    while (this.i < this.s.length) {
      const c = this.s[this.i];
      if (c === ',' || c === ']' || c === '}') break;
      if (stopAtColon && c === ':') break;
      this.i += 1;
    }
    const token = this.s.slice(start, this.i).trim();
    if (token === '') throw yamlError('empty flow value');
    return stopAtColon ? token : plainScalar(token);
  }

  map() {
    this.i += 1;
    const map = new Map();
    this.skip();
    if (this.s[this.i] === '}') {
      this.i += 1;
      return map;
    }
    for (;;) {
      this.skip();
      let key;
      const c = this.s[this.i];
      if (c === '"' || c === "'") {
        const r = parseQuoted(this.s, this.i);
        this.i = r.next;
        key = r.value;
      } else key = this.plain(true);
      this.skip();
      if (this.s[this.i] !== ':') throw yamlError('expected : in flow map');
      this.i += 1;
      const val = this.value();
      map.set(key, val);
      this.skip();
      const sep = this.s[this.i];
      if (sep === ',') {
        this.i += 1;
        continue;
      }
      if (sep === '}') {
        this.i += 1;
        return map;
      }
      throw yamlError('bad flow map');
    }
  }

  array() {
    this.i += 1;
    const arr = [];
    this.skip();
    if (this.s[this.i] === ']') {
      this.i += 1;
      return arr;
    }
    for (;;) {
      arr.push(this.value());
      this.skip();
      const sep = this.s[this.i];
      if (sep === ',') {
        this.i += 1;
        continue;
      }
      if (sep === ']') {
        this.i += 1;
        return arr;
      }
      throw yamlError('bad flow array');
    }
  }
}

/** parseFlow(text): parse a whole YAML flow collection/value line. */
export function parseFlow(text) {
  const f = new Flow(text);
  const value = f.value();
  f.skip();
  if (f.i !== text.length) throw yamlError('trailing text after flow value');
  return value;
}

/** parseInline(line): a quoted scalar, flow collection or plain scalar occupying the whole line. */
export function parseInline(text) {
  const t = text.trim();
  if (t === '') return null;
  if (t[0] === '{' || t[0] === '[') return parseFlow(t);
  if (t[0] === '"' || t[0] === "'") {
    const r = parseQuoted(t, 0);
    const rest = t.slice(r.next).trim();
    if (rest !== '' && !rest.startsWith('#')) throw yamlError('trailing text after quoted scalar');
    return r.value;
  }
  return plainScalar(stripPlainComment(t));
}

function stripPlainComment(t) {
  for (let i = 1; i < t.length; i += 1) {
    if (t[i] === '#' && (t[i - 1] === ' ' || t[i - 1] === '\t')) return t.slice(0, i).trim();
  }
  return t;
}
