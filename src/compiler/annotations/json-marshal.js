// What Go's encoding/json does to a YAML map with non-string keys (a `map[interface{}]interface{}`) on its way into a
// Rego value: OPA's InterfaceToValue sends the whole map through a JSON round trip (v1/util/json.go RoundTrip). An
// integer, `!!binary` or timestamp key becomes its text; a float, boolean or null key fails with the position the
// encoder had reached, `jsontext: object member name must be a string [within "<pointer>"] after offset <n>`. The
// floats of the round trip are written the encoding/json way (value.js formatJsonFloat).
// Adapted from OPA v1.23.0 (Apache-2.0, Copyright The OPA Authors) and Go (BSD-3-Clause, Copyright The Go Authors).

import { ConversionError, formatJsonFloat } from './value-text.js';

const PREFIX = 'ast: interface conversion: json: unsupported value: ';

const ESCAPES = new Map([['"', 2], ['\\', 2], ['\n', 2], ['\r', 2], ['\t', 2], ['<', 6], ['>', 6], ['&', 6], [' ', 6], [' ', 6]]);

function utf8Length(ch) {
  const cp = ch.codePointAt(0);
  return cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
}

/** The byte length of the JSON string literal of `s`, the way encoding/json writes it (HTML-escaped). */
export function stringLength(s) {
  let n = 2;
  for (const ch of s) n += ESCAPES.get(ch) ?? (ch < ' ' ? 6 : utf8Length(ch));
  return n;
}

const byBytes = (a, b) => {
  const x = [...a];
  const y = [...b];
  for (let i = 0; i < Math.min(x.length, y.length); i += 1) {
    if (x[i] !== y[i]) return x[i].codePointAt(0) - y[i].codePointAt(0);
  }
  return x.length - y.length;
};

const pointer = (path) => path.map((p) => String(p).replaceAll('~', '~0').replaceAll('/', '~1')).map((p) => `/${p}`).join('');

function keyName(k) {
  if (typeof k === 'string') return k;
  if (k !== null && typeof k === 'object' && 'int' in k) return String(k.int);
  if (k !== null && typeof k === 'object' && 'time' in k) return k.time;
  if (k !== null && typeof k === 'object' && 'float' in k && !Number.isFinite(k.float)) {
    return { infinite: `${PREFIX}${Number.isNaN(k.float) ? 'NaN' : k.float > 0 ? '+Inf' : '-Inf'}` };
  }
  return null;
}

class Encoder {
  constructor() {
    this.n = 0;
  }

  scalar(x) {
    if (x === null) this.n += 4;
    else if (typeof x === 'boolean') this.n += x ? 4 : 5;
    else if (typeof x === 'string') this.n += stringLength(x);
    else if ('int' in x) this.n += String(x.int).length;
    else if ('time' in x) {
      if (/[+-]2[45]:\d\d$/.test(x.time)) {
        throw new ConversionError('ast: interface conversion: json: error calling MarshalJSON for type *time.Time: timezone hour outside of range [0,23]');
      }
      this.n += stringLength(x.time);
    }
    else if (!Number.isFinite(x.float)) throw new ConversionError(`${PREFIX}${Number.isNaN(x.float) ? 'NaN' : x.float > 0 ? '+Inf' : '-Inf'}`);
    else this.n += formatJsonFloat(x.float).length;
  }

  members(entries, path) {
    const named = entries.map(([k, v]) => [keyName(k), v]);
    const infinite = named.find(([name]) => name !== null && typeof name === 'object');
    if (named.some(([name]) => name === null)) {
      const where = path.length > 0 ? ` within "${pointer(path)}"` : '';
      throw new ConversionError(`ast: interface conversion: json: unsupported value: jsontext: object member name must be a string${where} after offset ${this.n + 1}`);
    }
    if (infinite !== undefined) throw new ConversionError(infinite[0].infinite);
    named.sort((a, b) => byBytes(a[0], b[0]));
    named.forEach(([name, v], i) => {
      if (i > 0) this.n += 1;
      this.n += stringLength(name) + 1;
      this.value(v, [...path, name]);
    });
  }

  value(x, path) {
    if (Array.isArray(x)) {
      this.n += 1;
      x.forEach((item, i) => {
        if (i > 0) this.n += 1;
        this.value(item, [...path, i]);
      });
      this.n += 1;
    } else if (x !== null && typeof x === 'object' && ('strmap' in x || 'anymap' in x)) {
      this.n += 1;
      this.members(x.strmap ?? x.anymap, path);
      this.n += 1;
    } else this.scalar(x);
  }
}

// The map `x` as a tree of string-keyed maps only (what the round trip gives back), or the ConversionError of the trip.
export function roundTrip(x) {
  new Encoder().value(x, []);
  return stringKeyed(x);
}

function stringKeyed(x) {
  if (Array.isArray(x)) return x.map(stringKeyed);
  if (x === null || typeof x !== 'object') return x;
  if ('strmap' in x) return { strmap: x.strmap.map(([k, v]) => [k, stringKeyed(v)]) };
  if ('anymap' in x) return { strmap: x.anymap.map(([k, v]) => [keyName(k), stringKeyed(v)]) };
  return x;
}
