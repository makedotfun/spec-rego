// The YAML scanner: text to tokens, with libyaml's simple keys and indentation (scannerc.go of go.yaml.in/yaml/v3
// v3.0.6; MIT and Apache-2.0, Copyright (c) 2006-2010 Kirill Simonov, (c) 2011-2019 Canonical Ltd). Comments are
// skipped, not kept: nothing here reads them. The v3 scanner keeps two tokens of lookahead, so does this one: a
// scanner error up to two tokens past what the parser has taken surfaces, as it does in the library.

import { fail, isBlank, isBlankZ, isBreak, isZ, readInput } from './yaml-reader.js';
import { KeyTracker } from './yaml-keys.js';
import { scanBlockScalar, scanFlowScalar, scanPlainScalar } from './yaml-scalars.js';
import { scanAnchor, scanDirective, scanTag } from './yaml-tags.js';

const INDICATORS = new Set('-?:,[]{}#&*!|>\'"%@`'.split('').map((c) => c.codePointAt(0)));
const text = (cps) => String.fromCodePoint(...cps);

const FLOW_TOKENS = new Map([
  [0x5b, ['fetchFlowStart', 'flow-sequence-start']], [0x7b, ['fetchFlowStart', 'flow-mapping-start']],
  [0x5d, ['fetchFlowEnd', 'flow-sequence-end']], [0x7d, ['fetchFlowEnd', 'flow-mapping-end']],
  [0x2c, ['fetchSimple', 'flow-entry', true]],
]);

export class Scanner extends KeyTracker {
  constructor(input) {
    super();
    this.b = readInput(input);
    this.pos = 0;
    this.line = 0;
    this.col = 0;
    this.tokens = [];
    this.head = 0;
    this.parsed = 0;
    this.indent = -1;
    this.indents = [];
    this.flowLevel = 0;
    this.keys = [{ possible: false, required: false, number: 0, line: 0, index: 0 }];
    this.keyAllowed = true;
    this.started = false;
    this.ended = false;
  }

  get simpleKeyAllowed() {
    return this.keyAllowed;
  }

  set simpleKeyAllowed(v) {
    this.keyAllowed = v;
  }

  skip() {
    this.pos += 1;
    this.col += 1;
  }

  skipLine() {
    const { b } = this;
    if (b[this.pos] === 0xd && b[this.pos + 1] === 0xa) this.pos += 2;
    else if (isBreak(b, this.pos)) this.pos += 1;
    else return;
    this.col = 0;
    this.line += 1;
  }

  // The line break at the cursor, normalised (CR, LF and NEL read as LF; LS and PS as themselves); [] at none.
  readLine() {
    const c = this.b[this.pos];
    if (!isBreak(this.b, this.pos)) return [];
    this.skipLine();
    return c === 0x2028 || c === 0x2029 ? [c] : [0xa];
  }

  push(type, extra = {}) {
    this.tokens.push({ type, ...extra });
  }

  /** The next token, without taking it. */
  peek(n = 0) {
    this.fetchMore();
    while (this.tokens.length - this.head <= n && !this.ended) this.fetchNext();
    return this.tokens[this.head + n];
  }

  /** Takes the next token. */
  take() {
    const token = this.peek();
    if (token.type !== 'stream-end') {
      this.head += 1;
      this.parsed += 1;
    }
    return token;
  }

  fetchMore() {
    for (;;) {
      if (this.head < this.tokens.length - 2) {
        const key = this.keys.find((k) => k.possible && k.number === this.parsed);
        if (key === undefined || !this.keyValid(key)) break;
      }
      if (this.ended) break;
      this.fetchNext();
    }
  }

  // Skips blanks, comments and line breaks to the next token.
  toNextToken() {
    const { b } = this;
    for (;;) {
      if (this.col === 0 && b[this.pos] === 0xfeff) this.skip();
      while (b[this.pos] === 0x20 || ((this.flowLevel > 0 || !this.keyAllowed) && b[this.pos] === 0x9)) this.skip();
      if (b[this.pos] === 0x23) while (!isBreak(b, this.pos) && !isZ(b, this.pos)) this.skip();
      if (!isBreak(b, this.pos)) break;
      this.skipLine();
      if (this.flowLevel === 0) this.keyAllowed = true;
    }
  }

  isDocumentIndicator(c) {
    const { b, pos } = this;
    return this.col === 0 && b[pos] === c && b[pos + 1] === c && b[pos + 2] === c && isBlankZ(b, pos + 3);
  }

  fetchNext() {
    if (!this.started) {
      this.started = true;
      this.push('stream-start');
      return;
    }
    const { b } = this;
    this.toNextToken();
    this.unrollIndent(this.col);
    const c = b[this.pos];
    if (isZ(b, this.pos)) this.fetchStreamEnd();
    else if (this.col === 0 && c === 0x25) this.fetchDirective();
    else if (this.isDocumentIndicator(0x2d)) this.fetchDocumentIndicator('document-start');
    else if (this.isDocumentIndicator(0x2e)) this.fetchDocumentIndicator('document-end');
    else this.fetchIndicator(c);
  }

