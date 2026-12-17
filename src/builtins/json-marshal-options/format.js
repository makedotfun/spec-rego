// L066-json-marshal-options: Go's json.MarshalIndent layout (json v2 AppendFormat with Multiline,
// SpaceAfterColon and indentation), applied to an already compact JSON text: an empty object or
// array stays `{}` or `[]`; every member or element starts a line prefix + indent * level; a
// closing bracket starts prefix + indent * (level - 1); `:` is followed by one space.

export function formatJson(compact, prefix, indent) {
  let out = '';
  let level = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < compact.length; i += 1) {
    const ch = compact[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === '{' || ch === '[') {
      out += ch;
      const close = ch === '{' ? '}' : ']';
      if (compact[i + 1] === close) {
        out += close;
        i += 1;
      } else {
        level += 1;
        out += `\n${prefix}${indent.repeat(level)}`;
      }
    } else if (ch === '}' || ch === ']') {
      level -= 1;
      out += `\n${prefix}${indent.repeat(level)}${ch}`;
    } else if (ch === ',') {
      out += `,\n${prefix}${indent.repeat(level)}`;
    } else if (ch === ':') {
      out += ': ';
    } else out += ch;
  }
  return out;
}
