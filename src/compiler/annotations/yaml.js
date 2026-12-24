// L095-annotations: the YAML of a METADATA block, as gopkg.in/yaml.v3 reads it into the annotation struct: block and
// flow mappings and sequences, plain, quoted and block scalars, anchors, aliases and merge keys, and yaml.v3's
// scalar resolution (null, booleans, integers in every base, floats, timestamps). A mapping is a Map (its keys keep
// their types, for the field checks), a sequence an Array, a number a YamlNumber (its Go value's text), a timestamp
// its RFC 3339 text. Anything yaml.v3 refuses throws a YamlError; the caller reports it as OPA's parse error.

import { finishMap, flowClosed, foldLines, keyId, parseFlow, quotedEnd, unquote } from './flow.js';
import { YamlError, resolvePlain, taggedScalar } from './scalar.js';

const fail = (why) => { throw new YamlError(why); };

// --- the parser ---

class Parser {
  constructor(text) {
    this.lines = text.split('\n').map((raw) => {
      if (/^\t/.test(raw) || /^ +\t/.test(raw)) fail('tab indentation');
      const indent = raw.length - raw.trimStart().length;
      return { raw, indent, text: raw.slice(indent) };
    });
    this.i = 0;
    this.anchors = new Map();
  }

  peek() {
    let j = this.i;
    while (j < this.lines.length && (this.lines[j].text === '' || this.lines[j].text.startsWith('#'))) j += 1;
    return j < this.lines.length ? { ...this.lines[j], at: j } : null;
  }

  take() {
    const line = this.peek();
    if (line !== null) this.i = line.at + 1;
    return line;
  }

  parse() {
    let line = this.peek();
    if (line !== null && line.text === '---') { this.take(); line = this.peek(); }
    if (line === null) return null;
    const value = this.block(line.indent);
    const rest = this.peek();
    if (rest !== null && rest.text !== '...') fail('trailing content');
    return value;
  }

  block(indent) {
    const line = this.peek();
    if (line === null || line.indent < indent) return null;
    if (line.text === '-' || line.text.startsWith('- ')) return this.sequence(line.indent);
    if (this.keyAt(line.text) !== null || line.text === '?' || line.text.startsWith('? ')) return this.mapping(line.indent);
    this.take();
    return this.inline(line.text, line.indent);
  }

  // The [keyText, rest] of a mapping entry at the start of `text`, or null.
  keyAt(text) {
    if (text.startsWith('? ')) return null;
    let i = 0;
    if (text[0] === '"' || text[0] === "'") {
      const end = quotedEnd(text, 0);
      if (end === null) return null;
      i = end;
    } else if (text[0] === '[' || text[0] === '{') {
      return null;
    } else {
      while (i < text.length && !(text[i] === ':' && (i + 1 === text.length || text[i + 1] === ' '))) {
        if (text[i] === '#' && i > 0 && text[i - 1] === ' ') return null;
        i += 1;
      }
      if (i >= text.length || i === 0) return null;
    }
    if (text[i] !== ':') return null;
    const rest = text.slice(i + 1);
    if (rest !== '' && !rest.startsWith(' ')) return null;
    return [text.slice(0, i).trim(), rest.trim()];
  }

  mapping(indent) {
    const map = new Map();
    for (;;) {
      const line = this.peek();
      if (line === null || line.indent !== indent) break;
      if (line.text === '?' || line.text.startsWith('? ')) {
        this.take();
        const key = this.inline(line.text.slice(1).trim(), indent, true);
        const colon = this.peek();
        if (colon === null || colon.indent !== indent || !(colon.text === ':' || colon.text.startsWith(': '))) fail('expected :');
        this.take();
        if (map.has(keyId(key))) fail('duplicate key');
        map.set(keyId(key), [key, this.value(colon.text.slice(1).trim(), indent)]);
        continue;
      }
      const entry = this.keyAt(line.text);
      if (entry === null) break;
      this.take();
      const key = this.keyValue(entry[0]);
      if (map.has(keyId(key))) fail('duplicate key');
      map.set(keyId(key), [key, this.value(entry[1], indent)]);
    }
    return finishMap(map);
  }

  keyValue(text) {
    if (text === '<<') return '<<';
    return this.inline(text, 0, true);
  }

  sequence(indent) {
    const items = [];
    for (;;) {
      const line = this.peek();
      if (line === null || line.indent !== indent || !(line.text === '-' || line.text.startsWith('- '))) break;
      this.take();
      const rest = line.text.slice(1).trimStart();
      const itemIndent = indent + (line.text.length - rest.length);
      if (rest === '') {
        const next = this.peek();
        items.push(next !== null && next.indent > indent ? this.block(next.indent) : null);
      } else if (this.keyAt(rest) !== null) {
        items.push(this.mappingFrom(itemIndent, rest));
      } else if (rest === '-' || rest.startsWith('- ')) {
        items.push(this.sequenceFrom(itemIndent, rest));
      } else {
        items.push(this.inline(rest, indent));
      }
    }
    return items;
  }

  // A mapping whose first entry is `first`, already read, at `indent`; the rest follow on their own lines.
  mappingFrom(indent, first) {
    const map = new Map();
    let entry = this.keyAt(first);
    for (;;) {
      const key = this.keyValue(entry[0]);
      if (map.has(keyId(key))) fail('duplicate key');
      map.set(keyId(key), [key, this.value(entry[1], indent)]);
      const line = this.peek();
      if (line === null || line.indent !== indent || this.keyAt(line.text) === null) break;
      this.take();
      entry = this.keyAt(line.text);
    }
    return finishMap(map);
  }

