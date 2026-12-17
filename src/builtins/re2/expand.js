// L073-re2: Go regexp.Expand / ReplaceAllString template expansion over a match's capture
// indices: $name, ${name}, $1 (longest name wins), $$ for a literal $, malformed $ kept raw,
// and out-of-range or unmatched references replaced with the empty string.

const NAME_CHAR = /^[\p{L}\p{N}_]$/u;

function extractName(template, at) {
  if (at >= template.length) return null;
  let i = at;
  let brace = false;
  if (template[i] === '{') {
    brace = true;
    i += 1;
  }
  const start = i;
  while (i < template.length) {
    const cp = template.codePointAt(i);
    const ch = String.fromCodePoint(cp);
    if (!NAME_CHAR.test(ch)) break;
    i += ch.length;
  }
  if (i === start) return null;
  const name = template.slice(start, i);
  if (brace) {
    if (template[i] !== '}') return null;
    i += 1;
  }
  let num = 0;
  let numeric = true;
  for (const ch of name) {
    if (ch < '0' || ch > '9' || num >= 1e8) {
      numeric = false;
      break;
    }
    num = num * 10 + (ch.charCodeAt(0) - 48);
  }
  if (name[0] === '0' && name.length > 1) numeric = false;
  return { name, num: numeric ? num : -1, end: i };
}

export function expandTemplate(names, text, indices, template) {
  let out = '';
  let i = 0;
  while (i < template.length) {
    const at = template.indexOf('$', i);
    if (at < 0) {
      out += template.slice(i);
      break;
    }
    out += template.slice(i, at);
    i = at + 1;
    if (i < template.length && template[i] === '$') {
      out += '$';
      i += 1;
      continue;
    }
    const ex = extractName(template, i);
    if (ex === null) {
      out += '$';
      continue;
    }
    i = ex.end;
    let group = ex.num;
    if (group < 0) {
      for (let g = 1; g < names.length; g += 1) {
        if (names[g] === ex.name) {
          group = g;
          break;
        }
      }
    }
    if (group >= 0 && group < indices.length && indices[group] !== undefined) {
      out += text.slice(indices[group][0], indices[group][1]);
    }
  }
  return out;
}