  fetchStreamEnd() {
    if (this.col !== 0) {
      this.col = 0;
      this.line += 1;
    }
    this.unrollIndent(-1);
    this.removeSimpleKey();
    this.keyAllowed = false;
    this.push('stream-end');
    this.ended = true;
  }

  fetchDirective() {
    this.unrollIndent(-1);
    this.removeSimpleKey();
    this.keyAllowed = false;
    this.push('directive', scanDirective(this));
  }

  fetchDocumentIndicator(type) {
    this.unrollIndent(-1);
    this.removeSimpleKey();
    this.keyAllowed = false;
    this.skip();
    this.skip();
    this.skip();
    this.push(type);
  }

  fetchIndicator(c) {
    const next = isBlankZ(this.b, this.pos + 1);
    if (this.fetchStructure(c, next) || this.fetchNodeStart(c, next)) return;
    fail('found character that cannot start any token');
  }

  // The flow brackets, the comma, a block entry, a key and a value indicator; false for any other character.
  fetchStructure(c, next) {
    const flow = FLOW_TOKENS.get(c);
    if (flow !== undefined) this[flow[0]](flow[1], flow[2]);
    else if (c === 0x2d && next) this.fetchBlockEntry();
    else if (c === 0x3f && (this.flowLevel > 0 || next)) this.fetchKey();
    else if (c === 0x3a && (this.flowLevel > 0 || next)) this.fetchValue();
    else return false;
    return true;
  }

  // An alias, anchor, tag or scalar; false for a character that starts none.
  fetchNodeStart(c, next) {
    const { b, pos } = this;
    if (c === 0x2a || c === 0x26) this.fetchNode(c === 0x2a ? 'alias' : 'anchor', () => ({ value: scanAnchor(this) }));
    else if (c === 0x21) this.fetchNode('tag', () => scanTag(this));
    else if ((c === 0x7c || c === 0x3e) && this.flowLevel === 0) this.fetchBlockScalar(c === 0x7c);
    else if (c === 0x27 || c === 0x22) this.fetchScalar(() => scanFlowScalar(this, c === 0x27));
    else if (this.startsPlain(c, next, b, pos)) this.fetchScalar(() => scanPlainScalar(this));
    else return false;
    return true;
  }

  startsPlain(c, next, b, pos) {
    if (!INDICATORS.has(c) && !isBlankZ(b, pos)) return true;
    return (c === 0x2d && !isBlank(b, pos + 1)) || (this.flowLevel === 0 && (c === 0x3f || c === 0x3a) && !next);
  }

  fetchFlowStart(type) {
    this.saveSimpleKey();
    this.increaseFlowLevel();
    this.keyAllowed = true;
    this.skip();
    this.push(type);
  }

  fetchFlowEnd(type) {
    this.removeSimpleKey();
    this.decreaseFlowLevel();
    this.keyAllowed = false;
    this.skip();
    this.push(type);
  }

  fetchSimple(type, allowed) {
    this.removeSimpleKey();
    this.keyAllowed = allowed;
    this.skip();
    this.push(type);
  }

  fetchBlockEntry() {
    if (this.flowLevel === 0) {
      if (!this.keyAllowed) fail('block sequence entries are not allowed in this context');
      this.rollIndent(this.col, -1, 'block-sequence-start');
    }
    this.fetchSimple('block-entry', true);
  }

  fetchKey() {
    if (this.flowLevel === 0) {
      if (!this.keyAllowed) fail('mapping keys are not allowed in this context');
      this.rollIndent(this.col, -1, 'block-mapping-start');
    }
    this.fetchSimple('key', this.flowLevel === 0);
  }

  fetchValue() {
    const key = this.keys[this.keys.length - 1];
    if (this.keyValid(key)) {
      const at = key.number - this.parsed + this.head;
      this.tokens.splice(at, 0, { type: 'key' });
      this.rollIndent(key.column, key.number, 'block-mapping-start');
      key.possible = false;
      this.keyAllowed = false;
    } else {
      if (this.flowLevel === 0) {
        if (!this.keyAllowed) fail('mapping values are not allowed in this context');
        this.rollIndent(this.col, -1, 'block-mapping-start');
      }
      this.keyAllowed = this.flowLevel === 0;
    }
    this.skip();
    this.push('value');
  }

  fetchNode(type, scan) {
    this.saveSimpleKey();
    this.keyAllowed = false;
    this.push(type, scan());
  }

  fetchBlockScalar(literal) {
    this.removeSimpleKey();
    this.keyAllowed = true;
    const s = scanBlockScalar(this, literal);
    this.push('scalar', { value: text(s.value), style: s.style });
  }

  fetchScalar(scan) {
    this.saveSimpleKey();
    this.keyAllowed = false;
    const s = scan();
    this.push('scalar', { value: text(s.value), style: s.style });
  }
}
