// L073-re2: Go's regexp/syntax parser (Perl flags, as regexp.Compile uses) producing the tree
// the VM in vm.js runs. It follows parse.go's own order of checks so an error's code and the
// expression it quotes are Go's letter for letter. RE2 has no backreferences or lookahead;
// those are errors here, never passed through to a JS RegExp. Escapes and character classes
// are in class.js, the Unicode names in unicode.js.

import { fail, parseClass, parseEscape } from './class.js';
import { PERL_CLASSES, resolveUnicodeName } from './unicode.js';

function concatNode(subs) {
  const flat = subs.flatMap((n) => (n.k === 'concat' ? n.subs : [n]));
  if (flat.length === 0) return { k: 'empty' };
  return flat.length === 1 ? flat[0] : { k: 'concat', subs: flat };
}

function altNode(branches) {
  const subs = branches.map(concatNode).flatMap((n) => (n.k === 'alt' ? n.subs : [n]));
  return subs.length === 1 ? subs[0] : { k: 'alt', subs };
}

// Go's repeatIsValid: counted repetitions nesting inside one another may not multiply past
// 1000 copies of the innermost thing. A {0,...} repeat stops the walk, as in Go.
function repeatIsValid(node, budget) {
  let n = budget;
  if (node.k === 'rep' && node.counted) {
    const m = node.max < 0 ? node.min : node.max;
    if (m === 0) return true;
    if (m > n) return false;
    if (m > 0) n = Math.floor(n / m);
  }
  return (node.subs ?? (node.sub ? [node.sub] : [])).every((s) => repeatIsValid(s, n));
}

function height(node) {
  const subs = node.subs ?? (node.sub ? [node.sub] : []);
  return subs.length === 0 ? 1 : 1 + Math.max(...subs.map(height));
}

class Parser {
  constructor(pattern) {
    this.s = pattern;
    this.pos = 0;
    this.flags = { i: false, m: false, s: false, U: false };
    this.frames = [{ branches: [[]], cap: 0, saved: null }];
    this.numCap = 0;
    this.groupNames = [''];
    this.lastRepeat = -1; // start index of the previous repetition operator, or -1
  }

  get frame() { return this.frames[this.frames.length - 1]; }
  get branch() { return this.frame.branches[this.frame.branches.length - 1]; }
  push(node) { this.branch.push(node); }
  peek() { return this.s[this.pos]; }

  rune() {
    const cp = this.s.codePointAt(this.pos);
    this.pos += cp > 0xffff ? 2 : 1;
    return cp;
  }

  parse() {
    while (this.pos < this.s.length) this.lastRepeat = this.step();
    if (this.frames.length > 1) fail('missing closing )', this.s);
    const root = altNode(this.frame.branches);
    if (height(root) > 1000) fail('expression nests too deeply', this.s);
    return { root, groupNames: this.groupNames };
  }

  // One token of the pattern; returns the start of a repetition operator, else -1.
  step() {
    const ch = this.peek();
    if (ch === '(') { this.openParen(); return -1; }
    if (ch === ')') { this.closeParen(); return -1; }
    if (ch === '|') { this.pos += 1; this.frame.branches.push([]); return -1; }
    if (ch === '^' || ch === '$') {
      this.pos += 1;
      const kind = ch === '^'
        ? (this.flags.m ? 'beginLine' : 'beginText')
        : (this.flags.m ? 'endLine' : 'endText');
      this.push({ k: 'assert', kind });
      return -1;
    }
    if (ch === '.') { this.pos += 1; this.push({ k: 'dot', nl: this.flags.s }); return -1; }
    if (ch === '[') { this.push(parseClass(this)); return -1; }
    if (ch === '*' || ch === '+' || ch === '?') return this.repeat(ch);
    if (ch === '{') return this.braceRepeat();
    if (ch === '\\') { this.escape(); return -1; }
    this.push({ k: 'lit', cp: this.rune(), fold: this.flags.i });
    return -1;
  }

  openParen() {
    if (this.s[this.pos + 1] !== '?') {
      this.pos += 1;
      this.numCap += 1;
      this.groupNames.push('');
      this.frames.push({ branches: [[]], cap: this.numCap, saved: { ...this.flags } });
      return;
    }
    this.perlGroup(this.pos);
  }

  // (?...) : named captures (?P<name>...) and (?<name>...), flag groups (?flags), (?flags:...),
  // (?:...). Anything else -- lookahead included -- is invalid or unsupported Perl syntax,
  // quoted up to and including the offending character.
  perlGroup(start) {
    const named = this.s.startsWith('(?P<', start) && start + 4 < this.s.length
      ? 4 : (this.s.startsWith('(?<', start) && start + 3 < this.s.length ? 3 : 0);
    if (named !== 0) {
      const end = this.s.indexOf('>', start);
      if (end < 0) fail('invalid named capture', this.s.slice(start));
      const name = this.s.slice(start + named, end);
      if (!/^[0-9A-Za-z_]+$/.test(name)) fail('invalid named capture', this.s.slice(start, end + 1));
      this.pos = end + 1;
      this.numCap += 1;
      this.groupNames.push(name);
      this.frames.push({ branches: [[]], cap: this.numCap, saved: { ...this.flags } });
      return;
    }
    this.pos = start + 2;
    const flags = { ...this.flags };
    let sign = 1;
    let sawFlag = false;
    for (;;) {
      if (this.pos >= this.s.length) break;
      const ch = this.s[this.pos];
      this.pos += 1;
      if (ch === 'i' || ch === 'm' || ch === 's' || ch === 'U') {
        flags[ch] = sign > 0;
        sawFlag = true;
      } else if (ch === '-' && sign > 0) {
        sign = -1;
        sawFlag = false;
      } else if ((ch === ':' || ch === ')') && (sign > 0 || sawFlag)) {
        if (ch === ':') this.frames.push({ branches: [[]], cap: 0, saved: { ...this.flags } });
        this.flags = flags;
        return;
      } else break;
    }
    fail('invalid or unsupported Perl syntax', this.s.slice(start, this.pos));
  }

