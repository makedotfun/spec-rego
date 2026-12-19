// L095-annotations: the YAML subset a METADATA block is written in, read fresh for this leaf (no dependency may be
// added, DESIGN.md). It covers what annotation blocks use: block mappings and sequences by indentation, flow
// mappings and sequences, plain, single- and double-quoted scalars, literal and folded block scalars, anchors and
// aliases, and YAML's scalar typing (null, booleans, integers and floats; a number keeps its text, tagged
// {yamlNumber: text} for the caller to turn into a RegoNumber). A duplicate mapping key, a tab in indentation, a bad
// indent and an unclosed flow collection or quote are errors, thrown as {yamlLine, message} for the caller to report
// in OPA's words.

const isBlank = (line) => line.text.trim() === '' || line.text.trimStart().startsWith('#');

function fail(line, message) {
  throw { yamlLine: line ? line.no : 1, message };
}

// The lines of the block, each {text, no, indent}: indentation counted in spaces, a tab there refused.
function prepare(text) {
  const lines = text.split('\n').map((raw, i) => {
    const t = raw.replace(/\r$/, '');
    const lead = /^[ ]*/.exec(t)[0].length;
    if (t[lead] === '\t' && t.trim() !== '') fail({ no: i + 1 }, 'found character \'\\t\' that cannot start any token');
    return { text: t, no: i + 1, indent: lead, content: t.slice(lead) };
  });
  // A document marker opens or closes the one document a block holds.
  const body = lines.filter((l) => l.content !== '---' && l.content !== '...');
  return body;
}

// A plain scalar's value under YAML's typing, or the string itself.
function typedScalar(s, line) {
  if (s === '' || s === '~' || /^(null|Null|NULL)$/.test(s)) return null;
  if (/^(true|True|TRUE)$/.test(s)) return true;
  if (/^(false|False|FALSE)$/.test(s)) return false;
  if (/^[-+]?[0-9][0-9_]*$/.test(s)) return { yamlNumber: s.replace(/_/g, '').replace(/^\+/, '') };
  if (/^0x[0-9a-fA-F_]+$/.test(s)) return { yamlNumber: BigInt(s.replace(/_/g, '')).toString() };
  if (/^0o[0-7_]+$/.test(s)) return { yamlNumber: BigInt(`0o${s.slice(2).replace(/_/g, '')}`).toString() };
  if (/^[-+]?(\.[0-9]+|[0-9][0-9_]*(\.[0-9_]*)?)([eE][-+]?[0-9]+)?$/.test(s) && /[.eE]/.test(s)) {
    return { yamlNumber: s.replace(/_/g, '').replace(/^\+/, '').replace(/^(-?)\./, '$10.').replace(/\.$/, '.0') };
  }
  if (/^[-+]?\.(inf|Inf|INF)$/.test(s) || /^\.(nan|NaN|NAN)$/.test(s)) fail(line, `cannot represent ${s} as a Rego number`);
  return s;
}

function doubleQuoted(s, line) {
  let out = '';
  for (let i = 1; i < s.length; i++) {
    const c = s[i];
    if (c === '"') {
      if (s.slice(i + 1).trim() !== '' && !s.slice(i + 1).trimStart().startsWith('#')) fail(line, 'did not find expected node content');
      return out;
    }
    if (c !== '\\') { out += c; continue; }
    const e = s[++i];
    const simple = { 0: '\0', a: '\x07', b: '\b', t: '\t', '\t': '\t', n: '\n', v: '\x0b', f: '\f', r: '\r', e: '\x1b', ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\x85', _: '\xa0' };
    if (e in simple) out += simple[e];
    else if (e === 'x' || e === 'u' || e === 'U') {
      const n = e === 'x' ? 2 : e === 'u' ? 4 : 8;
      const hex = s.slice(i + 1, i + 1 + n);
      if (!new RegExp(`^[0-9a-fA-F]{${n}}$`).test(hex)) fail(line, 'did not find URI escaped octet');
      out += String.fromCodePoint(parseInt(hex, 16));
      i += n;
    } else fail(line, `found unknown escape character ${JSON.stringify(e ?? '')}`);
  }
  fail(line, 'found unexpected end of stream');
}

function singleQuoted(s, line) {
  let out = '';
  for (let i = 1; i < s.length; i++) {
    if (s[i] === "'") {
      if (s[i + 1] === "'") { out += "'"; i++; continue; }
      if (s.slice(i + 1).trim() !== '' && !s.slice(i + 1).trimStart().startsWith('#')) fail(line, 'did not find expected node content');
      return out;
    }
    out += s[i];
  }
  fail(line, 'found unexpected end of stream');
}

// Splits a flow collection's inside on its top-level commas.
function flowParts(s, line) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote === '"') { if (c === '\\') i++; else if (c === '"') quote = null; continue; }
    if (quote === "'") { if (c === "'") quote = null; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) { parts.push(s.slice(start, i)); start = i + 1; }
  }
  if (quote !== null || depth !== 0) fail(line, 'did not find expected node content');
  const last = s.slice(start);
  if (last.trim() !== '' || parts.length === 0) parts.push(last);
  return parts.map((p) => p.trim()).filter((p, i, a) => p !== '' || a.length === 1);
}

