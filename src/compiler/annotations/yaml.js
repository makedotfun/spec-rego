// A small YAML reader for METADATA blocks: block mappings and sequences, flow collections, plain,
// quoted and block scalars, anchors. Anything outside that grammar is a yaml error, as OPA's
// parser reports it (the message is its own; the code is what a case compares).

const fail = (message) => {
  throw new Error(`yaml: ${message}`);
};

function scalar(text) {
  const t = text.trim();
  if (t === '' || t === '~' || t === 'null' || t === 'Null' || t === 'NULL') return null;
  if (t === 'true' || t === 'True' || t === 'TRUE') return true;
  if (t === 'false' || t === 'False' || t === 'FALSE') return false;
  if (/^[+-]?[0-9]+$/.test(t)) return Number(t);
  if (/^[+-]?([0-9]+\.[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?$/.test(t)) return Number(t);
  if (t.startsWith('"')) {
    try {
      return JSON.parse(t);
    } catch {
      fail('found unexpected end of stream');
    }
  }
  if (t.startsWith("'")) {
    if (!t.endsWith("'") || t.length < 2) fail('found unexpected end of stream');
    return t.slice(1, -1).replace(/''/g, "'");
  }
  return t;
}

// Flow collections: {k: v, ...}, [a, b], nested, with quoted and plain scalars.
function flow(text, anchors) {
  let pos = 0;
  const skip = () => {
    while (pos < text.length && text[pos] === ' ') pos += 1;
  };
  const plain = (stops) => {
    const start = pos;
    while (pos < text.length && !stops.includes(text[pos])) pos += 1;
    return text.slice(start, pos).trim();
  };
  const value = () => {
    skip();
    const c = text[pos];
    if (c === '{') return mapping();
    if (c === '[') return sequence();
    if (c === '"' || c === "'") {
      const end = text.indexOf(c, pos + 1);
      if (end < 0) fail('found unexpected end of stream');
      const raw = text.slice(pos, end + 1);
      pos = end + 1;
      return scalar(raw);
    }
    if (c === '*') return anchors[plain(',}]')];
    if (c === '&') {
      const name = plain(' ,}]');
      const v = value();
      anchors[name.slice(1)] = v;
      return v;
    }
    const raw = plain(',}]');
    if (raw === '') fail('did not find expected node content');
    return scalar(raw);
  };
  const mapping = () => {
    const out = {};
    pos += 1;
    skip();
    if (text[pos] === '}') {
      pos += 1;
      return out;
    }
    for (;;) {
      skip();
      let key;
      if (text[pos] === '"' || text[pos] === "'") key = value();
      else key = plain(':,}');
      skip();
      if (text[pos] !== ':') fail("could not find expected ':'");
      pos += 1;
      const v = value();
      if (Object.hasOwn(out, key)) fail(`mapping key "${key}" already defined`);
      out[key] = v;
      skip();
      if (text[pos] === ',') {
        pos += 1;
        continue;
      }
      if (text[pos] === '}') {
        pos += 1;
        return out;
      }
      fail("did not find expected ',' or '}'");
    }
  };
  const sequence = () => {
    const out = [];
    pos += 1;
    skip();
    if (text[pos] === ']') {
      pos += 1;
      return out;
    }
    for (;;) {
      out.push(value());
      skip();
      if (text[pos] === ',') {
        pos += 1;
        continue;
      }
      if (text[pos] === ']') {
        pos += 1;
        return out;
      }
      fail("did not find expected ',' or ']'");
    }
  };
  const result = value();
  skip();
  if (pos < text.length) fail('did not find expected node content');
  return result;
}

function inlineValue(text, anchors) {
  const t = text.trim();
  if (t.startsWith('{') || t.startsWith('[')) return flow(t, anchors);
  if (t.startsWith('&')) {
    const space = t.indexOf(' ');
    if (space < 0) fail('did not find expected node content');
    const v = inlineValue(t.slice(space + 1), anchors);
    anchors[t.slice(1, space)] = v;
    return v;
  }
  if (t.startsWith('*')) return anchors[t.slice(1)];
  if (t.startsWith('!!')) {
    const space = t.indexOf(' ');
    return space < 0 ? null : scalar(t.slice(space + 1));
  }
  return scalar(t);
}

const KEY = /^([^:\s][^:]*?):(?:\s+(.*))?$/;

function keyOf(text) {
  if (text.startsWith('"') || text.startsWith("'")) {
    const quote = text[0];
    const end = text.indexOf(quote, 1);
    if (end > 0 && text[end + 1] === ':') {
      const rest = text.slice(end + 2).trim();
      return { key: scalar(text.slice(0, end + 1)), rest: rest === '' ? undefined : rest };
    }
    return null;
  }
  const m = KEY.exec(text);
  if (m === null || m[1].includes(' #')) return null;
  return { key: m[1].trim(), rest: m[2] };
}

// The block scalar (| or >) starting after line `i`: the following more-indented lines, joined.
function blockScalar(lines, i, indent, folded) {
  const parts = [];
  let j = i;
  while (j < lines.length && (lines[j].text === '' || lines[j].indent > indent)) {
    parts.push(lines[j].text === '' ? '' : lines[j].raw.slice(indent + 2));
    j += 1;
  }
  const body = folded ? parts.join(' ').replace(/ {2,}/g, ' ') : parts.join('\n');
  return [`${body.trim()}\n`, j];
}

function parseBlock(lines, i, indent, anchors) {
  if (i >= lines.length) return [null, i];
  const line = lines[i];
  if (line.text.startsWith('- ') || line.text === '-') return parseSeq(lines, i, indent, anchors);
  if (keyOf(line.text) !== null) return parseMap(lines, i, indent, anchors);
  if (line.text.startsWith('{') || line.text.startsWith('[')) return [flow(line.text, anchors), i + 1];
  // A lone scalar document; a second content line at this level is not valid YAML here.
  if (i + 1 < lines.length && lines[i + 1].indent >= indent) fail("could not find expected ':'");
  return [inlineValue(line.text, anchors), i + 1];
}

function nested(lines, i, indent, anchors) {
  if (i < lines.length && lines[i].indent > indent) return parseBlock(lines, i, lines[i].indent, anchors);
  if (i < lines.length && lines[i].indent === indent && (lines[i].text.startsWith('- ') || lines[i].text === '-')) {
    return parseSeq(lines, i, indent, anchors);
  }
  return [null, i];
}

function parseMap(lines, i, indent, anchors) {
  const out = {};
  let j = i;
  while (j < lines.length && lines[j].indent === indent) {
    const entry = keyOf(lines[j].text);
    if (entry === null) break;
    if (Object.hasOwn(out, entry.key)) fail(`mapping key "${entry.key}" already defined`);
    j += 1;
    if (entry.rest === undefined) {
      const [v, next] = nested(lines, j, indent, anchors);
      out[entry.key] = v;
      j = next;
    } else if (entry.rest === '|' || entry.rest === '>' || entry.rest === '|-' || entry.rest === '>-') {
      const [v, next] = blockScalar(lines, j, indent, entry.rest.startsWith('>'));
      out[entry.key] = v;
      j = next;
    } else {
      out[entry.key] = inlineValue(entry.rest, anchors);
    }
  }
  if (j === i) fail("could not find expected ':'");
  return [out, j];
}

function parseSeq(lines, i, indent, anchors) {
  const out = [];
  let j = i;
  while (j < lines.length && lines[j].indent === indent && (lines[j].text.startsWith('- ') || lines[j].text === '-')) {
    const rest = lines[j].text === '-' ? '' : lines[j].text.slice(2);
    if (rest === '') {
      const [v, next] = nested(lines, j + 1, indent, anchors);
      out.push(v);
      j = next;
    } else if (keyOf(rest) !== null) {
      // "- key: value" opens a mapping whose later keys align two columns in.
      const virtual = [{ indent: indent + 2, text: rest, raw: rest }, ...lines.slice(j + 1)];
      const [v, used] = parseMap(virtual, 0, indent + 2, anchors);
      out.push(v);
      j += used;
    } else {
      out.push(inlineValue(rest, anchors));
      j += 1;
    }
  }
  return [out, j];
}

/** parseYaml(text): the YAML document `text` (a METADATA block's lines), or a thrown yaml Error. */
export function parseYaml(text) {
  if (text.includes('\t')) fail('found character that cannot start any token');
  const lines = [];
  for (const raw of text.split('\n')) {
    const trimmed = raw.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    lines.push({ indent: raw.length - raw.trimStart().length, text: trimmed, raw });
  }
  if (lines.length === 0) return null;
  const [value, next] = parseBlock(lines, 0, lines[0].indent, {});
  if (next < lines.length) fail("could not find expected ':'");
  return value;
}
