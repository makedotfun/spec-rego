// L095-annotations: the block structure of a METADATA block's YAML: mappings, sequences and scalars by
// indentation, over the flow reader of yaml-flow.js. See that file for the value shapes.

import { Flow, YamlError, fail, keyColon, plainValue, put } from './yaml-flow.js';

export { YamlError };

// The lines of the document, each {raw, indent, text} with text past its indent; a tab in the indent is an error
// where the line carries content.
function linesOf(source) {
  return source.split('\n').map((raw) => {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const indent = line.length - line.trimStart().length;
    return { raw: line, indent, text: line.slice(indent) };
  });
}

const isBlank = (line) => line.text === '' || line.text.startsWith('#');

class Block {
  constructor(source) {
    this.lines = linesOf(source);
    this.i = 0;
    this.anchors = new Map();
  }

  // The next content line, blank and comment lines skipped, or null at the end (a '...' line ends the document).
  peek() {
    let j = this.i;
    while (j < this.lines.length && isBlank(this.lines[j])) j++;
    if (j >= this.lines.length) return null;
    const line = this.lines[j];
    if (line.text === '...' || line.text.startsWith('... ')) return null;
    if (line.raw.slice(0, line.indent).includes('\t')) fail('found character tab that cannot start any token');
    return { ...line, at: j };
  }

  take() {
    const line = this.peek();
    this.i = line.at + 1;
    return line;
  }

  // The whole document: directives and a '---' line first, then one node; content after it is an error.
  document() {
    let line = this.peek();
    while (line !== null && line.text.startsWith('%')) {
      this.take();
      line = this.peek();
    }
    if (line !== null && (line.text === '---' || line.text.startsWith('--- '))) {
      this.take();
      if (line.text.length > 3) {
        this.lines.splice(this.i, 0, { raw: line.text.slice(4), indent: 0, text: line.text.slice(4) });
      }
    }
    const value = this.node(0);
    const rest = this.peek();
    if (rest !== null && rest.text !== '---' && !rest.text.startsWith('--- ')) fail('did not find expected node content');
    return value;
  }

  // A node whose lines indent at least `minIndent`; null when the next line is shallower or none is left.
  node(minIndent) {
    const line = this.peek();
    if (line === null || line.indent < minIndent) return null;
    if (line.text === '-' || line.text.startsWith('- ')) return this.sequence(line.indent);
    if (line.text.startsWith('? ') || line.text === '?') return this.mapping(line.indent);
    if (keyColon(line.text) >= 0 && !'[{'.includes(line.text[0])) return this.mapping(line.indent);
    return this.scalar(line);
  }

  sequence(indent) {
    const out = [];
    for (;;) {
      const line = this.peek();
      if (line === null || line.indent !== indent || !(line.text === '-' || line.text.startsWith('- '))) return out;
      this.take();
      const rest = line.text.slice(1).trimStart();
      const col = indent + (line.text.length - rest.length);
      if (rest === '' || rest.startsWith('#')) out.push(this.node(indent + 1));
      else {
        this.lines.splice(this.i, 0, { raw: ' '.repeat(col) + rest, indent: col, text: rest });
        out.push(this.node(col));
      }
    }
  }

  mapping(indent) {
    const out = new Map();
    for (;;) {
      const line = this.peek();
      if (line === null || line.indent !== indent) return out;
      if (line.text === '-' || line.text.startsWith('- ')) return out;
      this.take();
      let keyText = line.text;
      let valueText = null;
      if (keyText.startsWith('? ') || keyText === '?') {
        keyText = keyText.slice(1).trim();
        const next = this.peek();
        if (next !== null && next.indent === indent && (next.text.startsWith(': ') || next.text === ':')) {
          this.take();
          valueText = next.text.slice(1).trim();
        }
      } else {
        const colon = keyColon(line.text);
        if (colon < 0) fail('could not find expected colon');
        keyText = line.text.slice(0, colon).trim();
        valueText = line.text.slice(colon + 1).trim();
      }
      const key = keyText === '' ? null : this.inline(keyText);
      const val = valueText === null || valueText === '' || valueText.startsWith('#')
        ? this.node(indent + 1)
        : this.inlineOrBlock(valueText, indent);
      put(out, key, val, this.anchors);
    }
  }