  closeParen() {
    if (this.frames.length === 1) fail('unexpected )', this.s);
    this.pos += 1;
    const frame = this.frames.pop();
    this.flags = frame.saved;
    const node = altNode(frame.branches);
    this.push(frame.cap === 0 ? node : { k: 'cap', index: frame.cap, sub: node });
  }

  // A repetition operator whose text is s[start..pos] once the non-greedy '?' is taken: nested
  // repetition first, then a missing argument, then Go's counted-repeat size walk.
  applyRepeat(node, start) {
    if (this.s[this.pos] === '?') {
      this.pos += 1;
      node.greedy = !node.greedy;
    }
    if (this.lastRepeat >= 0) {
      fail('invalid nested repetition operator', this.s.slice(this.lastRepeat, this.pos));
    }
    if (this.branch.length === 0) {
      fail('missing argument to repetition operator', this.s.slice(start, this.pos));
    }
    node.sub = this.branch.pop();
    if (node.counted && (node.min >= 2 || node.max >= 2) && !repeatIsValid(node, 1000)) {
      fail('invalid repeat count', this.s.slice(start, this.pos));
    }
    this.push(node);
    return start;
  }

  repeat(ch) {
    const start = this.pos;
    this.pos += 1;
    const bounds = { '*': [0, -1], '+': [1, -1], '?': [0, 1] }[ch];
    return this.applyRepeat({
      k: 'rep', min: bounds[0], max: bounds[1], counted: false, greedy: !this.flags.U,
    }, start);
  }

  // {min}, {min,}, {min,max}; anything else makes '{' a literal, leading zeros included.
  braceRepeat() {
    const start = this.pos;
    const text = /^\{(0|[1-9][0-9]*)(,([0-9]+)?)?\}/.exec(this.s.slice(start));
    if (text === null || (text[3] !== undefined && /^0[0-9]/.test(text[3]))) {
      this.pos += 1;
      this.push({ k: 'lit', cp: 0x7b, fold: this.flags.i });
      return -1;
    }
    this.pos += text[0].length;
    const min = Number(text[1]);
    const max = text[2] === undefined ? min : (text[3] === undefined ? -1 : Number(text[3]));
    if (min > 1000 || max > 1000 || (max >= 0 && min > max)) {
      fail('invalid repeat count', text[0]);
    }
    return this.applyRepeat({
      k: 'rep', min, max, counted: true, greedy: !this.flags.U,
    }, start);
  }

  escape() {
    const ch = this.s[this.pos + 1];
    const asserts = { A: 'beginText', b: 'wordBoundary', B: 'noWordBoundary', z: 'endText' };
    if (asserts[ch] !== undefined) {
      this.pos += 2;
      this.push({ k: 'assert', kind: asserts[ch] });
    } else if (ch === 'C') {
      fail('invalid escape sequence', '\\C');
    } else if (ch === 'Q') {
      this.quoted();
    } else if (ch === 'p' || ch === 'P') {
      this.push({ k: 'class', items: [this.unicodeItem()], neg: false, fold: this.flags.i });
    } else if (ch !== undefined && 'dDsSwW'.includes(ch)) {
      this.pos += 2;
      const item = { ranges: PERL_CLASSES[ch.toLowerCase()], neg: ch < 'a' };
      this.push({ k: 'class', items: [item], neg: false, fold: this.flags.i });
    } else {
      this.push({ k: 'lit', cp: parseEscape(this), fold: this.flags.i });
    }
  }

  // \Q ... \E: the ... is literals, each its own atom; without \E it runs to the end.
  quoted() {
    const from = this.pos + 2;
    const end = this.s.indexOf('\\E', from);
    const stop = end < 0 ? this.s.length : end;
    this.pos = from;
    while (this.pos < stop) this.push({ k: 'lit', cp: this.rune(), fold: this.flags.i });
    this.pos = end < 0 ? stop : stop + 2;
  }

  // \pN, \p{Name}, \PN, \p{^Name}: one class item, or Go's invalid character class range.
  unicodeItem() {
    const start = this.pos;
    let neg = this.s[this.pos + 1] === 'P';
    this.pos += 2;
    let name;
    if (this.peek() === '{') {
      const end = this.s.indexOf('}', this.pos);
      if (end < 0) fail('invalid character class range', this.s.slice(start));
      name = this.s.slice(this.pos + 1, end);
      this.pos = end + 1;
    } else if (this.pos < this.s.length) {
      const from = this.pos;
      this.rune();
      name = this.s.slice(from, this.pos);
    } else {
      name = '';
    }
    if (name.startsWith('^')) {
      neg = !neg;
      name = name.slice(1);
    }
    const resolved = resolveUnicodeName(name);
    if (resolved === null) fail('invalid character class range', this.s.slice(start, this.pos));
    if (resolved.ranges !== undefined) {
      const extra = this.flags.i && resolved.foldExtra ? resolved.foldExtra : [];
      return { ranges: [...resolved.ranges, ...extra], neg };
    }
    return { prop: resolved.prop, neg: neg !== Boolean(resolved.negated) };
  }
}

/** Parses `pattern` as Go's regexp.Compile does; throws an Error with Go's parse message. */
export function parseRegex(pattern) {
  return new Parser(pattern).parse();
}
