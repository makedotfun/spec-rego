// L095-annotations: the YAML subset a METADATA block uses, as OPA's go-yaml reads it: block maps and
// sequences by indentation, flow maps and sequences, plain/single/double-quoted scalars, literal and
// folded block scalars, anchors and aliases. A syntax error is `yaml: line <n>: <why>`, go-yaml's shape.

export class YamlError extends Error {
  constructor(line, why) {
    super(`yaml: line ${line}: ${why}`);
    this.name = 'YamlError';
  }
}

const plainScalar = (s) => {
  if (s === '' || s === '~' || s === 'null' || s === 'Null' || s === 'NULL') return null;
  if (s === 'true' || s === 'True' || s === 'TRUE') return true;
  if (s === 'false' || s === 'False' || s === 'FALSE') return false;
  if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s) && /\d/.test(s)) return Number(s);
  if (/^[-+]?0x[0-9a-fA-F]+$/.test(s)) return parseInt(s, 16);
  if (/^[-+]?0o[0-7]+$/.test(s)) return parseInt(s.replace('0o', ''), 8);
  return s;
};

function unquote(s, line) {
  if (s.startsWith("'")) {
    if (!/^'(?:[^']|'')*'$/.test(s)) throw new YamlError(line, 'found unexpected end of stream');
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (s.startsWith('"')) {
    try {
      return JSON.parse(s);
    } catch {
      throw new YamlError(line, 'found unexpected end of stream');
    }
  }
  return null;
}

// A flow value: [a, b], {k: v}, quoted or plain scalar. Returns [value, rest].
function flow(s, line, anchors) {
  s = s.trimStart();
  if (s.startsWith('[') || s.startsWith('{')) {
    const close = s[0] === '[' ? ']' : '}';
    const items = [];
    let rest = s.slice(1).trimStart();
    if (rest.startsWith(close)) return [s[0] === '[' ? [] : {}, rest.slice(1)];
    for (;;) {
      if (s[0] === '{') {
        const [k, r1] = flow(rest, line, anchors);
        rest = r1.trimStart();
        if (!rest.startsWith(':')) throw new YamlError(line, `did not find expected ':'`);
        const [v, r2] = flow(rest.slice(1), line, anchors);
        items.push([String(k), v]);
        rest = r2.trimStart();
      } else {
        const [v, r] = flow(rest, line, anchors);
        items.push(v);
        rest = r.trimStart();
      }
      if (rest.startsWith(',')) {
        rest = rest.slice(1).trimStart();
        continue;
      }
      if (rest.startsWith(close)) {
        return [s[0] === '[' ? items : Object.fromEntries(items), rest.slice(1)];
      }
      throw new YamlError(line, `did not find expected ',' or '${close}'`);
    }
  }
  if (s.startsWith('*')) {
    const m = /^\*([A-Za-z0-9_-]+)/.exec(s);
    if (!m || !(m[1] in anchors)) throw new YamlError(line, 'unknown anchor');
    return [anchors[m[1]], s.slice(m[0].length)];
  }
  if (s.startsWith('&')) {
    const m = /^&([A-Za-z0-9_-]+)\s+/.exec(s);
    if (m) {
      const [v, r] = flow(s.slice(m[0].length), line, anchors);
      anchors[m[1]] = v;
      return [v, r];
    }
  }
  if (s.startsWith("'") || s.startsWith('"')) {
    const q = s[0];
    let i = 1;
    while (i < s.length && s[i] !== q) i += s[i] === '\\' && q === '"' ? 2 : 1;
    if (i >= s.length) throw new YamlError(line, 'found unexpected end of stream');
    return [unquote(s.slice(0, i + 1), line), s.slice(i + 1)];
  }
  const m = /^[^,\]}:#]+/.exec(s);
  const text = (m ? m[0] : '').trim();
  return [plainScalar(text), s.slice(m ? m[0].length : 0)];
}

const stripComment = (s) => {
  let q = null;
  for (let i = 0; i < s.length; i++) {
    if (q) {
      if (s[i] === q) q = null;
    } else if (s[i] === "'" || s[i] === '"') q = s[i];
    else if (s[i] === '#' && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i).trimEnd();
  }
  return s.trimEnd();
};

