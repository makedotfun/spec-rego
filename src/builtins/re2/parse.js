// The RE2 parser of L073-re2: Go's regexp/syntax at Perl flags (what regexp.Compile parses), producing
// the AST prog.js compiles and Go's own parse errors, code and expression letter for letter.
//
// AST nodes: {op:'empty'} | {op:'lit', runes, fold} | {op:'class', cls} | {op:'assert', kind} |
// {op:'concat', subs} | {op:'alt', subs} | {op:'capture', index, sub} |
// {op:'star'|'plus'|'quest', sub, greedy} | {op:'repeat', sub, min, max, greedy, text}.
// Every node carries `h` and `rsize` (height.js): a counted repetition whose size passes 1000 is
// refused as it is parsed, and a height past 1000 after the parse itself succeeds, in Go's order.
// Group nesting is parsed with an explicit frame stack, as Go's parser does, so a pattern of ten
// thousand nested groups parses (or is refused) instead of overflowing.

import { rangeClass } from './groups.js';
import { parseClass } from './classparse.js';
import { GoParseError, fail } from './errors.js';
import { parseEscapeAtom } from './escape.js';
import { heightInfo, repeatSizeOf } from './height.js';

export { GoParseError };

const MAX_HEIGHT = 1000;
const MAX_REPEAT = 1000;
const MAX_RUNE = 0x10ffff;

const isDigit = (c) => c >= '0' && c <= '9';
const isAlnum = (c) => isDigit(c) || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_';

class Parser {
  constructor(pattern) {
    // A Go string holds no lone surrogate (OPA's decoder reads one as U+FFFD); normalize first.
    this.pattern = pattern.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD');
    this.pos = 0;
    this.numGroups = 0;
    this.groupNames = [null];
  }

  rest() {
    return this.pattern.slice(this.pos);
  }

  peek() {
    return this.pos < this.pattern.length ? this.pattern[this.pos] : '';
  }

  peekAt(n) {
    return this.pos + n < this.pattern.length ? this.pattern[this.pos + n] : '';
  }

  rune() {
    const cp = this.pattern.codePointAt(this.pos);
    const width = cp > 0xffff ? 2 : 1;
    this.pos += width;
    return { cp, text: this.pattern.slice(this.pos - width, this.pos) };
  }

  make(op, fields) {
    const n = { op, ...fields };
    const subs = fields.subs ?? (fields.sub !== undefined ? [fields.sub] : []);
    const size = repeatSizeOf(op, n, subs);
    n.rsize = Math.min(size, MAX_REPEAT + 1);
    // Go refuses an oversize repetition as it parses it, before any later error in the pattern.
    if (op === 'repeat' && size > MAX_REPEAT) fail('invalid repeat count', n.text);
    Object.assign(n, heightInfo(op, n, subs));
    return n;
  }

  newFrame(captureIndex, flags) {
    return { subs: [], branches: [], flags, captureIndex, lastRepeat: null };
  }

  finishBranch(frame) {
    const node = frame.subs.length === 0
      ? this.make('empty', {})
      : frame.subs.length === 1
        ? frame.subs[0]
        : this.make('concat', { subs: frame.subs });
    frame.branches.push(node);
    frame.subs = [];
    frame.lastRepeat = null;
  }

  finishFrame(frame) {
    this.finishBranch(frame);
    let node = frame.branches.length === 1 ? frame.branches[0] : this.make('alt', { subs: frame.branches });
    if (frame.captureIndex > 0) node = this.make('capture', { index: frame.captureIndex, sub: node });
    return node;
  }

  appendAtom(frame, node) {
    frame.subs.push(node);
    frame.lastRepeat = null;
  }

