// L036-interpolation: Template strings `$"…{expr}…"` and `` $`…` ``: values as text, escapes, undefined parts. Its row
// is in DESIGN.md "Leaves".
//
// The `$` lexeme scans one template token: literal parts are decoded strings, expression parts are the token lists
// of the `{…}` source, so the parser can read each expression with the core's own term reader. A Template node holds
// those parts (strings and terms) and the raw form's flag; its evaluator renders each part — a string as itself,
// any other value as its Rego text, an undefined part as `<undefined>` — and concatenates them. The same rendering
// is the `internal.template_string` builtin over an array of values, and a Template matches a string by splitting it
// on its literal parts and matching each expression part against its segment (how a template-string function
// argument binds its variables).

import { CODES, regoError } from '../core/errors.js';
import { evaluate, match } from '../core/eval.js';
import { operandTypeError } from '../core/operands.js';
import { defineBuiltin, defineLexeme, defineMatch, defineNode, defineSyntax } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { isArray } from '../core/value.js';
import { tokenize } from '../lexer/lexer.js';
import { scanRawString, scanString } from '../lexer/scan.js';

function failParse(message) {
  throw regoError(CODES.parse, message);
}

// The four hex digits at the scanner's position, as one code point.
function readUnicodeEscape(s) {
  let code = 0;
  for (let i = 0; i < 4; i++) {
    const digit = s.peek();
    const value = digit >= '0' && digit <= '9' ? digit.charCodeAt(0) - 48
      : digit >= 'a' && digit <= 'f' ? digit.charCodeAt(0) - 87
      : digit >= 'A' && digit <= 'F' ? digit.charCodeAt(0) - 55 : -1;
    if (value < 0) failParse('invalid \\u escape');
    code = code * 16 + value;
    s.advance();
  }
  return String.fromCharCode(code);
}

// The value of the escape at the scanner's `\` (already consumed): the standard string escapes, with `\{` and
// `\}` the template's own (a literal brace). A `\u` reads four hex digits, one at a time.
function readTemplateEscape(s) {
  if (s.eof()) failParse('unterminated string');
  const ch = s.advance();
  switch (ch) {
    case '"': return '"';
    case '\\': return '\\';
    case '/': return '/';
    case 'b': return '\b';
    case 'f': return '\f';
    case 'n': return '\n';
    case 'r': return '\r';
    case 't': return '\t';
    case '{': return '{';
    case '}': return '}';
    case 'u': return readUnicodeEscape(s);
    default:
      return failParse(`invalid escape \\${ch}`);
  }
}

// The `{…}` at the scanner's `{`: its source tokenized, so the parser can read the expression with the core's term
// reader. Braces nest; strings, raw strings and nested templates are skipped whole.
function scanExpr(s) {
  s.advance(); // {
  const start = s.pos;
  let depth = 1;
  while (!s.eof()) {
    const ch = s.peek();
    if (ch === '"') {
      scanString(s, false);
      continue;
    }
    if (ch === '`') {
      scanRawString(s, false);
      continue;
    }
    if (ch === '$' && (s.peek(1) === '"' || s.peek(1) === '`')) {
      scanTemplate(s);
      continue;
    }
    if (ch === '{') {
      depth += 1;
      s.advance();
      continue;
    }
    if (ch === '}') {
      depth -= 1;
      s.advance();
      if (depth === 0) {
        const source = s.source.slice(start, s.pos - 1);
        return { tokens: tokenize(source).tokens, source };
      }
      continue;
    }
    s.advance();
  }
  failParse('unterminated template expression');
}