  // A value written on its key's line: a block scalar, a flow value, a quoted scalar, or a plain scalar that may
  // continue on deeper lines.
  inlineOrBlock(text, indent) {
    const anchor = /^&([^\s[\]{},]+)\s+/.exec(text);
    if (anchor !== null) {
      const val = this.inlineOrBlock(text.slice(anchor[0].length), indent);
      this.anchors.set(anchor[1], val);
      return val;
    }
    if (/^[|>][+-]?[0-9]?\s*(#.*)?$/.test(text) || /^[|>][0-9][+-]?\s*(#.*)?$/.test(text)) return this.blockScalar(text, indent);
    if ('[{*&!'.includes(text[0])) return this.inline(text, indent);
    if (text[0] === '"' || text[0] === "'") return this.quotedBlock(text, indent);
    return plainValue(this.plainBlock(text, indent));
  }

  inline(text, indent = -1) {
    let body = text;
    for (;;) {
      try {
        const flow = new Flow(body, this.anchors);
        const value = flow.value();
        const rest = flow.peek();
        if (rest !== '' && rest !== '#') fail('did not find expected node content');
        return value;
      } catch (err) {
        const next = this.peek();
        if (!(err instanceof YamlError) || next === null || next.indent <= indent) throw err;
        this.take();
        body += `\n${next.raw.trim()}`;
      }
    }
  }

  // A scalar standing alone on its line, at the line's indent.
  scalar(line) {
    this.take();
    return this.inlineOrBlock(line.text, line.indent - 1);
  }

  // A quoted scalar, continued over deeper lines with YAML's folding when its quote does not close on the line.
  quotedBlock(text, indent) {
    let body = text;
    for (;;) {
      try {
        const flow = new Flow(body, this.anchors);
        const value = flow.quoted();
        const rest = flow.peek();
        if (rest !== '' && rest !== '#') fail('did not find expected node content');
        return value;
      } catch (err) {
        const next = this.peek();
        if (!(err instanceof YamlError) || next === null || next.indent <= indent) throw err;
        this.take();
        body += `\n${next.text}`;
      }
    }
  }

  // A plain scalar's text: its line (a trailing comment cut) and deeper continuation lines folded with spaces,
  // blank lines becoming newlines. A continuation holding ': ' is the error Go reports.
  plainBlock(text, indent) {
    let out = cutComment(text).trim();
    let blanks = 0;
    for (;;) {
      let j = this.i;
      while (j < this.lines.length && this.lines[j].text === '') {
        blanks++;
        j++;
      }
      const next = j < this.lines.length ? this.lines[j] : null;
      if (next === null || isBlank(next) || next.indent <= indent) return out;
      if (keyColon(next.text) >= 0 && next.indent > indent && blanks === 0 && out !== '') {
        // A deeper 'key: value' after a plain scalar is a mapping value where none belongs, unless the scalar
        // is a key's plain value continuing: Go refuses it either way once a colon-space appears.
        fail('mapping values are not allowed in this context');
      }
      this.i = j + 1;
      out += (blanks > 0 ? '\n'.repeat(blanks) : ' ') + cutComment(next.text).trim();
      blanks = 0;
    }
  }

  // A literal (|) or folded (>) block scalar under a key at `indent`, with its chomping and indent indicators.
  blockScalar(header, indent) {
    const folded = header[0] === '>';
    const chomp = header.includes('-') ? 'strip' : header.includes('+') ? 'keep' : 'clip';
    const digit = /[0-9]/.exec(header);
    const rows = [];
    let blockIndent = digit === null ? null : indent + Number(digit[0]);
    for (let j = this.i; j < this.lines.length; j++) {
      const line = this.lines[j];
      if (line.text === '') {
        rows.push('');
        continue;
      }
      if (blockIndent === null) {
        if (line.indent <= indent) break;
        blockIndent = line.indent;
      }
      if (line.indent < blockIndent) break;
      rows.push(line.raw.slice(blockIndent));
      this.i = j + 1;
    }
    while (rows.length > 0 && rows.at(-1) === '' && this.i < this.lines.length) rows.pop();
    let body = folded ? foldRows(rows) : rows.join('\n');
    if (rows.length > 0) body += '\n';
    if (chomp === 'strip') body = body.replace(/\n+$/, '');
    else if (chomp === 'clip') body = body.replace(/\n+$/, '\n');
    return body;
  }
}

function foldRows(rows) {
  let out = '';
  rows.forEach((row, i) => {
    if (i === 0) out = row;
    else if (row === '' || rows[i - 1] === '' || row.startsWith(' ') || rows[i - 1].startsWith(' ')) out += `\n${row}`;
    else out += ` ${row}`;
  });
  return out;
}

function cutComment(text) {
  const at = text.indexOf(' #');
  return at < 0 ? text : text.slice(0, at);
}

/** The YAML document `source` as a value (a Map, an Array, a scalar or null); throws YamlError as Go's parser would. */
export function parseYaml(source) {
  if (source.trim() === '') fail('expected METADATA block, found whitespace');
  return new Block(source).document();
}
