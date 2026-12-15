// L096-metadata: the YAML of a METADATA block, read as OPA reads it for annotations: block mappings and
// sequences by indentation, flow mappings and sequences, plain, single- and double-quoted scalars, literal and
// folded block scalars, and the plain-scalar resolutions (booleans, null, integers exact, floats as doubles).
// Numbers come back as RegoNumber, everything else as plain JavaScript data (objects with string keys, arrays,
// strings, booleans, null) for the annotation reader beside this file to shape. Anything outside that subset
// reads as a plain string or null rather than throwing: a malformed block is L095-annotations' compile error,
// raised before evaluation, so this reader only has to be exact on blocks OPA accepts.

import { num } from '../../core/number.js';

const BOOLS = { true: true, True: true, TRUE: true, false: false, False: false, FALSE: false };
const NULLS = new Set(['null', 'Null', 'NULL', '~', '']);

/** A plain scalar's value: boolean, null, an exact integer, a double, or the string itself. */
function plainScalar(text) {
  const t = text.trim();
  if (Object.hasOwn(BOOLS, t)) return BOOLS[t];
  if (NULLS.has(t)) return null;
  const bare = t.replaceAll('_', '');
  if (/^[+-]?0x[0-9a-fA-F]+$/.test(bare)) return num(BigInt(bare.replace('+', '')).toString());
  if (/^[+-]?0o[0-7]+$/.test(bare)) {
    const sign = bare.startsWith('-') ? -1n : 1n;
    return num((sign * BigInt(`0o${bare.replace(/^[+-]?0o/, '')}`)).toString());
  }
  if (/^[+-]?0[0-7]+$/.test(bare) && bare.length > 1) {
    const sign = bare.startsWith('-') ? -1n : 1n;
    return num((sign * BigInt(`0o${bare.replace(/^[+-]?0/, '')}`)).toString());
  }
  if (/^[+-]?\d+$/.test(bare)) return num(BigInt(bare).toString());
  if (/^[+-]?(\d+\.\d*|\.\d+|\d+)([eE][+-]?\d+)$/.test(bare) || /^[+-]?(\d+\.\d*|\.\d+)$/.test(bare)) {
    return num(Number(bare));
  }
  return t;
}

/** A double-quoted scalar's escapes, Go/YAML style; an unknown escape keeps its character. */
function unescapeDouble(body) {
  const simple = { 0: '\0', a: '\x07', b: '\b', t: '\t', n: '\n', v: '\x0b', f: '\f', r: '\r', e: '\x1b', '"': '"', '\\': '\\', '/': '/', ' ': ' ' };
  return body.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)/g, (whole, esc) => {
    if (esc.length > 1) return String.fromCodePoint(Number.parseInt(esc.slice(1), 16));
    return Object.hasOwn(simple, esc) ? simple[esc] : esc;
  });
}

/** The quoted scalar starting at `text[0]`, as [value, rest]; null when it never closes. */
function quotedAt(text) {
  const quote = text[0];
  for (let i = 1; i < text.length; i++) {
    if (quote === '"' && text[i] === '\\') i++;
    else if (text[i] === quote) {
      if (quote === "'" && text[i + 1] === "'") i++;
      else {
        const body = text.slice(1, i);
        return [quote === '"' ? unescapeDouble(body) : body.replaceAll("''", "'"), text.slice(i + 1)];
      }
    }
  }
  return null;
}

/** `text` up to a YAML comment (a `#` after a space, outside quotes), trimmed. */
function stripComment(text) {
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote !== null) {
      if (quote === '"' && c === '\\') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '#' && i > 0 && (text[i - 1] === ' ' || text[i - 1] === '\t')) return text.slice(0, i).trim();
  }
  return text.trim();
}

