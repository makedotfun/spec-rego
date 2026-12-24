// L095-annotations: the character reader under the YAML of a METADATA block. The block's YAML is what OPA v1.23.0
// hands gopkg.in/yaml.v3 (the comments after `# METADATA`, each without its `#` and one space), and this reader is
// the part of that scanner every other YAML file here shares: positions, blanks, comments and the block context's
// rule that a tab may not indent a line.

/** A YAML text yaml.v3 refuses. Its message is the scanner's or the decoder's; a case compares a parse error's code. */
export class YamlError extends Error {
  constructor(message) {
    super(`yaml: ${message}`);
    this.name = 'YamlError';
  }
}

export const isBreak = (c) => c === '\n' || c === '';
export const isBlank = (c) => c === ' ' || c === '\t';
export const isBlankz = (c) => isBlank(c) || isBreak(c);
export const FLOW_INDICATORS = ',[]{}';
export const isFlowIndicator = (c) => c !== '' && FLOW_INDICATORS.includes(c);

/** The reader of one YAML text: the position in it, the anchors met so far, and the scalar's text helpers. */
export class Reader {
  constructor(text) {
    this.text = text;
    this.pos = 0;
    this.anchors = new Map();
  }

  ch(offset = 0) {
    return this.text[this.pos + offset] ?? '';
  }

  eof() {
    return this.pos >= this.text.length;
  }

  fail(message) {
    throw new YamlError(message);
  }

  /** The 0-based column of `pos`. */
  column(pos = this.pos) {
    return pos - this.text.lastIndexOf('\n', pos - 1) - 1;
  }

  /** The 1-based line of `pos`. */
  line(pos = this.pos) {
    let n = 1;
    for (let i = this.text.indexOf('\n'); i !== -1 && i < pos; i = this.text.indexOf('\n', i + 1)) n += 1;
    return n;
  }

  /** Whether only spaces stand between the start of the line and the position. */
  atIndent() {
    const start = this.pos - this.column();
    for (let i = start; i < this.pos; i += 1) if (this.text[i] !== ' ') return false;
    return true;
  }

  /** Whether the line has `---` or `...` at the position, column 0, followed by a blank or the end. */
  atDocumentMarker() {
    if (this.column() !== 0) return false;
    const three = this.text.slice(this.pos, this.pos + 3);
    return (three === '---' || three === '...') && isBlankz(this.ch(3));
  }

  /** Whether the position ends every block collection: a document marker or a directive at column 0. */
  atDocumentBoundary() {
    return this.atDocumentMarker() || (this.column() === 0 && this.ch() === '%');
  }
}

/** Skips spaces, and tabs too unless `tabs` is false. */
export function skipInline(r, tabs = true) {
  while (r.ch() === ' ' || (tabs && r.ch() === '\t')) r.pos += 1;
}

/** Skips a comment that starts at the position, up to its line break. */
export function skipComment(r) {
  if (r.ch() !== '#') return;
  while (!isBreak(r.ch())) r.pos += 1;
}

/** Skips a line's indentation: spaces only, since a tab may not indent a line in the block context. */
function skipIndent(r) {
  while (r.ch() === ' ') r.pos += 1;
  if (r.ch() === '\t') r.fail('found character that cannot start any token');
}

/**
 * Moves to the next token of the block context: over blanks, comments, line breaks and the indentation of each new
 * line. Answers false at the end of the text.
 */
export function skipToContent(r) {
  if (r.column() === 0) skipIndent(r);
  for (;;) {
    skipInline(r);
    skipComment(r);
    if (r.ch() !== '\n') return !r.eof();
    r.pos += 1;
    skipIndent(r);
  }
}

/** After a node that ends on its line: nothing but blanks and a comment may follow it there. */
export function endOfNode(r) {
  skipInline(r);
  skipComment(r);
  if (isBreak(r.ch()) || r.atIndent()) return;
  r.fail(`line ${r.line()}: did not find expected key`);
}

/** Whether the position holds a block sequence entry, `-` and a blank. */
export const isSeqEntry = (r) => r.ch() === '-' && isBlankz(r.ch(1));

/** Whether the position holds an explicit key, `?` and a blank. */
export const isExplicitKey = (r) => r.ch() === '?' && isBlankz(r.ch(1));

/** Whether the position holds the value indicator of the block context, `:` and a blank. */
export const isValueIndicator = (r) => r.ch() === ':' && isBlankz(r.ch(1));
