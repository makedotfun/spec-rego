// L079-glob: the gobwas/glob lexer and parser, ported from v1.1.0 syntax/lexer.go and
// parse.go (the version OPA v1.23.0 uses, without Compiler.Globstar). Offsets in syntax
// errors are byte offsets in the pattern, as Go reports them.

export class GlobSyntaxError {
  constructor(offset, reason) {
    this.offset = offset;
    this.reason = reason;
  }
}

function runeWidth(cp) {
  return cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
}

class Lexer {
  constructor(text) {
    this.chars = [...text];
    this.widths = this.chars.map((ch) => runeWidth(ch.codePointAt(0)));
    this.pos = 0;
    this.err = null;
    this.tokens = [];
    this.termsLevel = 0;
    this.last = null;
    this.unreadFlag = false;
  }

  offset() {
    let n = 0;
    for (let i = 0; i < this.pos && i < this.widths.length; i += 1) n += this.widths[i];
    return n;
  }

  read() {
    if (this.unreadFlag) {
      this.unreadFlag = false;
      if (this.last === null) return null;
      this.pos += 1;
      return this.last;
    }
    if (this.pos >= this.chars.length) {
      this.last = null;
      return null;
    }
    const ch = this.chars[this.pos];
    this.last = ch;
    this.pos += 1;
    return ch;
  }

  unread() {
    if (this.last !== null) this.pos -= 1;
    this.unreadFlag = true;
  }

  peek() {
    return this.pos < this.chars.length ? this.chars[this.pos] : null;
  }

  fail(message) {
    this.err = message;
  }

  push(type, data = '') {
    this.tokens.push({ type, data });
  }

  next() {
    if (this.err !== null) return { type: 'Error', data: this.err };
    if (this.tokens.length > 0) return this.tokens.shift();
    this.fetchItem();
    return this.next();
  }

  fetchItem() {
    const ch = this.read();
    if (ch === null) this.push('EOF');
    else if (ch === '{') {
      this.termsLevel += 1;
      this.push('TermsOpen', ch);
    } else if (ch === ',' && this.termsLevel > 0) this.push('TermSeparator', ch);
    else if (ch === '}' && this.termsLevel > 0) {
      this.push('TermsClose', ch);
      this.termsLevel -= 1;
    } else if (ch === '[') {
      this.push('RangeOpen', ch);
      this.fetchRange();
    } else if (ch === '?') this.push('Single', ch);
    else if (ch === '*') {
      if (this.read() === '*') this.push('Super', '**');
      else {
        this.unread();
        this.push('Any', ch);
      }
    } else {
      this.unread();
      const breakers = this.termsLevel > 0 ? ['?', '*', '[', '{', '}', ','] : ['?', '*', '[', '{'];
      this.fetchText(breakers);
    }
  }

  fetchRange() {
    let wantHi = false;
    let wantClose = false;
    let seenNot = false;
    for (;;) {
      const ch = this.read();
      if (ch === null) {
        this.fail('unexpected end of input');
        return;
      }
      if (wantClose) {
        if (ch !== ']') this.fail('expected close range character');
        else this.push('RangeClose', ch);
        return;
      }
      if (wantHi) {
        this.push('RangeHi', ch);
        wantClose = true;
        continue;
      }
      if (!seenNot && ch === '!') {
        this.push('Not', ch);
        seenNot = true;
        continue;
      }
      if (this.peek() === '-') {
        this.pos += 1;
        this.push('RangeLo', ch);
        this.push('RangeBetween', '-');
        wantHi = true;
        continue;
      }
      this.unread();
      this.fetchText([']']);
      wantClose = true;
    }
  }

  fetchText(breakers) {
    let data = '';
    let escaped = false;
    for (;;) {
      const ch = this.read();
      if (ch === null) {
        if (escaped) this.fail('trailing backslash');
        break;
      }
      if (!escaped) {
        if (ch === '\\') {
          escaped = true;
          continue;
        }
        if (breakers.includes(ch)) {
          this.unread();
          break;
        }
      }
      escaped = false;
      data += ch;
    }
    if (data.length > 0) this.push('Text', data);
  }
}