/** The flow value at the start of `text` ([value, rest]), for `[a, b]`, `{k: v}` and scalars inside them. */
function flowAt(text) {
  const t = text.trimStart();
  if (t.startsWith('[') || t.startsWith('{')) {
    const close = t[0] === '[' ? ']' : '}';
    const items = [];
    let rest = t.slice(1).trimStart();
    if (rest.startsWith(close)) return [t[0] === '[' ? [] : {}, rest.slice(1)];
    for (;;) {
      const [first, afterFirst] = flowAt(rest);
      rest = afterFirst.trimStart();
      if (t[0] === '{' && rest.startsWith(':')) {
        const [value, afterValue] = flowAt(rest.slice(1));
        items.push([keyText(first), value]);
        rest = afterValue.trimStart();
      } else {
        items.push(first);
      }
      if (rest.startsWith(',')) rest = rest.slice(1).trimStart();
      else if (rest.startsWith(close)) {
        return [t[0] === '[' ? items : Object.fromEntries(items), rest.slice(1)];
      } else return [t[0] === '[' ? items : Object.fromEntries(items), rest];
      if (rest.startsWith(close)) return [t[0] === '[' ? items : Object.fromEntries(items), rest.slice(1)];
    }
  }
  if (t.startsWith('"') || t.startsWith("'")) return quotedAt(t) ?? [t, ''];
  const end = t.search(/[,}\]]|:(?=[,}\]\s]|$)/);
  const raw = end < 0 ? t : t.slice(0, end);
  return [plainScalar(stripComment(raw)), end < 0 ? '' : t.slice(end)];
}

/** A mapping key as the string OPA's JSON-shaped annotation data holds it under. */
function keyText(value) {
  if (typeof value === 'string') return value;
  if (value === null) return 'null';
  if (typeof value === 'boolean') return String(value);
  return value.text ?? String(value);
}

/** Where a mapping entry's key ends in `text` (the colon's index), or -1: `key: value`, `"k": v`, `a.b: v`. */
function keyColon(text) {
  let quote = null;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote !== null) {
      if (quote === '"' && c === '\\') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') depth--;
    else if (c === ':' && depth === 0 && (i + 1 === text.length || text[i + 1] === ' ')) return i;
  }
  return -1;
}

/** One scalar written on a line (after a key or a dash): flow, quoted, anchored/tagged, or plain. */
function inlineScalar(text) {
  let t = stripComment(text);
  const anchor = /^&[^\s[\]{},]+(?:\s+|$)/.exec(t) ?? /^!!?[A-Za-z][\w-]*(?:\s+|$)/.exec(t);
  if (anchor !== null) t = t.slice(anchor[0].length);
  if (t.startsWith('*')) return null;
  if (t.startsWith('[') || t.startsWith('{')) return flowAt(t)[0];
  if (t.startsWith('"') || t.startsWith("'")) return (quotedAt(t) ?? [t])[0];
  return plainScalar(t);
}

class YamlReader {
  constructor(lines) {
    this.lines = lines.map((raw) => {
      const text = raw.replace(/\t/g, '  ');
      return { indent: text.length - text.trimStart().length, text: text.trim() };
    });
    this.at = 0;
  }

  /** The next structural line (blanks and YAML comments skipped), or null. */
  peek() {
    while (this.at < this.lines.length) {
      const line = this.lines[this.at];
      if (line.text !== '' && !line.text.startsWith('#')) return line;
      this.at++;
    }
    return null;
  }

  /** A block scalar (`|`, `>`, with chomping) whose header sat at `keyIndent`. */
  blockScalar(header, keyIndent) {
    const folded = header.startsWith('>');
    const rows = [];
    let blockIndent = null;
    while (this.at < this.lines.length) {
      const line = this.lines[this.at];
      if (line.text === '') {
        rows.push('');
        this.at++;
        continue;
      }
      if (line.indent <= keyIndent) break;
      blockIndent ??= line.indent;
      rows.push(' '.repeat(Math.max(0, line.indent - blockIndent)) + line.text);
      this.at++;
    }
    while (rows.length > 0 && rows[rows.length - 1] === '') rows.pop();
    let body = folded
      ? rows.reduce((acc, row) => (acc === '' || row === '' || acc.endsWith('\n') ? acc + row : `${acc} ${row}`) + (row === '' ? '\n' : ''), '')
      : rows.join('\n');
    if (header.includes('-')) return body.replace(/\n+$/, '');
    if (header.includes('+')) return `${body}\n`;
    return rows.length === 0 ? '' : `${body.replace(/\n+$/, '')}\n`;
  }

