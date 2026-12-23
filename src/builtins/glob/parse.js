// L079-glob's pattern parser: gobwas/glob's syntax/lexer and syntax/ast parser, as glob.js
// describes them. parsePattern(pattern) is the pattern tree (pattern, anyOf, text, any, super,
// single, list and range nodes), or throws an Error with gobwas/glob's message.

const EOF = '\0';

// gobwas/glob's syntax/lexer, over code points. A NUL in the pattern reads as its end-of-input
// sentinel wherever the lexer meets it as a token start, and is skipped inside a text run; a
// U+FFFD or a lone surrogate is the lexer's `could not read rune`.
function makeLexer(pattern) {
  const chars = [...pattern];
  const lexer = {
    pos: 0, err: null, tokens: [], termsLevel: 0, last: EOF, lastSize: 0, hasLast: false,
  };
  lexer.peek = () => {
    if (lexer.pos >= chars.length) return [EOF, 0];
    const r = chars[lexer.pos];
    const cp = r.codePointAt(0);
    if (cp === 0xfffd || (cp >= 0xd800 && cp <= 0xdfff)) {
      lexer.err = 'could not read rune';
      return [EOF, 0];
    }
    return [r, 1];
  };
  lexer.read = () => {
    if (lexer.hasLast) {
      lexer.hasLast = false;
      lexer.pos += lexer.lastSize;
      return lexer.last;
    }
    const [r, size] = lexer.peek();
    lexer.pos += size;
    lexer.last = r;
    lexer.lastSize = size;
    return r;
  };
  lexer.unread = () => {
    if (lexer.hasLast) {
      lexer.err = 'could not unread rune';
      return;
    }
    lexer.pos -= lexer.lastSize;
    lexer.hasLast = true;
  };
  lexer.push = (type, raw) => lexer.tokens.push({ type, raw });
  lexer.scanText = (breakers) => {
    const data = [];
    let escaped = false;
    for (;;) {
      const r = lexer.read();
      if (r === EOF) break;
      if (!escaped) {
        if (r === '\\') {
          escaped = true;
          continue;
        }
        if (breakers.includes(r)) {
          lexer.unread();
          break;
        }
      }
      escaped = false;
      data.push(r);
    }
    if (data.length > 0) lexer.push('text', data.join(''));
  };
  lexer.scanRange = () => {
    let wantHi = false;
    let wantClose = false;
    let seenNot = false;
    for (;;) {
      const r = lexer.read();
      if (r === EOF) {
        lexer.err = 'unexpected end of input';
        return;
      }
      if (wantClose) {
        if (r !== ']') lexer.err = 'expected close range character';
        else lexer.push('rangeClose', r);
        return;
      }
      if (wantHi) {
        lexer.push('rangeHi', r);
        wantClose = true;
        continue;
      }
      if (!seenNot && r === '!') {
        lexer.push('not', r);
        seenNot = true;
        continue;
      }
      const [next, width] = lexer.peek();
      if (next === '-') {
        lexer.pos += width;
        lexer.push('rangeLo', r);
        lexer.push('rangeBetween', next);
        wantHi = true;
        continue;
      }
      lexer.unread();
      lexer.scanText([']']);
      wantClose = true;
    }
  };
  lexer.scanItem = () => {
    const r = lexer.read();
    if (r === EOF) lexer.push('eof', '');
    else if (r === '{') {
      lexer.termsLevel += 1;
      lexer.push('termsOpen', r);
    } else if (r === ',' && lexer.termsLevel > 0) lexer.push('separator', r);
    else if (r === '}' && lexer.termsLevel > 0) {
      lexer.push('termsClose', r);
      lexer.termsLevel -= 1;
    } else if (r === '[') {
      lexer.push('rangeOpen', r);
      lexer.scanRange();
    } else if (r === '?') lexer.push('single', r);
    else if (r === '*') {
      if (lexer.read() === '*') lexer.push('super', '**');
      else {
        lexer.unread();
        lexer.push('any', r);
      }
    } else {
      lexer.unread();
      const breakers = lexer.termsLevel > 0 ? ['?', '*', '[', '{', '}', ','] : ['?', '*', '[', '{'];
      lexer.scanText(breakers);
    }
  };
  lexer.next = () => {
    while (lexer.err === null && lexer.tokens.length === 0) lexer.scanItem();
    if (lexer.err !== null) return { type: 'error', raw: lexer.err };
    return lexer.tokens.shift();
  };
  return lexer;
}

const node = (kind, value = null) => ({
  kind, value, children: [], parent: null,
});
const insert = (parent, child) => {
  child.parent = parent;
  parent.children.push(child);
  return child;
};

// gobwas/glob's syntax/ast parser: a pattern is a sequence, `{...}` an any-of of patterns, and a
// class a list or a range. End of input inside braces ends the whole pattern without an error.
export function parsePattern(pattern) {
  const lexer = makeLexer(pattern);
  const root = node('pattern');
  let tree = root;
  let range = null;
  for (;;) {
    const token = lexer.next();
    if (token.type === 'error') throw new Error(token.raw);
    if (range !== null) {
      const done = rangeStep(range, token, tree);
      if (done !== null) {
        tree = done;
        range = null;
      }
      continue;
    }
    if (token.type === 'eof') return root;
    if (token.type === 'rangeOpen') {
      range = { not: false, lo: null, hi: null, chars: '' };
    } else if (token.type === 'termsOpen') {
      tree = insert(insert(tree, node('anyOf')), node('pattern'));
    } else if (token.type === 'separator') {
      tree = insert(tree.parent, node('pattern'));
    } else if (token.type === 'termsClose') {
      tree = tree.parent.parent;
    } else {
      insert(tree, node(token.type, token.raw));
    }
  }
}

// One token inside `[...]`: the tree to continue in once the class closes, or null while inside.
function rangeStep(range, token, tree) {
  if (token.type === 'eof') throw new Error('unexpected end');
  if (token.type === 'not') range.not = true;
  else if (token.type === 'rangeLo') range.lo = token.raw;
  else if (token.type === 'rangeHi') {
    range.hi = token.raw;
    if (range.hi.codePointAt(0) < range.lo.codePointAt(0)) {
      throw new Error(`hi character '${range.hi}' should be greater than lo '${range.lo}'`);
    }
  } else if (token.type === 'text') range.chars = token.raw;
  else if (token.type === 'rangeClose') {
    const isRange = range.lo !== null && range.hi !== null;
    if ((range.chars !== '') === isRange) throw new Error('could not parse range');
    insert(tree, node(isRange ? 'range' : 'list', range));
    return tree;
  }
  return null;
}

