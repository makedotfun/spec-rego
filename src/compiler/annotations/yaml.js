// L095-annotations: indentation-based YAML block parser for METADATA blocks. Maps are
// returned as Map (string keys), sequences as arrays; scalars use ./yaml-scalar.js.

import { findMapColon, parseInline, yamlError } from './yaml-scalar.js';

function indentOf(line) {
  let n = 0;
  while (n < line.length && line[n] === ' ') n += 1;
  if (line[n] === '\t') throw yamlError('tabs are not allowed for indentation');
  return n;
}

function isControl(text) {
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (code < 0x20 && ch !== '\n' && ch !== '\t' && ch !== '\r') return true;
  }
  return false;
}

function isSeqLine(text) {
  return text === '-' || text.startsWith('- ') || text.startsWith('-\t');
}

function foldLines(lines) {
  let out = '';
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === '') {
      out += '\n';
      continue;
    }
    if (out !== '' && !out.endsWith('\n')) out += ' ';
    out += line;
  }
  return out;
}

class BlockParser {
  constructor(text) {
    this.raw = text.split('\n');
    this.i = 0;
  }

  peek() {
    while (this.i < this.raw.length) {
      const line = this.raw[this.i];
      const trimmed = line.trim();
      if (trimmed === '' || trimmed.startsWith('#')) {
        this.i += 1;
        continue;
      }
      return { idx: this.i, indent: indentOf(line), text: line.slice(indentOf(line)) };
    }
    return null;
  }

  root() {
    const line = this.peek();
    if (line === null) throw yamlError('empty yaml document');
    let value;
    if (isSeqLine(line.text)) value = this.sequence(line.indent);
    else {
      if (findMapColon(line.text) < 0) throw yamlError('could not find expected key');
      value = this.mapping(line.indent);
    }
    if (this.peek() !== null) throw yamlError('did not find expected key');
    if (!(value instanceof Map)) throw yamlError('cannot unmarshal scalar into annotation');
    return value;
  }

  node(indent) {
    const line = this.peek();
    if (line === null || line.indent !== indent) throw yamlError('bad indentation');
    if (isSeqLine(line.text)) return this.sequence(line.indent);
    return this.mapping(line.indent);
  }

  mapping(indent, firstText = null) {
    const out = new Map();
    const entry = (text) => {
      const at = findMapColon(text);
      if (at < 0) throw yamlError('could not find expected key');
      const key = this.keyOf(text.slice(0, at).trim());
      if (out.has(key)) throw yamlError('mapping key already defined');
      out.set(key, this.valueAfter(text.slice(at + 1), indent));
    };
    if (firstText !== null) entry(firstText);
    for (;;) {
      const line = this.peek();
      if (line === null || line.indent < indent) break;
      if (line.indent > indent) throw yamlError('did not find expected key');
      if (isSeqLine(line.text)) throw yamlError('did not find expected key');
      this.i = line.idx + 1;
      entry(line.text);
    }
    return out;
  }

  keyOf(raw) {
    if (raw === '') throw yamlError('empty key');
    if (raw[0] === '"' || raw[0] === "'") return parseInline(raw);
    return raw;
  }

  valueAfter(rest, keyIndent) {
    const t = rest.trim();
    if (t.startsWith('|') || t.startsWith('>')) return this.blockScalar(t, keyIndent);
    if (t === '' || t.startsWith('#')) {
      const next = this.peek();
      if (next === null) return null;
      if (next.indent > keyIndent) return this.node(next.indent);
      if (next.indent === keyIndent && isSeqLine(next.text)) return this.sequence(keyIndent);
      return null;
    }
    if (t[0] === '{' || t[0] === '[') return parseInline(stripTrailingComment(t));
    return parseInline(t);
  }

  blockScalar(header, keyIndent) {
    const folded = header[0] === '>';
    const chomp = header.includes('-') ? 'strip' : header.includes('+') ? 'keep' : 'clip';
    const start = this.i;
    let i = start;
    while (i < this.raw.length && this.raw[i].trim() === '') i += 1;
    if (i >= this.raw.length || indentOf(this.raw[i]) <= keyIndent) {
      this.i = start;
      return '';
    }
    const contentIndent = indentOf(this.raw[i]);
    const lines = [];
    while (i < this.raw.length) {
      const line = this.raw[i];
      if (line.trim() === '') {
        lines.push('');
        i += 1;
        continue;
      }
      if (indentOf(line) < contentIndent) break;
      lines.push(line.slice(contentIndent));
      i += 1;
    }
    let trailing = 0;
    while (lines.length > 0 && lines[lines.length - 1] === '') {
      lines.pop();
      trailing += 1;
    }
    let out = folded ? foldLines(lines) : lines.join('\n');
    if (chomp === 'keep') out += '\n'.repeat(1 + trailing);
    else if (chomp === 'clip' && out !== '') out += '\n';
    this.i = i;
    return out;
  }

  sequence(indent) {
    const out = [];
    for (;;) {
      const line = this.peek();
      if (line === null || line.indent < indent) break;
      if (line.indent > indent) throw yamlError('did not find expected key');
      if (!isSeqLine(line.text)) break;
      this.i = line.idx + 1;
      const after = line.text.slice(1);
      const spaces = after.length - after.trimStart().length;
      const trimmed = after.trim();
      const itemIndent = indent + 1 + spaces;
      if (trimmed === '' || trimmed.startsWith('#')) {
        const next = this.peek();
        if (next !== null && next.indent > indent) out.push(this.node(next.indent));
        else out.push(null);
        continue;
      }
      if (trimmed.startsWith('- ') || trimmed === '-') {
        throw yamlError('nested inline sequence unsupported');
      }
      if (findMapColon(trimmed) >= 0 && !trimmed.startsWith('{') && !trimmed.startsWith('[')) {
        out.push(this.mapping(itemIndent, trimmed));
      } else out.push(parseInline(trimmed));
    }
    return out;
  }
}

function stripTrailingComment(text) {
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quote !== null) {
      if (c === quote) quote = null;
      else if (quote === '"' && c === '\\') i += 1;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '#' && i > 0 && (text[i - 1] === ' ' || text[i - 1] === '\t')) return text.slice(0, i).trim();
  }
  return text;
}

/** parseYaml(text): the root Map of a METADATA block's YAML text. */
export function parseYaml(text) {
  if (isControl(text)) throw yamlError('control characters are not allowed');
  const parser = new BlockParser(text);
  return parser.root();
}