// lines: [{text, line}] with YAML indentation intact. Parses the block at minIndent.
export function parseYaml(lines) {
  const anchors = {};
  const rows = lines
    .map(({ text, line }) => ({ raw: text, text: stripComment(text), line, indent: /^ */.exec(text)[0].length }))
    .filter((r) => r.text.trim() !== '' || r.raw.trim() === '');
  let pos = 0;
  const peek = () => {
    while (pos < rows.length && rows[pos].text.trim() === '') pos++;
    return rows[pos];
  };

  function blockScalar(header, parentIndent, line) {
    const folded = header.startsWith('>');
    const chomp = header.includes('-') ? 'strip' : header.includes('+') ? 'keep' : 'clip';
    const parts = [];
    let indent = null;
    while (pos < rows.length) {
      const r = rows[pos];
      if (r.raw.trim() === '') {
        parts.push('');
        pos++;
        continue;
      }
      if (indent === null) {
        if (r.indent <= parentIndent) break;
        indent = r.indent;
      }
      if (r.indent < indent) break;
      parts.push(r.raw.slice(indent));
      pos++;
    }
    while (parts.length && parts[parts.length - 1] === '') parts.pop();
    let out = folded ? parts.join(' ').replace(/ {2,}/g, '\n') : parts.join('\n');
    if (chomp !== 'strip' && out !== '') out += '\n';
    if (parts.length === 0) return '';
    void line;
    return out;
  }

  function valueAfter(rest, indent, line) {
    rest = rest.trim();
    if (rest === '') {
      const next = peek();
      if (!next) return null;
      const seq = next.text.trimStart().startsWith('- ') || next.text.trim() === '-';
      if (next.indent > indent || (seq && next.indent >= indent)) return block(next.indent);
      return null;
    }
    if (/^[|>][+-]?\d*$/.test(rest)) return blockScalar(rest, indent, line);
    const [v, tail] = flow(rest, line, anchors);
    if (tail.trim() !== '') throw new YamlError(line, 'did not find expected comment or line break');
    return v;
  }

  function block(indent) {
    const first = peek();
    if (!first) return null;
    if (first.text.trimStart().startsWith('- ') || first.text.trim() === '-') {
      const items = [];
      for (;;) {
        const r = peek();
        if (!r || r.indent !== indent || !(r.text.trimStart().startsWith('- ') || r.text.trim() === '-')) break;
        pos++;
        const after = r.text.slice(indent + 1).trimStart();
        if (after === '') {
          const next = peek();
          items.push(next && next.indent > indent ? block(next.indent) : null);
        } else if (/^[^:\s][^:]*:(\s|$)/.test(after) && !after.startsWith('{') && !after.startsWith('[')) {
          // `- key: value` opens a map whose indent is the key's column.
          const keyIndent = indent + 2;
          rows.splice(pos, 0, { raw: ' '.repeat(keyIndent) + after, text: ' '.repeat(keyIndent) + after, line: r.line, indent: keyIndent });
          items.push(block(keyIndent));
        } else {
          items.push(valueAfter(after, indent, r.line));
        }
      }
      return items;
    }
    const map = {};
    for (;;) {
      const r = peek();
      if (!r || r.indent !== indent) break;
      const m = /^([^:\s][^:]*?):(?:\s+(.*))?$/.exec(r.text.slice(indent));
      if (!m) throw new YamlError(r.line, `could not find expected ':'`);
      pos++;
      let key = m[1].trim();
      const unq = unquote(key, r.line);
      if (unq !== null) key = unq;
      map[key] = valueAfter(m[2] ?? '', indent, r.line);
    }
    if (Object.keys(map).length === 0) {
      const r = peek();
      if (r) throw new YamlError(r.line, 'mapping values are not allowed in this context');
    }
    return map;
  }

  const first = peek();
  if (!first) return null;
  const out = block(first.indent);
  const rest = peek();
  if (rest) throw new YamlError(rest.line, 'did not find expected <document start>');
  return out;
}