  applyRepeat(frame, rep) {
    if (frame.subs.length === 0) fail('missing argument to repetition operator', rep.full);
    if (frame.lastRepeat !== null) fail('invalid nested repetition operator', frame.lastRepeat + rep.full);
    const greedy = rep.lazy ? frame.flags.U : !frame.flags.U;
    let top = frame.subs[frame.subs.length - 1];
    // A repetition binds only the last rune of a literal run parsed in this frame (Go splits it).
    if (top.op === 'lit' && top.runes.length > 1 && top.runLit) {
      frame.subs[frame.subs.length - 1] = this.make('lit', { runes: top.runes.slice(0, -1), fold: top.fold });
      top = this.make('lit', { runes: [top.runes[top.runes.length - 1]], fold: top.fold });
      frame.subs.push(top);
    }
    frame.subs[frame.subs.length - 1] = rep.op === 'repeat'
      ? this.make('repeat', { sub: top, min: rep.min, max: rep.max, greedy, text: rep.full })
      : this.make(rep.op, { sub: top, greedy });
    frame.lastRepeat = rep.full;
  }

  parse() {
    const frames = [this.newFrame(-1, { i: false, m: false, s: false, U: false })];
    for (;;) {
      const frame = frames[frames.length - 1];
      const c = this.peek();
      if (c === '') break;
      if (c === '|') {
        this.pos += 1;
        this.finishBranch(frame);
        continue;
      }
      if (c === ')') {
        if (frames.length === 1) fail('unexpected )', this.pattern);
        this.pos += 1;
        const node = this.finishFrame(frames.pop());
        if (node.op === 'lit') node.runLit = false;
        this.appendAtom(frames[frames.length - 1], node);
        continue;
      }
      if (c === '(') {
        this.openGroup(frames);
        continue;
      }
      const rep = this.tryRepeat();
      if (rep !== null) {
        this.applyRepeat(frame, rep);
        continue;
      }
      this.appendAtom(frame, this.parseAtom(frame.flags));
    }
    if (frames.length > 1) fail('missing closing )', this.pattern);
    const ast = this.finishFrame(frames[0]);
    if (ast.h > MAX_HEIGHT) fail('expression nests too deeply', this.pattern);
    return { ast, numGroups: this.numGroups, groupNames: this.groupNames };
  }

  tryRepeat() {
    const c = this.peek();
    if (c === '*' || c === '+' || c === '?') {
      this.pos += 1;
      const op = c === '*' ? 'star' : c === '+' ? 'plus' : 'quest';
      const lazy = this.takeLazy();
      return { op, text: c, lazy, full: lazy ? `${c}?` : c };
    }
    if (c === '{') return this.tryCountedRepeat();
    return null;
  }

  takeLazy() {
    if (this.peek() === '?') {
      this.pos += 1;
      return true;
    }
    return false;
  }

  tryCountedRepeat() {
    const start = this.pos;
    let i = start + 1;
    let minText = '';
    while (i < this.pattern.length && isDigit(this.pattern[i])) {
      minText += this.pattern[i];
      i += 1;
    }
    if (minText === '') return null;
    let maxText = minText;
    if (this.pattern[i] === ',') {
      i += 1;
      maxText = '';
      while (i < this.pattern.length && isDigit(this.pattern[i])) {
        maxText += this.pattern[i];
        i += 1;
      }
    }
    if (this.pattern[i] !== '}') return null;
    // A count with a leading zero is no repeat at all in Go: the '{' stays a literal.
    if ((minText.length > 1 && minText[0] === '0') || (maxText.length > 1 && maxText[0] === '0')) return null;
    const text = this.pattern.slice(start, i + 1);
    this.pos = i + 1;
    const min = Number(minText);
    const max = maxText === '' ? -1 : Number(maxText);
    if (min > MAX_REPEAT || max > MAX_REPEAT || (max >= 0 && min > max)) fail('invalid repeat count', text);
    const lazy = this.takeLazy();
    return { op: 'repeat', min, max, text, lazy, full: lazy ? `${text}?` : text };
  }

