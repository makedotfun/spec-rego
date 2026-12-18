// Lexer for L079-glob, ported from github.com/gobwas/glob v1.1.0 (syntax/lexer.go).
//
// Copyright (c) 2016 Sergey Kamardin (MIT License).
// Adapted to JavaScript for spec-rego; tracks UTF-8 byte offsets so syntax error positions match Go's lexer exactly.

export const TOK = Object.freeze({
  EOF: 0,
  ERROR: 1,
  TEXT: 2,
  ANY: 3,
  SUPER: 4,
  SINGLE: 5,
  NOT: 6,
  TERM_SEP: 7,
  RANGE_OPEN: 8,
  RANGE_CLOSE: 9,
  RANGE_LO: 10,
  RANGE_HI: 11,
  RANGE_BETWEEN: 12,
  TERMS_OPEN: 13,
  TERMS_CLOSE: 14,
});

const EOF_RUNE = -1;
const CH_ANY = 42; // '*'
const CH_COMMA = 44; // ','
const CH_MINUS = 45; // '-'
const CH_SINGLE = 63; // '?'
const CH_RANGE_OPEN = 91; // '['
const CH_ESCAPE = 92; // '\\'
const CH_RANGE_CLOSE = 93; // ']'
const CH_TERMS_OPEN = 123; // '{'
const CH_TERMS_CLOSE = 125; // '}'
const CH_NOT = 33; // '!'

const SPECIALS = new Set([CH_ANY, CH_SINGLE, CH_ESCAPE, CH_RANGE_OPEN, CH_RANGE_CLOSE, CH_TERMS_OPEN, CH_TERMS_CLOSE]);
const TEXT_BREAKERS = new Set([CH_SINGLE, CH_ANY, CH_RANGE_OPEN, CH_TERMS_OPEN]);
const TERMS_BREAKERS = new Set([CH_SINGLE, CH_ANY, CH_RANGE_OPEN, CH_TERMS_OPEN, CH_TERMS_CLOSE, CH_COMMA]);
const RANGE_BREAKERS = new Set([CH_RANGE_CLOSE]);

/** Whether UTF-16 code unit c is one of the 7 glob meta characters escaped by glob.quote_meta. */
export function isSpecialCode(c) {
  return SPECIALS.has(c);
}

function utf8Width(cp) {
  if (cp <= 0x7f) return 1;
  if (cp <= 0x7ff) return 2;
  if (cp <= 0xffff) return 3;
  return 4;
}

/** Creates a lexer matching github.com/gobwas/glob/syntax.Lexer, tracking UTF-8 byte offsets. */
export function createLexer(source) {
  let uPos = 0;
  let bPos = 0;
  let err = null;
  let termsLevel = 0;
  let lastRune = EOF_RUNE;
  let lastU = 0;
  let lastB = 0;
  let hasRune = false;
  const queue = [];
  let qHead = 0;

  function push(type, data) {
    queue.push({ type, data });
  }

  function peek() {
    if (uPos >= source.length) return { r: EOF_RUNE, u: 0, b: 0 };
    const r = source.codePointAt(uPos);
    return { r, u: r > 0xffff ? 2 : 1, b: utf8Width(r) };
  }

  function read() {
    if (hasRune) {
      hasRune = false;
      uPos += lastU;
      bPos += lastB;
      return lastRune;
    }
    const p = peek();
    uPos += p.u;
    bPos += p.b;
    lastRune = p.r;
    lastU = p.u;
    lastB = p.b;
    return p.r;
  }

  function unread() {
    if (hasRune) {
      err = 'could not unread rune';
      return;
    }
    uPos -= lastU;
    bPos -= lastB;
    hasRune = true;
  }

  function fetchText(breakers) {
    let text = '';
    let escaped = false;
    for (;;) {
      const r = read();
      if (r === EOF_RUNE) {
        if (escaped) err = 'trailing backslash';
        break;
      }
      if (!escaped) {
        if (r === CH_ESCAPE) {
          escaped = true;
          continue;
        }
        if (breakers.has(r)) {
          unread();
          break;
        }
      }
      escaped = false;
      text += String.fromCodePoint(r);
    }
    if (text.length > 0) push(TOK.TEXT, text);
  }

  function fetchRange() {
    let wantHi = false;
    let wantClose = false;
    let seenNot = false;
    for (;;) {
      const r = read();
      if (r === EOF_RUNE) {
        err = 'unexpected end of input';
        return;
      }
      if (wantClose) {
        if (r !== CH_RANGE_CLOSE) err = 'expected close range character';
        else push(TOK.RANGE_CLOSE, ']');
        return;
      }
      if (wantHi) {
        push(TOK.RANGE_HI, r);
        wantClose = true;
        continue;
      }
      if (!seenNot && r === CH_NOT) {
        push(TOK.NOT, '!');
        seenNot = true;
        continue;
      }
      const next = peek();
      if (next.r === CH_MINUS) {
        uPos += next.u;
        bPos += next.b;
        push(TOK.RANGE_LO, r);
        push(TOK.RANGE_BETWEEN, '-');
        wantHi = true;
        continue;
      }
      unread();
      fetchText(RANGE_BREAKERS);
      wantClose = true;
    }
  }

  function fetchItem() {
    const r = read();
    if (r === EOF_RUNE) {
      push(TOK.EOF, '');
    } else if (r === CH_TERMS_OPEN) {
      termsLevel += 1;
      push(TOK.TERMS_OPEN, '{');
    } else if (r === CH_COMMA && termsLevel > 0) {
      push(TOK.TERM_SEP, ',');
    } else if (r === CH_TERMS_CLOSE && termsLevel > 0) {
      push(TOK.TERMS_CLOSE, '}');
      termsLevel -= 1;
    } else if (r === CH_RANGE_OPEN) {
      push(TOK.RANGE_OPEN, '[');
      fetchRange();
    } else if (r === CH_SINGLE) {
      push(TOK.SINGLE, '?');
    } else if (r === CH_ANY) {
      if (read() === CH_ANY) push(TOK.SUPER, '**');
      else {
        unread();
        push(TOK.ANY, '*');
      }
    } else {
      unread();
      fetchText(termsLevel > 0 ? TERMS_BREAKERS : TEXT_BREAKERS);
    }
  }

  function next() {
    for (;;) {
      if (err !== null) return { type: TOK.ERROR, data: err };
      if (qHead < queue.length) {
        const tok = queue[qHead];
        qHead += 1;
        if (qHead === queue.length) {
          queue.length = 0;
          qHead = 0;
        }
        return tok;
      }
      fetchItem();
    }
  }

  return { next, offset: () => bPos };
}