function parseRange(lex) {
  let not = false;
  let lo = -1;
  let hi = -1;
  let chars = null;
  for (;;) {
    const tok = lex.next();
    if (tok.type === 'EOF') throw new GlobSyntaxError(lex.offset(), 'unclosed `[`');
    if (tok.type === 'Error') throw new GlobSyntaxError(lex.offset(), tok.data);
    if (tok.type === 'Not') not = true;
    else if (tok.type === 'RangeLo') {
      const runes = [...tok.data];
      if (runes.length !== 1) throw new GlobSyntaxError(lex.offset(), 'unexpected length of range lo character');
      lo = runes[0].codePointAt(0);
    } else if (tok.type === 'RangeBetween') {
      // nothing
    } else if (tok.type === 'RangeHi') {
      const runes = [...tok.data];
      if (runes.length !== 1) throw new GlobSyntaxError(lex.offset(), 'unexpected length of range hi character');
      hi = runes[0].codePointAt(0);
      if (hi < lo) throw new GlobSyntaxError(lex.offset(), 'range hi character is less than lo');
    } else if (tok.type === 'Text') {
      chars = new Set([...tok.data].map((ch) => ch.codePointAt(0)));
    } else if (tok.type === 'RangeClose') {
      const isRange = lo >= 0 && hi >= 0;
      const isChars = chars !== null;
      if (isChars === isRange) throw new GlobSyntaxError(lex.offset(), 'could not parse range');
      if (isRange) return { kind: 'range', lo, hi, not };
      return { kind: 'set', chars, not };
    }
  }
}

function handleSeparator(lex, stack, ops) {
  const k = ops.length - 1;
  if (k < 0) throw new GlobSyntaxError(lex.offset(), 'unexpected `,`');
  const x = ops[k];
  if (x.kind === 'list') ops.pop();
  const i = x.index;
  if (i === stack.length) stack.push({ kind: 'void' });
  else {
    stack[i] = { kind: 'multi', children: stack.slice(i) };
    stack.length = i + 1;
  }
  ops.push({ kind: 'list', index: stack.length });
}

function handleClose(lex, stack, ops) {
  for (;;) {
    const k = ops.length - 1;
    if (k < 0) throw new GlobSyntaxError(lex.offset(), 'unexpected `}`');
    const x = ops.pop();
    const i = x.index;
    const c = stack.slice(i);
    const m = x.kind === 'terms' ? { kind: 'alt', children: c } : { kind: 'multi', children: c };
    if (i === stack.length) stack.push(m);
    else {
      stack.length = i + 1;
      stack[i] = m;
    }
    if (x.kind === 'terms') break;
  }
}

function parseTokens(lex) {
  const stack = [];
  const ops = [];
  for (;;) {
    const tok = lex.next();
    if (tok.type === 'EOF') break;
    if (tok.type === 'Error') throw new GlobSyntaxError(lex.offset(), tok.data);
    if (tok.type === 'Single') stack.push({ kind: 'single' });
    else if (tok.type === 'Text') stack.push({ kind: 'text', text: tok.data });
    else if (tok.type === 'RangeOpen') stack.push(parseRange(lex));
    else if (tok.type === 'Any') stack.push({ kind: 'star' });
    else if (tok.type === 'Super') stack.push({ kind: 'super' });
    else if (tok.type === 'TermsOpen') {
      ops.push({ kind: 'terms', index: stack.length });
      ops.push({ kind: 'list', index: stack.length });
    } else if (tok.type === 'TermSeparator') handleSeparator(lex, stack, ops);
    else if (tok.type === 'TermsClose') handleClose(lex, stack, ops);
    else throw new GlobSyntaxError(lex.offset(), `unexpected token ${tok.type}`);
  }
  if (ops.length !== 0) throw new GlobSyntaxError(lex.offset(), 'unclosed `{`');
  return { kind: 'multi', children: stack };
}

function simplify(m) {
  if (m.kind !== 'multi' && m.kind !== 'alt') return m;
  const children = m.children.map(simplify);
  if (m.kind === 'multi') {
    const flat = [];
    for (const c of children) {
      if (c.kind === 'multi') flat.push(...c.children);
      else if (c.kind !== 'void') flat.push(c);
    }
    if (flat.length === 0) return { kind: 'void' };
    if (flat.length === 1) return flat[0];
    return { kind: 'multi', children: flat };
  }
  if (children.length === 0) return { kind: 'void' };
  if (children.length === 1) return children[0];
  return { kind: 'alt', children };
}

export function parseGlob(pattern) {
  const lex = new Lexer(pattern);
  return simplify(parseTokens(lex));
}