  parseAtom(flags) {
    const c = this.peek();
    if (c === '{') {
      this.pos += 1;
      return this.parseLiteral(flags, [0x7b]);
    }
    if (c === '[') return this.make('class', { cls: parseClass(this, flags) });
    if (c === '.') {
      this.pos += 1;
      const ranges = flags.s ? [[0, MAX_RUNE]] : [[0, 9], [11, MAX_RUNE]];
      return this.make('class', { cls: rangeClass(ranges) });
    }
    if (c === '^' || c === '$') {
      this.pos += 1;
      const kind = c === '^' ? (flags.m ? 'beginLine' : 'beginText') : flags.m ? 'endLine' : 'endText';
      return this.make('assert', { kind });
    }
    if (c === '\\') return parseEscapeAtom(this, flags);
    return this.parseLiteral(flags);
  }

  parseLiteral(flags, runes = []) {
    for (;;) {
      const c = this.peek();
      if (c === '' || '\\.^$*+?()[{|'.includes(c)) break;
      runes.push(this.rune().cp);
    }
    const node = this.make('lit', { runes, fold: flags.i });
    node.runLit = true;
    return node;
  }

  openGroup(frames) {
    const frame = frames[frames.length - 1];
    this.pos += 1;
    if (this.peek() !== '?') {
      this.numGroups += 1;
      this.groupNames.push(null);
      frames.push(this.newFrame(this.numGroups, { ...frame.flags }));
      return;
    }
    this.pos += 1;
    if (this.pattern.startsWith('P<', this.pos) && this.pattern.length - this.pos > 2) return this.openNamedCapture(frames, 2);
    if (this.pattern.startsWith('<', this.pos) && this.pattern.length - this.pos > 1) return this.openNamedCapture(frames, 1);
    return this.openFlagGroup(frames);
  }

  openNamedCapture(frames, skip) {
    const frame = frames[frames.length - 1];
    const close = this.pattern.indexOf('>', this.pos);
    if (close < 0) fail('invalid named capture', `(?${this.rest()}`);
    const name = this.pattern.slice(this.pos + skip, close);
    const expr = `(?${this.pattern.slice(this.pos, close + 1)}`;
    if (name === '' || ![...name].every(isAlnum)) fail('invalid named capture', expr);
    this.pos = close + 1;
    this.numGroups += 1;
    this.groupNames.push(name);
    frames.push(this.newFrame(this.numGroups, { ...frame.flags }));
  }

  openFlagGroup(frames) {
    const frame = frames[frames.length - 1];
    const start = this.pos;
    const next = { ...frame.flags };
    let sign = 1;
    let needFlag = false;
    let i = start;
    for (;;) {
      if (i >= this.pattern.length) fail('invalid or unsupported Perl syntax', `(?${this.pattern.slice(start)}`);
      const c = this.pattern[i];
      if (c === ')' || c === ':') {
        if (needFlag) fail('invalid or unsupported Perl syntax', `(?${this.pattern.slice(start, i + 1)}`);
        this.pos = i + 1;
        if (c === ')') {
          // A flag-only group pushes no atom, but it clears the nested-repeat bar.
          frame.flags = next;
          frame.lastRepeat = null;
          return;
        }
        frames.push(this.newFrame(-1, next));
        return;
      }
      if (c === '-') {
        if (sign < 0) fail('invalid or unsupported Perl syntax', `(?${this.pattern.slice(start, i + 1)}`);
        sign = -1;
        needFlag = true;
        i += 1;
        continue;
      }
      if (c === 'i' || c === 'm' || c === 's' || c === 'U') {
        next[c] = sign > 0;
        needFlag = false;
        i += 1;
        continue;
      }
      fail('invalid or unsupported Perl syntax', `(?${this.pattern.slice(start, i + 1)}`);
    }
  }
}

/** Parses `pattern` as Go's regexp.Compile does: {ast, numGroups, groupNames}, or throws GoParseError. */
export function parseRegex(pattern) {
  return new Parser(pattern).parse();
}
