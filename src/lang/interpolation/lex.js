// The template-string lexeme of L036-interpolation: `$"..."` and $`...` scanned into one
// `template` token whose value holds the decoded literal parts and the source ranges of the
// `{...}` expressions. The expressions themselves are tokenized and parsed later, by the syntax
// entry in parse.js, so this scanner only has to find where each expression ends: braces nest,
// and strings, raw strings, comments and nested template strings inside an expression are
// skipped whole. Literal parts take the string escapes plus `\{` for a literal brace; the raw
// form takes no escapes but `\{`. A raw newline ends a `"..."` part in error, as it ends a
// plain string, and a NUL is refused everywhere.

const ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
const HEX4 = /^[0-9a-fA-F]{4}$/;

// The source text one advance() consumed ("\r\n" counts as one step but two characters).
function adv(s) {
  const before = s.pos;
  s.advance();
  return s.source.slice(before, s.pos);
}

function skipQuoted(s) {
  s.advance(); // opening quote
  for (;;) {
    if (s.eof()) s.fail('unterminated string');
    const ch = s.peek();
    if (ch === '"') {
      s.advance();
      return;
    }
    if (ch === '\n') s.fail('invalid newline in string');
    if (ch === '\\') {
      s.advance();
      if (s.eof()) s.fail('unterminated string');
    }
    s.advance();
  }
}

function skipRaw(s) {
  s.advance(); // opening backtick
  for (;;) {
    if (s.eof()) s.fail('unterminated raw string');
    if (s.advance() === '`') return;
  }
}

function skipComment(s) {
  while (!s.eof() && s.peek() !== '\n' && s.peek() !== '\r') s.advance();
}

// One `{...}` expression: the scanner stands on `{`; the answer is its source range.
function scanExpr(s) {
  s.advance(); // {
  const start = s.pos;
  let depth = 0;
  for (;;) {
    if (s.eof()) s.fail('unterminated template string expression');
    const ch = s.peek();
    if (ch === '"') skipQuoted(s);
    else if (ch === '`') skipRaw(s);
    else if (ch === '$' && (s.peek(1) === '"' || s.peek(1) === '`')) scanTemplate(s, s.peek(1) === '`');
    else if (ch === '#') skipComment(s);
    else if (ch === '{') {
      depth += 1;
      s.advance();
    } else if (ch === '}') {
      if (depth === 0) {
        const end = s.pos;
        s.advance();
        return { expr: { start, end } };
      }
      depth -= 1;
      s.advance();
    } else {
      s.advance();
    }
  }
}

function readEscape(s) {
  s.advance(); // backslash
  if (s.eof()) s.fail('unterminated template string');
  const ch = s.peek();
  if (ch === '{') {
    s.advance();
    return '{';
  }
  if (ESCAPES[ch] !== undefined) {
    s.advance();
    return ESCAPES[ch];
  }
  if (ch !== 'u') s.fail(`illegal escape sequence \\${ch}`);
  s.advance();
  const hex = s.source.slice(s.pos, s.pos + 4);
  if (!HEX4.test(hex)) s.fail('illegal template-string part');
  for (let i = 0; i < 4; i += 1) s.advance();
  return String.fromCharCode(parseInt(hex, 16));
}

// The literal text of a template up to its closing quote or next expression, appended to
// `parts` through `flush`; answers true when the closing quote was consumed. The raw form
// ends on a backtick and reads no escape but `\{`; the quoted form ends on `"` and reads
// the string escapes, a raw newline ending it in error.
function scanPart(s, parts, flush, multiline) {
  const close = multiline ? '`' : '"';
  for (;;) {
    if (s.eof()) s.fail('unterminated template string');
    const ch = s.peek();
    if (ch === close) {
      s.advance();
      flush();
      return true;
    }
    if (ch === '{') {
      flush();
      parts.push(scanExpr(s));
      return false;
    }
    if (ch === '\0') s.fail('illegal null character');
    if (multiline) {
      if (ch === '\\' && s.peek(1) === '{') {
        s.advance();
        s.advance();
        flush('{');
      } else {
        flush(adv(s));
      }
    } else {
      if (ch === '\n' || (ch === '\r' && s.peek(1) === '\n')) s.fail('unterminated template string');
      flush(ch === '\\' ? readEscape(s) : adv(s));
    }
  }
}

// A whole template string from its `$`: the parts, literal parts decoded.
function scanTemplate(s, multiline) {
  s.advance(); // $
  s.advance(); // opening quote or backtick
  const parts = [];
  let literal = '';
  const flush = (more) => {
    if (more !== undefined) {
      literal += more;
      return;
    }
    if (literal !== '') parts.push({ str: literal.toWellFormed() });
    literal = '';
  };
  while (!scanPart(s, parts, flush, multiline)) {
    // an expression was pushed; literal text follows
  }
  return parts;
}

/** The `$` lexeme: one `template` token holding the string's parts. */
export function lexTemplate(s, nl) {
  const { pos: start, line, col } = s;
  const multiline = s.peek(1) === '`';
  const parts = scanTemplate(s, multiline);
  return {
    type: 'template',
    value: { multiline, parts },
    text: s.source.slice(start, s.pos),
    start,
    end: s.pos,
    line,
    col,
    nl,
  };
}