// The key and rest of a mapping entry `key: rest`, or null when the text is no entry. A quoted key, and a plain key
// up to the first `: ` or a trailing `:` (so `input.request: schema.x` and a URL value keep their colons).
function splitEntry(s) {
  if (s.startsWith('"') || s.startsWith("'")) {
    const q = s[0];
    for (let i = 1; i < s.length; i++) {
      if (q === '"' && s[i] === '\\') i++;
      else if (s[i] === q) {
        if (q === "'" && s[i + 1] === "'") { i++; continue; }
        const rest = s.slice(i + 1);
        if (/^:(\s|$)/.test(rest)) return { keyText: s.slice(0, i + 1), rest: rest.slice(1).replace(/^\s+/, '') };
        return null;
      }
    }
    return null;
  }
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '[' || c === '{') return null;
    if (c === ':' && (i === s.length - 1 || s[i + 1] === ' ' || s[i + 1] === '\t')) {
      const keyText = s.slice(0, i).trim();
      if (keyText === '') return null;
      return { keyText, rest: s.slice(i + 1).replace(/^\s+/, '') };
    }
    if (c === '#' && i > 0 && s[i - 1] === ' ') return null;
  }
  return null;
}

export function parseYaml(text) {
  const lines = prepare(text);
  const anchors = new Map();
  let pos = 0;

  const peek = () => {
    let i = pos;
    while (i < lines.length && isBlank(lines[i])) i++;
    return i < lines.length ? { line: lines[i], index: i } : null;
  };
  const take = () => {
    const p = peek();
    if (p === null) return null;
    pos = p.index + 1;
    return p.line;
  };

  // An inline value: flow, quoted, anchored, aliased, or a plain scalar (a trailing ` #comment` cut).
  function inlineValue(s, line) {
    s = s.trim();
    if (s === '') return null;
    const anchor = /^&([^\s[\]{},]+)\s*(.*)$/s.exec(s);
    if (anchor) {
      const value = anchor[2] === '' ? null : inlineValue(anchor[2], line);
      anchors.set(anchor[1], value);
      return value;
    }
    if (s.startsWith('!')) { // a tag: the value after it stands
      const rest = s.replace(/^!\S*\s*/, '');
      return rest === '' ? null : inlineValue(rest, line);
    }
    if (s.startsWith('*')) {
      const name = s.slice(1).trim();
      if (!anchors.has(name)) fail(line, `found undefined alias ${name}`);
      return anchors.get(name);
    }
    if (s.startsWith('[')) {
      if (!s.endsWith(']')) fail(line, 'did not find expected node content');
      const inside = s.slice(1, -1).trim();
      return inside === '' ? [] : flowParts(inside, line).map((p) => inlineValue(p, line));
    }
    if (s.startsWith('{')) {
      if (!s.endsWith('}')) fail(line, 'did not find expected node content');
      const inside = s.slice(1, -1).trim();
      const out = new Map();
      if (inside !== '') {
        for (const part of flowParts(inside, line)) {
          const entry = splitEntry(part);
          if (entry === null) fail(line, 'did not find expected node content');
          setKey(out, keyOf(entry.keyText, line), inlineValue(entry.rest, line), line);
        }
      }
      return out;
    }
    if (s.startsWith('"')) return doubleQuoted(s, line);
    if (s.startsWith("'")) return singleQuoted(s, line);
    const comment = s.indexOf(' #');
    if (comment >= 0) s = s.slice(0, comment).trimEnd();
    if (/^[[\]{},&*!|>'"%@`]/.test(s)) fail(line, 'found character that cannot start any token');
    return typedScalar(s, line);
  }

  function keyOf(keyText, line) {
    const k = inlineValue(keyText, line);
    if (k !== null && typeof k === 'object' && !(k instanceof Map) && !Array.isArray(k) && 'yamlNumber' in k) return k;
    if (typeof k === 'string' || typeof k === 'boolean' || k === null) return k;
    fail(line, 'mapping key must be a scalar');
  }

  function setKey(map, key, value, line) {
    const id = key !== null && typeof key === 'object' ? `n:${key.yamlNumber}` : `${typeof key}:${String(key)}`;
    if (map.has(id)) fail(line, `mapping key ${JSON.stringify(String(key?.yamlNumber ?? key))} already defined`);
    map.set(id, [key, value]);
  }

  // A literal (`|`) or folded (`>`) block scalar under a key at `parentIndent`.
  function blockScalar(header, parentIndent, line) {
    const m = /^([|>])([+-]?)([0-9]?)\s*(#.*)?$/.exec(header);
    if (m === null) fail(line, 'did not find expected node content');
    const [, style, chomp, digit] = m;
    const collected = [];
    let blockIndent = digit === '' ? null : parentIndent + Number(digit);
    while (pos < lines.length) {
      const l = lines[pos];
      if (l.text.trim() === '') { collected.push(''); pos++; continue; }
      if (blockIndent === null) {
        if (l.indent <= parentIndent) break;
        blockIndent = l.indent;
      }
      if (l.indent < blockIndent) break;
      collected.push(l.text.slice(blockIndent));
      pos++;
    }
    while (collected.length > 0 && collected[collected.length - 1] === '') collected.pop();
    let body;
    if (style === '|') body = collected.join('\n');
    else {
      body = '';
      collected.forEach((l, i) => {
        if (i === 0) body = l;
        else if (l === '' || collected[i - 1] === '') body += `\n${l}`;
        else body += ` ${l}`;
      });
    }
    if (chomp === '-') return body;
    if (chomp === '+') return `${body}\n`;
    return body === '' ? '' : `${body}\n`;
  }

  // The value of a mapping entry whose rest is `rest`, the entry at `indent`; nested blocks follow on later lines.
  function entryValue(rest, indent, line) {
    if (/^[|>]/.test(rest)) return blockScalar(rest, indent, line);
    const anchorOnly = /^&([^\s[\]{},]+)$/.exec(rest.trim()) ?? /^!\S+$/.exec(rest.trim());
    if (anchorOnly !== null) {
      const value = entryValue('', indent, line);
      if (anchorOnly[1] !== undefined) anchors.set(anchorOnly[1], value);
      return value;
    }
    if (rest !== '') {
      const value = inlineValue(rest, line);
      // A plain scalar may continue on more-indented lines, folded with single spaces.
      if (typeof value === 'string' && !/^["'[{*&!]/.test(rest)) {
        let text = value;
        for (;;) {
          const p = peek();
          if (p === null || p.line.indent <= indent) break;
          take();
          text += ` ${p.line.content.trim()}`;
        }
        return text;
      }
      return value;
    }
    const p = peek();
    if (p === null || p.line.indent < indent) return null;
    if (p.line.indent === indent && !p.line.content.startsWith('-')) return null;
    if (p.line.indent === indent && p.line.content.startsWith('-')) return sequence(indent);
    return block(p.line.indent);
  }

  function mapping(indent, first = null) {
    const out = new Map();
    let pending = first;
    for (;;) {
      let line;
      let entry;
      if (pending !== null) {
        ({ line, entry } = pending);
        pending = null;
      } else {
        const p = peek();
        if (p === null || p.line.indent !== indent) break;
        entry = splitEntry(p.line.content);
        if (entry === null) break;
        line = take();
      }
      const value = entryValue(entry.rest, indent, line);
      if (entry.keyText === '<<' && value instanceof Map) {
        for (const [id, pair] of value) if (!out.has(id)) out.set(id, pair);
      } else {
        setKey(out, keyOf(entry.keyText, line), value, line);
      }
    }
    return out;
  }

  function sequence(indent) {
    const out = [];
    for (;;) {
      const p = peek();
      if (p === null || p.line.indent !== indent || !(p.line.content === '-' || p.line.content.startsWith('- '))) break;
      const line = take();
      const rest = line.content.slice(1).replace(/^ /, '');
      const itemIndent = indent + (line.content.length - rest.length);
      if (rest === '') {
        const q = peek();
        out.push(q !== null && q.line.indent > indent ? block(q.line.indent) : null);
        continue;
      }
      const entry = splitEntry(rest);
      if (entry !== null) {
        out.push(mapping(itemIndent, { line, entry }));
      } else if (rest === '-' || rest.startsWith('- ')) {
        fail(line, 'did not find expected node content');
      } else {
        out.push(entryValue(rest, indent, line));
      }
    }
    return out;
  }

  function block(indent) {
    const p = peek();
    if (p === null) return null;
    const { line } = p;
    if (line.content === '-' || line.content.startsWith('- ')) return sequence(indent);
    if (splitEntry(line.content) !== null) return mapping(indent);
    take();
    return entryValue(line.content, indent - 1, line);
  }

  const first = peek();
  if (first === null) return null;
  const value = block(first.line.indent);
  const rest = peek();
  if (rest !== null) fail(rest.line, 'did not find expected <document start>');
  return value;
}

/** A parsed YAML mapping (a Map of id -> [key, value]) as [key, value] pairs, in written order. */
export const yamlPairs = (map) => [...map.values()];

/** Whether a parsed YAML value is a mapping. */
export const isYamlMap = (v) => v instanceof Map;
