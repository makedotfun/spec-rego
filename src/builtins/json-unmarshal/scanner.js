// Go's encoding/json scanner, for its error messages (DESIGN.md "Leaves", L067-json-unmarshal): OPA's
// json.unmarshal and json.is_valid report a bad text in Go's words, letter for letter, so this is the state
// machine of Go's scanner.go over the text's UTF-8 bytes, answering the SyntaxError message a bad text earns
// ("invalid character 'x' looking for beginning of value", "unexpected end of JSON input") or null for one
// JSON value with whitespace around it. The value itself is core/json.js's parseJSON; this only judges. It is
// a byte loop, not recursion, so Go's nesting cap is reached as Go reaches it, not the call stack's.

const MAX_DEPTH = 10000; // Go's maxNestingDepth

// The parse-state stack's entries, as Go names them.
const OBJECT_KEY = 0; // a key string read, ':' still to come
const OBJECT_VALUE = 1; // a member value read, ',' or '}' still to come
const ARRAY_VALUE = 2; // an element read, ',' or ']' still to come

// The scanner states, Go's stateBeginValue and kin.
const BEGIN_VALUE = 0;
const BEGIN_VALUE_OR_EMPTY = 1; // just after '['
const BEGIN_STRING_OR_EMPTY = 2; // just after '{'
const BEGIN_STRING = 3; // after ',' in an object
const IN_STRING = 4;
const IN_STRING_ESC = 5;
const IN_STRING_ESC_U = 6;
const NEG = 7;
const ZERO = 8; // a leading zero read
const ONE = 9; // integer digits read
const DOT = 10;
const DOT0 = 11;
const EXP = 12;
const EXP_SIGN = 13;
const EXP0 = 14;
const LITERAL = 15;
const END_VALUE = 16; // a value complete; the byte is its delimiter's to judge
const END_TOP = 17;

/** The text as UTF-8 bytes; a lone surrogate encodes as U+FFFD, as a Go string holds no other reading of it. */
function utf8Bytes(text) {
  return utf8BytesWithEnds(text).bytes;
}

/** utf8Bytes, with each byte's end: the code-unit index just after the character it came from. */
function utf8BytesWithEnds(text) {
  const bytes = [];
  const ends = [];
  for (let i = 0; i < text.length; i++) {
    let cp = text.codePointAt(i);
    if (cp > 0xffff) i++;
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    while (ends.length < bytes.length) ends.push(i + 1);
  }
  return { bytes, ends };
}

/** Go's quoteChar: the byte as its error messages quote it. */
function quoteChar(c) {
  if (c === 0x27) return `'\\''`;
  if (c === 0x22) return `'\\"'`;
  if (c === 0x0a) return `'\\n'`;
  if (c === 0x0d) return `'\\r'`;
  if (c === 0x09) return `'\\t'`;
  if (c < 0x20) return `'\\u${c.toString(16).padStart(4, '0')}'`;
  return `'${String.fromCodePoint(c)}'`;
}

const isDigit = (c) => c >= 0x30 && c <= 0x39;
const isHex = (c) => isDigit(c) || (c >= 0x61 && c <= 0x66) || (c >= 0x41 && c <= 0x46);
const isSpace = (c) => c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d;

class Scanner {
  constructor(bytes, firstOnly = false) {
    this.bytes = bytes;
    this.firstOnly = firstOnly; // a decoder's Decode: the first value ends it, the rest unread
    this.stack = [];
    this.state = BEGIN_VALUE;
    this.hexLeft = 0;
    this.literal = '';
    this.literalAt = 0;
    this.err = null;
    this.done = false; // firstOnly: a delimiter byte ended the value, itself unconsumed
  }

  fail(c, context) {
    this.err = `invalid character ${quoteChar(c)} ${context}`;
    return false;
  }

  // A '{' or '[' read: one more parse state, Go's depth cap held.
  push(c, parseState, state) {
    this.stack.push(parseState);
    if (this.stack.length > MAX_DEPTH) return this.fail(c, 'exceeded max depth');
    this.state = state;
    return true;
  }

