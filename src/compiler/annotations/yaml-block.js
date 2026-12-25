// L095-annotations: block scalars of a METADATA block's YAML (`|` literal, `>` folded), the content lines
// below the header. See yaml-util.js for the node shapes.

import { YamlError, indentOf } from './yaml-util.js';

// A block scalar (`|` literal, `>` folded) whose header is `text` on the current line; its content is the
// indented and blank lines below, deeper than `parentIndent`.
export function blockScalar(state, text, parentIndent) {
  const style = text[0] === '|' ? 'literal' : 'folded';
  const header = /^([|>])([+-]?)([1-9]?)([+-]?)[ \t]*(#.*)?$/.exec(text.trimEnd());
  if (header === null || (header[2] !== '' && header[4] !== '')) {
    throw new YamlError('yaml: did not find expected comment or line break');
  }
  const chomp = header[2] || header[4];
  const lines = [];
  let i = state.pos + 1;
  let blockIndent = header[3] === '' ? null : parentIndent + Number(header[3]);
  for (; i < state.lines.length; i++) {
    const line = state.lines[i];
    if (line.trim() === '') {
      lines.push('');
      continue;
    }
    const indent = indentOf(line);
    if (blockIndent === null) {
      if (indent <= parentIndent) break;
      blockIndent = indent;
    }
    if (indent < blockIndent) break;
    lines.push(line.slice(blockIndent));
  }
  state.pos = i;
  let trailingBlanks = 0;
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
    trailingBlanks += 1;
  }
  let value = '';
  if (lines.length > 0) {
    value = style === 'literal' ? `${lines.join('\n')}\n` : `${foldLines(lines)}\n`;
  }
  if (chomp === '-') value = value.replace(/\n+$/, '');
  else if (chomp === '+') value += '\n'.repeat(trailingBlanks);
  return { kind: 'scalar', value, style, tag: null };
}

// Folded block scalar lines: a break between two ordinary lines is a space; breaks around blank or
// more-indented lines stay, one fewer than the blank lines between.
function foldLines(lines) {
  let out = lines[0];
  for (let i = 1; i < lines.length; i++) {
    const prev = lines[i - 1];
    const line = lines[i];
    if (line === '') out += '\n';
    else if (prev === '') out += line;
    else if (prev.startsWith(' ') || line.startsWith(' ')) out += `\n${line}`;
    else out += ` ${line}`;
  }
  return out;
}