  sequenceFrom(indent, first) {
    const items = [];
    let rest = first;
    for (;;) {
      const inner = rest.slice(1).trimStart();
      items.push(inner === '' ? null : this.inline(inner, indent));
      const line = this.peek();
      if (line === null || line.indent !== indent || !(line.text === '-' || line.text.startsWith('- '))) break;
      this.take();
      rest = line.text;
    }
    return items;
  }

  // The value of a mapping entry: inline `rest`, or the nested block under it.
  value(rest, indent) {
    const tagged = this.tagged(rest);
    if (tagged !== null) return tagged;
    if (rest !== '') return this.inline(rest, indent);
    const next = this.peek();
    if (next === null) return null;
    if (next.indent > indent) return this.block(next.indent);
    if (next.indent === indent && (next.text === '-' || next.text.startsWith('- '))) return this.sequence(indent);
    return null;
  }

  // An anchor/tag prefix on a value whose block follows on later lines, or null.
  tagged(rest) {
    const m = /^(&\S+|!\S+)(?:\s+(&\S+|!\S+))?\s*$/.exec(rest);
    if (m === null) return null;
    const next = this.peek();
    const value = next === null ? null : this.block(next.indent);
    for (const part of [m[1], m[2]]) if (part?.startsWith('&')) this.anchors.set(part.slice(1), value);
    return value;
  }

  // An inline value: flow, quoted, block scalar header, alias, anchored/tagged, or a plain scalar (folded).
  inline(text, indent, isKey = false) {
    let rest = text;
    let anchor = null;
    let tag = null;
    for (;;) {
      const m = /^(&\S+|!\S+)\s+/.exec(rest);
      if (m === null) break;
      if (m[1].startsWith('&')) anchor = m[1].slice(1);
      else tag = m[1];
      rest = rest.slice(m[0].length);
    }
    if (tag !== null && rest[0] !== '[' && rest[0] !== '{') {
      const scalar = rest[0] === '"' || rest[0] === "'" ? this.quoted(rest) : this.plainText(rest, indent, isKey);
      return this.finish(anchor, taggedScalar(tag, scalar));
    }
    let value;
    if (rest.startsWith('*')) {
      const name = rest.slice(1).split(/\s/)[0];
      if (!this.anchors.has(name)) fail('unknown alias');
      value = this.anchors.get(name);
      if (rest.slice(1 + name.length).trim() !== '') fail('trailing content');
    } else if (rest[0] === '[' || rest[0] === '{') {
      value = this.flow(this.flowText(rest, indent));
    } else if (rest[0] === '|' || rest[0] === '>') {
      value = this.blockScalar(rest, indent);
    } else if (rest[0] === '"' || rest[0] === "'") {
      value = this.quoted(rest);
    } else {
      value = resolvePlain(this.plainText(rest, indent, isKey));
    }
    return this.finish(anchor, value);
  }

  finish(anchor, value) {
    if (anchor !== null) this.anchors.set(anchor, value);
    return value;
  }

  plainText(text, indent, isKey) {
    let out = stripComment(text).trim();
    if (!isKey) {
      for (;;) {
        const line = this.peek();
        if (line === null || line.indent <= indent || this.keyAt(line.text) !== null
          || line.text === '-' || line.text.startsWith('- ')) break;
        this.take();
        out += ` ${stripComment(line.text).trim()}`;
      }
    }
    if (out === '') fail('empty scalar');
    return out;
  }

  quoted(text) {
    let joined = text;
    while (quotedEnd(joined, 0) === null) {
      const line = this.take();
      if (line === null) fail('unterminated quote');
      joined += ` ${line.text.trim()}`;
    }
    const end = quotedEnd(joined, 0);
    const tail = stripComment(joined.slice(end)).trim();
    if (tail !== '') fail('trailing content');
    return unquote(joined.slice(0, end));
  }

  blockScalar(header, indent) {
    const m = /^([|>])([+-]?)([0-9]?)\s*(#.*)?$/.exec(header);
    if (m === null) fail('bad block scalar');
    const lines = [];
    let blockIndent = m[3] === '' ? null : indent + Number(m[3]);
    for (;;) {
      const raw = this.lines[this.i];
      if (raw === undefined) break;
      if (raw.text !== '' && blockIndent === null) blockIndent = raw.indent;
      if (raw.text !== '' && raw.indent < blockIndent) break;
      this.i += 1;
      lines.push(raw.text === '' ? '' : raw.raw.slice(blockIndent));
    }
    let trailing = 0;
    while (lines.length > 0 && lines[lines.length - 1] === '') { lines.pop(); trailing += 1; }
    let body = m[1] === '|' ? lines.join('\n') : foldLines(lines);
    if (m[2] === '+') body += '\n'.repeat(trailing + 1);
    else if (m[2] !== '-') body += '\n';
    return body;
  }

  flowText(text, indent) {
    let joined = text;
    while (!flowClosed(joined)) {
      const line = this.take();
      if (line === null || line.indent <= indent) fail('unterminated flow');
      joined += ` ${line.text.trim()}`;
    }
    return joined;
  }

  flow(text) {
    return parseFlow(text, this.anchors);
  }
}

function stripComment(text) {
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '#' && (i === 0 || text[i - 1] === ' ')) return text.slice(0, i);
  }
  return text;
}

/** The YAML document `text` as yaml.v3 unmarshals it into an interface; throws YamlError. */
export function parseYaml(text) {
  return new Parser(text).parse();
}