  /** The value after `key:` on its line: inline, a block scalar, a nested node, a sequence, or null. */
  mappingValue(rest, keyIndent) {
    const head = stripComment(rest);
    if (/^[|>][+-]?\d*$/.test(head)) return this.blockScalar(head, keyIndent);
    if (head !== '') return this.continued(head, keyIndent);
    const next = this.peek();
    if (next === null) return null;
    if (next.text === '-' || next.text.startsWith('- ')) {
      return next.indent >= keyIndent ? this.sequence(next.indent) : null;
    }
    return next.indent > keyIndent ? this.node(next.indent) : null;
  }

  /** An inline value plus any more-indented plain continuation lines, folded with spaces. */
  continued(head, keyIndent) {
    let text = head;
    if (!text.startsWith('[') && !text.startsWith('{') && !text.startsWith('"') && !text.startsWith("'")) {
      for (;;) {
        const next = this.peek();
        if (next === null || next.indent <= keyIndent) break;
        if (keyColon(next.text) >= 0 && next.indent === keyIndent + 2) break;
        text += ` ${stripComment(next.text)}`;
        this.at++;
      }
    } else {
      // A flow or quoted value may run over lines until its brackets or quote close.
      while (this.unclosed(text)) {
        const next = this.peek();
        if (next === null) break;
        text += ` ${next.text}`;
        this.at++;
      }
    }
    return inlineScalar(text);
  }

  unclosed(text) {
    if (text.startsWith('"') || text.startsWith("'")) return quotedAt(text) === null;
    let depth = 0;
    let quote = null;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quote !== null) {
        if (quote === '"' && c === '\\') i++;
        else if (c === quote) quote = null;
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '[' || c === '{') depth++;
      else if (c === ']' || c === '}') depth--;
    }
    return depth > 0;
  }

  mapping(indent) {
    const out = {};
    for (;;) {
      const line = this.peek();
      if (line === null || line.indent !== indent) return out;
      const colon = keyColon(line.text);
      if (colon < 0) return out;
      const key = keyText(inlineScalar(line.text.slice(0, colon)));
      const rest = line.text.slice(colon + 1);
      this.at++;
      out[key] = this.mappingValue(rest, indent);
    }
  }

  sequence(indent) {
    const out = [];
    for (;;) {
      const line = this.peek();
      if (line === null || line.indent !== indent || !(line.text === '-' || line.text.startsWith('- '))) return out;
      const rest = line.text.slice(1).trim();
      if (rest === '') {
        this.at++;
        const next = this.peek();
        out.push(next !== null && next.indent > indent ? this.node(next.indent) : null);
      } else if (/^[|>][+-]?\d*$/.test(stripComment(rest))) {
        this.at++;
        out.push(this.blockScalar(stripComment(rest), indent));
      } else {
        // The item's content sits two columns in: rewrite the dash line at that indent and read a node there,
        // which stops at the next dash (its indent is smaller).
        this.lines[this.at] = { indent: indent + 2, text: rest };
        out.push(this.node(indent + 2));
      }
    }
  }

  node(indent) {
    const line = this.peek();
    if (line === null || line.indent < indent) return null;
    if (line.text === '-' || line.text.startsWith('- ')) return this.sequence(line.indent);
    if (keyColon(line.text) >= 0) return this.mapping(line.indent);
    this.at++;
    return this.continued(stripComment(line.text), line.indent - 1);
  }
}

/** parseYamlBlock(lines): the YAML value of a METADATA block's comment contents, one string a line. */
export function parseYamlBlock(lines) {
  const reader = new YamlReader(lines);
  const first = reader.peek();
  return first === null ? null : reader.node(first.indent);
}
