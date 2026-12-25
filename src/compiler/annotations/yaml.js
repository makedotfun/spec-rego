// A small YAML reader for the comment text of a METADATA block (L095-annotations). It reads the subset OPA's
// annotations use: block mappings, block sequences (including `- key: value` items), plain and quoted scalars,
// booleans, null, numbers, and simple inline flow arrays/objects. The block's lines arrive already stripped of the
// leading `#` and one following space, so indentation is as written in the comments.

function indentOf(text) {
  let n = 0;
  while (n < text.length && text[n] === ' ') n += 1;
  return n;
}

const isSeqLine = (text) => text === '-' || text.startsWith('- ');

function splitEntry(text) {
  let quoted = false;
  let quote = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === quote) quoted = false;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quoted = true;
      quote = ch;
      continue;
    }
    if (ch === ':' && (i + 1 === text.length || text[i + 1] === ' ' || text[i + 1] === '\t')) {
      const key = unquote(text.slice(0, i).trim());
      const rest = text.slice(i + 1).trim();
      return { key, rest };
    }
  }
  return null;
}

function unquote(s) {
  if (s.length >= 2 && ((s[0] === '"' && s[s.length - 1] === '"') || (s[0] === "'" && s[s.length - 1] === "'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function splitFlow(text) {
  const inner = text.slice(1, -1).trim();
  if (inner === '') return [];
  const parts = [];
  let cur = '';
  let depth = 0;
  let quoted = false;
  let quote = '';
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (quoted) {
      cur += ch;
      if (ch === quote) quoted = false;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quoted = true;
      quote = ch;
      cur += ch;
    } else if (ch === '[' || ch === '{') {
      depth += 1;
      cur += ch;
    } else if (ch === ']' || ch === '}') {
      depth -= 1;
      cur += ch;
    } else if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim() !== '') parts.push(cur.trim());
  return parts;
}

function parseScalar(raw) {
  const s = raw.trim();
  if (s === '') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null' || s === '~') return null;
  if ((s[0] === '"' && s[s.length - 1] === '"') || (s[0] === "'" && s[s.length - 1] === "'")) {
    return unquote(s);
  }
  if (/^-?[0-9]+$/.test(s)) return Number(s);
  if (/^-?[0-9]+\.[0-9]+$/.test(s)) return Number(s);
  if (s[0] === '[' && s[s.length - 1] === ']') {
    try {
      return JSON.parse(s);
    } catch {
      return splitFlow(s).map((part) => parseScalar(part));
    }
  }
  if (s[0] === '{' && s[s.length - 1] === '}') {
    try {
      return JSON.parse(s);
    } catch {
      const obj = {};
      for (const part of splitFlow(s)) {
        const entry = splitEntry(part);
        if (entry !== null) obj[entry.key] = parseScalar(entry.rest);
      }
      return obj;
    }
  }
  return s;
}

/** Parse the METADATA block's comment lines (without the `# METADATA` marker) into a plain object. */
export function parseAnnotationYaml(contents) {
  const lines = [];
  for (const raw of contents) {
    const text = raw.replace(/\r$/, '');
    if (text.trim() === '') continue;
    const trimmed = text.trim();
    if (trimmed.startsWith('#')) continue;
    lines.push({ indent: indentOf(text), text: trimmed });
  }
  let i = 0;
  const atEnd = () => i >= lines.length;
  const current = () => lines[i];

  function parseMapInto(obj, indent) {
    while (!atEnd()) {
      const ln = current();
      if (ln.indent < indent) break;
      if (ln.indent > indent) break;
      if (isSeqLine(ln.text)) break;
      const entry = splitEntry(ln.text);
      if (entry === null) break;
      i += 1;
      if (entry.rest === '') {
        if (!atEnd()) {
          const next = current();
          if (next.indent > indent) {
            obj[entry.key] = parseBlock(next.indent);
            continue;
          }
          if (next.indent === indent && isSeqLine(next.text)) {
            obj[entry.key] = parseSeq(indent);
            continue;
          }
        }
        obj[entry.key] = null;
      } else {
        obj[entry.key] = parseScalar(entry.rest);
      }
    }
    return obj;
  }

  function parseSeq(indent) {
    const arr = [];
    while (!atEnd()) {
      const ln = current();
      if (ln.indent !== indent || !isSeqLine(ln.text)) break;
      const rest = ln.text === '-' ? '' : ln.text.slice(2).trim();
      i += 1;
      if (rest === '') {
        if (!atEnd() && current().indent > indent) arr.push(parseBlock(current().indent));
        else arr.push(null);
        continue;
      }
      const entry = splitEntry(rest);
      if (entry !== null) {
        const obj = {};
        if (entry.rest === '') {
          if (!atEnd() && current().indent > indent + 1) obj[entry.key] = parseBlock(current().indent);
          else obj[entry.key] = null;
        } else {
          obj[entry.key] = parseScalar(entry.rest);
        }
        while (!atEnd() && current().indent > indent) {
          parseMapInto(obj, current().indent);
        }
        arr.push(obj);
      } else {
        arr.push(parseScalar(rest));
      }
    }
    return arr;
  }

  function parseBlock(indent) {
    if (atEnd()) return null;
    if (isSeqLine(current().text)) return parseSeq(current().indent);
    return parseMapInto({}, current().indent);
  }

  if (atEnd()) return {};
  const first = current();
  if (isSeqLine(first.text)) return parseSeq(first.indent);
  return parseMapInto({}, first.indent);
}