  beginValue(c) {
    if (isSpace(c)) return true;
    if (c === 0x7b) return this.push(c, OBJECT_KEY, BEGIN_STRING_OR_EMPTY); // {
    if (c === 0x5b) return this.push(c, ARRAY_VALUE, BEGIN_VALUE_OR_EMPTY); // [
    if (c === 0x22) { this.state = IN_STRING; return true; } // "
    if (c === 0x2d) { this.state = NEG; return true; } // -
    if (c === 0x30) { this.state = ZERO; return true; }
    if (isDigit(c)) { this.state = ONE; return true; }
    if (c === 0x74) return this.startLiteral('true');
    if (c === 0x66) return this.startLiteral('false');
    if (c === 0x6e) return this.startLiteral('null');
    return this.fail(c, 'looking for beginning of value');
  }

  startLiteral(word) {
    this.literal = word;
    this.literalAt = 1;
    this.state = LITERAL;
    return true;
  }

  beginString(c, emptyAllowed) {
    if (isSpace(c)) return true;
    if (emptyAllowed && c === 0x7d) { // }
      this.stack.pop();
      this.state = END_VALUE;
      return true;
    }
    if (c === 0x22) { this.state = IN_STRING; return true; } // "
    return this.fail(c, 'looking for beginning of object key string');
  }

  inString(c) {
    if (c === 0x22) { this.state = END_VALUE; return true; } // "
    if (c === 0x5c) { this.state = IN_STRING_ESC; return true; } // backslash
    if (c < 0x20) return this.fail(c, 'in string literal');
    return true;
  }

  inStringEsc(c) {
    if (c === 0x75) { // u
      this.hexLeft = 4;
      this.state = IN_STRING_ESC_U;
      return true;
    }
    if ('"\\/bfnrt'.includes(String.fromCodePoint(c))) {
      this.state = IN_STRING;
      return true;
    }
    return this.fail(c, 'in string escape code');
  }

  inStringEscU(c) {
    if (!isHex(c)) return this.fail(c, 'in \\u hexadecimal character escape');
    this.hexLeft--;
    if (this.hexLeft === 0) this.state = IN_STRING;
    return true;
  }

  // The number states. A byte that ends the number is the delimiter's to judge (Go's stateEndValue).
  numberInt(c) {
    if (this.state === NEG) {
      if (c === 0x30) { this.state = ZERO; return true; }
      if (isDigit(c)) { this.state = ONE; return true; }
      return this.fail(c, 'in numeric literal');
    }
    if (this.state === ONE && isDigit(c)) return true;
    if (c === 0x2e) { this.state = DOT; return true; } // .
    if (c === 0x65 || c === 0x45) { this.state = EXP; return true; } // e or E
    return this.endValue(c);
  }

  numberFrac(c) {
    switch (this.state) {
      case DOT:
        if (isDigit(c)) { this.state = DOT0; return true; }
        return this.fail(c, 'after decimal point in numeric literal');
      case DOT0:
        if (isDigit(c)) return true;
        if (c === 0x65 || c === 0x45) { this.state = EXP; return true; }
        return this.endValue(c);
      case EXP:
        if (c === 0x2b || c === 0x2d) { this.state = EXP_SIGN; return true; } // + or -
        if (isDigit(c)) { this.state = EXP0; return true; }
        return this.fail(c, 'in exponent of numeric literal');
      case EXP_SIGN:
        if (isDigit(c)) { this.state = EXP0; return true; }
        return this.fail(c, 'in exponent of numeric literal');
      default: // EXP0
        if (isDigit(c)) return true;
        return this.endValue(c);
    }
  }

  literalByte(c) {
    if (c !== this.literal.charCodeAt(this.literalAt)) {
      return this.fail(c, `in literal ${this.literal} (expecting '${this.literal[this.literalAt]}')`);
    }
    this.literalAt++;
    if (this.literalAt === this.literal.length) this.state = END_VALUE;
    return true;
  }

