// L095-annotations: the YAML of a METADATA block, the subset OPA's annotation
// documents use: maps and lists by indentation, flow maps and lists, quoted and
// plain scalars, block scalars. Anything it cannot read is an error string.

function stripComment(text) {
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote === '"' && c === '\\') i++;
    else if (quote !== null && c === quote) quote = null;
    else if (quote === null && (c === '"' || c === "'")) quote = c;
    else if (quote === null && c === '#' && (i === 0 || text[i - 1] === ' ')) return text.slice(0, i).trimEnd();
  }
  return text;
}

function unquote(text) {
  if (text.length >= 2 && text[0] === '"' && text.at(-1) === '"') {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }
  if (text.length >= 2 && text[0] === "'" && text.at(-1) === "'") return text.slice(1, -1).replaceAll("''", "'");
  return undefined;
}

/** A YAML plain scalar as a JS value: null, a boolean, a number or a string. */
export function scalarOf(text) {
  const t = text.trim();
  const quoted = unquote(t);
  if (quoted !== undefined) return quoted;
  if (t === '' || t === '~' || /^(null|Null|NULL)$/.test(t)) return null;
  if (/^(true|True|TRUE)$/.test(t)) return true;
  if (/^(false|False|FALSE)$/.test(t)) return false;
  if (/^-?(0|[1-9][0-9_]*)$/.test(t)) return Number(t.replaceAll('_', ''));
  if (/^-?[0-9][0-9_]*(\.[0-9_]*)?([eE][-+]?[0-9]+)?$/.test(t) && /[.eE]/.test(t)) return Number(t.replaceAll('_', ''));
  if (/^0x[0-9a-fA-F_]+$/.test(t)) return Number.parseInt(t.replaceAll('_', ''), 16);
  if (/^0o[0-7_]+$/.test(t)) return Number.parseInt(t.slice(2).replaceAll('_', ''), 8);
  return t;
}

// Splits a flow body on its top-level commas.
function flowParts(text) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote === '"' && c === '\\') i++;
    else if (quote !== null && c === quote) quote = null;
    else if (quote === null && (c === '"' || c === "'")) quote = c;
    else if (quote === null && '[{'.includes(c)) depth++;
    else if (quote === null && ']}'.includes(c)) depth--;
    else if (quote === null && depth === 0 && c === ',') {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((p) => p.trim()).filter((p) => p !== '');
}

// The index of the top-level ':' of a `key: value` text, or -1. A plain scalar
// may hold ':' when no space follows it (a URL, a schema ref).
function colonOf(text) {
  let depth = 0;
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote === '"' && c === '\\') i++;
    else if (quote !== null && c === quote) quote = null;
    else if (quote === null && (c === '"' || c === "'") && i === 0) quote = c;
    else if (quote === null && '[{'.includes(c)) depth++;
    else if (quote === null && ']}'.includes(c)) depth--;
    else if (quote === null && depth === 0 && c === ':' && (i + 1 === text.length || text[i + 1] === ' ')) return i;
  }
  return -1;
}

function flowValue(text, errors) {
  const t = text.trim();
  if (t.startsWith('[') && t.endsWith(']')) return flowParts(t.slice(1, -1)).map((p) => flowValue(p, errors));
  if (t.startsWith('{') && t.endsWith('}')) {
    const out = {};
    for (const part of flowParts(t.slice(1, -1))) {
      const at = colonOf(part);
      if (at < 0) errors.push(`yaml: could not find expected ':' in ${part}`);
      else out[String(scalarOf(part.slice(0, at)))] = flowValue(part.slice(at + 1), errors);
    }
    return out;
  }
  if (/^[[{]/.test(t)) errors.push(`yaml: did not find expected ',' or ']' in ${t}`);
  const value = scalarOf(t);
  if (value === null && t.startsWith('"')) errors.push(`yaml: invalid quoted string ${t}`);
  return value;
}

class Lines {
  constructor(raw) {
    this.rows = [];
    for (const line of raw) {
      const text = stripComment(line.replace(/\t/g, '  '));
      if (text.trim() === '' || text.trim() === '---' || text.trim() === '...') continue;
      const indent = text.length - text.trimStart().length;
      this.rows.push({ indent, text: text.trim() });
    }
    this.i = 0;
  }

  peek() {
    return this.rows[this.i];
  }
}

function blockScalar(lines, indent, folded) {
  const parts = [];
  while (lines.peek() && lines.peek().indent > indent) parts.push(lines.rows[lines.i++].text);
  return folded ? parts.join(' ') : parts.join('\n');
}

function block(lines, indent, errors) {
  const first = lines.peek();
  if (!first || first.indent < indent) return null;
  if (first.indent === indent && (first.text === '-' || first.text.startsWith('- '))) return list(lines, indent, errors);
  if (colonOf(first.text) >= 0 && first.indent === indent) return map(lines, indent, errors);
  lines.i++;
  return flowValue(first.text, errors);
}

function list(lines, indent, errors) {
  const out = [];
  while (lines.peek() && lines.peek().indent === indent && (lines.peek().text === '-' || lines.peek().text.startsWith('- '))) {
    const rest = lines.peek().text.slice(1).trim();
    if (rest === '') {
      lines.i++;
      out.push(block(lines, (lines.peek()?.indent ?? indent + 1), errors));
    } else if (colonOf(rest) >= 0 && !rest.startsWith('{') && !rest.startsWith('[')) {
      lines.rows[lines.i] = { indent: indent + 2, text: rest };
      out.push(map(lines, indent + 2, errors));
    } else {
      lines.i++;
      out.push(flowValue(rest, errors));
    }
  }
  return out;
}

function map(lines, indent, errors) {
  const out = {};
  while (lines.peek() && lines.peek().indent === indent && colonOf(lines.peek().text) >= 0) {
    const { text } = lines.rows[lines.i++];
    const at = colonOf(text);
    const key = String(scalarOf(text.slice(0, at)));
    const rest = text.slice(at + 1).trim();
    if (Object.hasOwn(out, key)) errors.push(`yaml: mapping key "${key}" already defined`);
    if (rest === '|' || rest === '>' || rest === '|-' || rest === '>-') out[key] = blockScalar(lines, indent, rest.startsWith('>'));
    else if (rest !== '') out[key] = flowValue(rest, errors);
    else if (lines.peek() && lines.peek().indent > indent) out[key] = block(lines, lines.peek().indent, errors);
    else if (lines.peek() && lines.peek().indent === indent && lines.peek().text.startsWith('- ')) {
      out[key] = list(lines, indent, errors);
    } else out[key] = null;
  }
  return out;
}

/**
 * The YAML document of `raw` (its lines, comment markers stripped), as a JS
 * value; each thing it cannot read is pushed to `errors` as a message.
 */
export function parseYaml(raw, errors) {
  const lines = new Lines(raw);
  if (lines.rows.length === 0) return null;
  const value = block(lines, lines.rows[0].indent, errors);
  if (lines.i < lines.rows.length) errors.push(`yaml: did not find expected key at "${lines.rows[lines.i].text}"`);
  return value;
}