// A template starting at the scanner's `$` (not yet consumed): its parts and the raw form's flag, leaving the
// scanner past the closing quote. A backslash before a brace is an escape in both forms; a quoted template reads the
// standard escapes, a raw one keeps every other backslash as itself.
function scanTemplate(s) {
  s.advance(); // $
  const raw = s.peek() === '`';
  if (!raw && s.peek() !== '"') failParse('expected " or ` after $');
  s.advance(); // opening quote
  const parts = [];
  let literal = '';
  const flush = () => {
    if (literal !== '') {
      parts.push(literal.toWellFormed());
      literal = '';
    }
  };
  for (;;) {
    if (s.eof()) failParse('unterminated template string');
    const ch = s.peek();
    if ((ch === '"' && !raw) || (ch === '`' && raw)) {
      s.advance();
      flush();
      return { parts, multiline: raw };
    }
    if (ch === '\\') {
      const next = s.peek(1);
      if (next === '{' || next === '}') {
        literal += next;
        s.advance();
        s.advance();
        continue;
      }
      if (raw) {
        literal += s.advance();
        continue;
      }
      s.advance(); // the backslash
      literal += readTemplateEscape(s);
      continue;
    }
    if (ch === '{') {
      flush();
      parts.push(scanExpr(s));
      continue;
    }
    if (ch === '\n' && !raw) failParse('invalid newline in string');
    literal += s.advance();
  }
}

function lexTemplate(s, nl) {
  const { pos: start, line, col } = s;
  const { parts, multiline } = scanTemplate(s);
  return {
    type: 'template',
    value: { parts, multiline },
    text: s.source.slice(start, s.pos),
    start,
    end: s.pos,
    line,
    col,
    nl,
  };
}

defineLexeme('$', lexTemplate);

// A template expression's tokens, read as one term with the parser's own term reader: the parser's token stream is
// swapped for the part's, then put back (the wildcard counter is left running, so fresh names stay fresh).
function parseExprPart(p, { tokens, source }) {
  const savedTokens = p.tokens;
  const savedPos = p.pos;
  const savedSource = p.source;
  p.tokens = tokens;
  p.pos = 0;
  p.source = source;
  try {
    const term = p.parseTerm(0);
    if (!p.at('eof')) p.fail('unexpected token in template expression');
    return term;
  } finally {
    p.tokens = savedTokens;
    p.pos = savedPos;
    p.source = savedSource;
  }
}

function parseTemplate(p, tok) {
  const { parts, multiline } = tok.value;
  return {
    kind: 'Template',
    parts: parts.map((part) => (typeof part === 'string' ? part : parseExprPart(p, part))),
    multiline,
    text: tok.text,
  };
}

defineSyntax('term', 'template', parseTemplate);

// A part's text: a string as itself, any other value as its Rego text.
function partText(value) {
  return typeof value === 'string' ? value : textOf(value);
}

function* renderParts(parts, env, index, acc) {
  if (index === parts.length) {
    yield [acc, env];
    return;
  }
  const part = parts[index];
  if (typeof part === 'string') {
    yield* renderParts(parts, env, index + 1, acc + part);
    return;
  }
  let any = false;
  for (const [value, next] of evaluate(part, env)) {
    any = true;
    yield* renderParts(parts, next, index + 1, acc + partText(value));
  }
  if (!any) yield* renderParts(parts, env, index + 1, `${acc}<undefined>`);
}

function* evalTemplate(node, env) {
  yield* renderParts(node.parts, env, 0, '');
}

defineNode('Template', evalTemplate);

function* matchParts(parts, value, env, index, pos) {
  if (index === parts.length) {
    if (pos === value.length) yield env;
    return;
  }
  const part = parts[index];
  if (typeof part === 'string') {
    if (value.startsWith(part, pos)) yield* matchParts(parts, value, env, index + 1, pos + part.length);
    return;
  }
  for (let end = pos; end <= value.length; end++) {
    for (const next of match(part, value.slice(pos, end), env)) {
      yield* matchParts(parts, value, next, index + 1, end);
    }
  }
}

function* matchTemplate(term, value, env) {
  if (typeof value !== 'string') return;
  yield* matchParts(term.parts, value, env, 0, 0);
}

defineMatch('Template', matchTemplate);

defineBuiltin('internal.template_string', {
  fn: ([parts]) => {
    if (!isArray(parts)) throw operandTypeError('internal.template_string', 1, parts, 'array');
    return parts.map(partText).join('');
  },
});