  // A value complete: the byte must be the delimiter its context allows, Go's stateEndValue.
  endValue(c) {
    const top = this.stack[this.stack.length - 1];
    if (top === undefined) {
      if (this.firstOnly) { this.done = true; return true; }
      if (isSpace(c)) { this.state = END_TOP; return true; }
      return this.fail(c, 'after top-level value');
    }
    if (isSpace(c)) { this.state = END_VALUE; return true; }
    if (top === OBJECT_KEY) {
      if (c === 0x3a) { // :
        this.stack[this.stack.length - 1] = OBJECT_VALUE;
        this.state = BEGIN_VALUE;
        return true;
      }
      return this.fail(c, 'after object key');
    }
    if (c === 0x2c) { // ,
      if (top === OBJECT_VALUE) {
        this.stack[this.stack.length - 1] = OBJECT_KEY;
        this.state = BEGIN_STRING;
      } else {
        this.state = BEGIN_VALUE;
      }
      return true;
    }
    if ((top === OBJECT_VALUE && c === 0x7d) || (top === ARRAY_VALUE && c === 0x5d)) { // } or ]
      this.stack.pop();
      this.state = END_VALUE;
      return true;
    }
    return this.fail(c, top === OBJECT_VALUE ? 'after object key:value pair' : 'after array element');
  }

  step(c) {
    switch (this.state) {
      case BEGIN_VALUE: return this.beginValue(c);
      case BEGIN_VALUE_OR_EMPTY:
        if (c === 0x5d) { // ]
          this.stack.pop();
          this.state = END_VALUE;
          return true;
        }
        return this.beginValue(c);
      case BEGIN_STRING_OR_EMPTY: return this.beginString(c, true);
      case BEGIN_STRING: return this.beginString(c, false);
      case IN_STRING: return this.inString(c);
      case IN_STRING_ESC: return this.inStringEsc(c);
      case IN_STRING_ESC_U: return this.inStringEscU(c);
      case LITERAL: return this.literalByte(c);
      case END_VALUE: return this.endValue(c);
      case END_TOP:
        if (isSpace(c)) return true;
        return this.fail(c, 'after top-level value');
      case NEG:
      case ZERO:
      case ONE: return this.numberInt(c);
      default: return this.numberFrac(c);
    }
  }

  // Whether the text so far is one complete value: Go's scanner.eof.
  complete() {
    if (this.stack.length !== 0) return false;
    return [END_TOP, END_VALUE, ZERO, ONE, DOT0, EXP0].includes(this.state);
  }
}

/**
 * Go's SyntaxError message for `text` when it is not one JSON value with whitespace around it, else null:
 * what json.Valid judges and a decoder's Decode reports.
 */
export function jsonSyntaxError(text) {
  const s = new Scanner(utf8Bytes(text));
  for (const c of s.bytes) {
    if (!s.step(c)) return s.err;
  }
  return s.complete() ? null : 'unexpected end of JSON input';
}

/**
 * A decoder's Decode of `text`: the first JSON value's text, whatever follows it unread, or the error Go's
 * decoder reports — a SyntaxError message for a bad value, EOF when no value stands there, unexpected EOF
 * when the text ends inside one.
 */
export function scanFirstValue(text) {
  const { bytes, ends } = utf8BytesWithEnds(text);
  const s = new Scanner(bytes, true);
  let started = false;
  for (let i = 0; i < bytes.length; i++) {
    if (!isSpace(bytes[i])) started = true;
    if (!s.step(bytes[i])) return { error: s.err };
    if (s.done) return { valueText: text.slice(0, ends[i - 1]) };
    if (s.stack.length === 0 && s.state === END_VALUE) return { valueText: text.slice(0, ends[i]) };
  }
  if (s.complete()) return { valueText: text };
  return { error: started ? 'unexpected EOF' : 'EOF' };
}
