// L036-interpolation: Template strings `$"…{expr}…"` and `` $`…` ``: values as text, escapes, undefined parts. Its
// row is in DESIGN.md "Leaves".
//
// The lexeme scans a whole template into one token whose parts are literal strings and expression source texts; the
// syntax entry parses each expression with the query parser and keeps its term (an expression with `with` modifiers
// keeps its literal). Evaluating a template evaluates each expression part as OPA's rewrite does, as the set of its
// outputs: no output is `<undefined>`, one output is its text (a string as itself, any other value in the Rego text
// of core/text.js), and two different outputs are the conflict error. A builtin error inside a part is set aside
// like any other, so the part is `<undefined>` unless strict errors are on. A template in a function's argument
// pattern binds nothing: after the compile stages it is replaced by a fresh variable and an equality appended to
// the body, so the body binds the variables the template reads before it is checked against the argument.

import { afterStages } from '../core/compile.js';
import { CODES, RegoError, regoError } from '../core/errors.js';
import { evalLiteral, evaluate } from '../core/eval.js';
import { defineBuiltin, defineLexeme, defineNode, defineSyntax } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { isArray, isObject, isSet, keyOf, typeName } from '../core/value.js';
import { parseQuery } from '../parser/parser.js';
import { eqCall, liftFunctionArgs } from './interpolation/args.js';

const ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
const HEX4 = /^[0-9a-fA-F]{4}$/;

// The source text the scanner's next advance consumes (a CRLF pair is consumed whole).
function take(s) {
  const start = s.pos;
  s.advance();
  return s.source.slice(start, s.pos);
}

function readEscape(s) {
  if (s.eof()) s.fail('non-terminated string');
  const ch = s.advance();
  if (ch === '{') return '{';
  if (ESCAPES[ch] !== undefined) return ESCAPES[ch];
  if (ch !== 'u') s.fail('illegal escape sequence');
  const hex = s.source.slice(s.pos, s.pos + 4);
  if (!HEX4.test(hex)) s.fail('illegal escape sequence');
  for (let i = 0; i < 4; i += 1) s.advance();
  return String.fromCharCode(parseInt(hex, 16));
}

// A quoted string inside an expression, consumed whole: a brace in it ends nothing.
function skipString(s) {
  s.advance();
  while (!s.eof()) {
    const ch = s.advance();
    if (ch === '"') return;
    if (ch === '\\' && !s.eof()) s.advance();
  }
  s.fail('non-terminated string');
}

function skipRawString(s) {
  s.advance();
  while (!s.eof()) {
    if (s.advance() === '`') return;
  }
  s.fail('non-terminated string');
}

function skipComment(s) {
  while (!s.eof() && s.peek() !== '\n' && s.peek() !== '\r') s.advance();
}

// The expression source after a `{`, up to its matching `}` (consumed): nested braces count, and a brace in a
// string, a raw string, a comment or a nested template string ends nothing.
function scanExpression(s) {
  const start = s.pos;
  let depth = 1;
  while (!s.eof()) {
    const ch = s.peek();
    if (ch === '$' && (s.peek(1) === '"' || s.peek(1) === '`')) scanTemplate(s);
    else if (ch === '"') skipString(s);
    else if (ch === '`') skipRawString(s);
    else if (ch === '#') skipComment(s);
    else if (ch === '{') {
      depth += 1;
      s.advance();
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        const source = s.source.slice(start, s.pos);
        s.advance();
        return source;
      }
      s.advance();
    } else s.advance();
  }
  s.fail('non-terminated string');
  return '';
}

// One literal character of a quoted template: its text, or null at the closing quote or an expression's `{`.
function quotedChar(s) {
  const ch = s.peek();
  if (ch === '\n') s.fail('non-terminated string');
  if (ch.charCodeAt(0) < 0x20 && ch !== '\r' && ch !== '\t') s.fail('illegal control character in string');
  if (ch === '\\') {
    s.advance();
    return readEscape(s);
  }
  return take(s);
}

// One literal character of a raw template: only `\{` is an escape, every other backslash is itself.
function rawChar(s) {
  const ch = s.peek();
  if (ch === '\\' && s.peek(1) === '{') {
    s.advance();
    s.advance();
    return '{';
  }
  return take(s);
}

// A whole template string at the scanner, `$` first: its parts, literal strings and {expr} source texts.
function scanTemplate(s) {
  s.advance();
  const quote = s.advance();
  const multiline = quote === '`';
  const parts = [];
  let literal = '';
  const flush = () => {
    if (literal !== '') parts.push(literal.toWellFormed());
    literal = '';
  };
  for (;;) {
    if (s.eof()) s.fail('non-terminated string');
    if (s.peek() === quote) {
      s.advance();
      flush();
      return { multiline, parts };
    }
    if (s.peek() === '{') {
      flush();
      s.advance();
      parts.push({ expr: scanExpression(s) });
    } else {
      literal += multiline ? rawChar(s) : quotedChar(s);
    }
  }
}

function lexTemplate(s, nl) {
  const { pos: start, line, col } = s;
  const value = scanTemplate(s);
  return { type: 'template', value, text: s.source.slice(start, s.pos), start, end: s.pos, line, col, nl };
}

// The term of one template expression's source, or its literal when it carries `with` modifiers. Negation,
// assignment, unification, `some` and `every` are no template expression, as OPA's parser has it.
function parseExpression(source, p) {
  const body = parseQuery(source);
  if (body.length === 0) p.fail('empty template-string expression');
  if (body.length > 1) p.fail('expected } to end template string expression');
  const [literal] = body;
  if (literal.kind === 'Some' || literal.kind === 'SomeIn') p.fail("unexpected 'some' in template-string expression");
  if (literal.kind === 'Every') p.fail("unexpected 'every' in template-string expression");
  if (literal.kind !== 'Expr') p.fail('expected } to end template string expression');
  if (literal.negated) p.fail("unexpected negation ('not') in template-string expression");
  const { term } = literal;
  if (term.kind === 'Call' && term.infix === ':=') p.fail("unexpected assignment (':=') in template-string expression");
  if (term.kind === 'Call' && term.infix === '=') p.fail("unexpected unification ('=') in template-string expression");
  const bareWildcard = term.kind === 'Var' && term.name.startsWith('_$');
  if (!bareWildcard && hasWildcard(term)) throw regoError(CODES.compile, 'var _ is undeclared');
  return literal.with.length > 0 ? literal : term;
}

// A wildcard in a template expression is undeclared: nothing in the expression binds it (a comprehension's own
// body may, so its subtree is left alone).
function hasWildcard(node) {
  if (!node || typeof node !== 'object') return false;
  if (node.kind === 'Var') return node.name.startsWith('_$');
  if (node.kind === 'ArrayCompr' || node.kind === 'SetCompr' || node.kind === 'ObjectCompr') return false;
  return Object.values(node).some((v) => (Array.isArray(v) ? v.some(hasWildcard) : hasWildcard(v)));
}

function parseTemplate(p, token) {
  if (p.adjacent() && (p.at('.') || p.at('[') || p.at('('))) p.fail('illegal ref (head cannot be templatestring)');
  const before = p.source.slice(0, token.start).trimEnd();
  if (before.endsWith('-') && !/[\w"\]})`]$/.test(before.slice(0, -1).trimEnd())) {
    p.fail('unexpected template-string-end token: expected number');
  }
  const parts = token.value.parts.map((part) => (typeof part === 'string' ? part : parseExpression(part.expr, p)));
  return { kind: 'Template', text: token.text, parts, multiline: token.value.multiline };
}

const formatValue = (value) => (typeof value === 'string' ? value : textOf(value));

const isBuiltinError = (err) => err instanceof RegoError && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);

// The [value, env] pairs of one expression part: its term's, or, for a part with `with` modifiers, the values its
// term takes under them, captured by an equality with a fresh variable.
function partValues(part, env) {
  if (part.kind !== 'Expr') return evaluate(part, env);
  const name = 'template\u0000with';
  const capture = eqCall(part.term, { kind: 'Var', name, text: name }, part.text);
  return [...evalLiteral({ ...part, term: capture }, env)].map((e) => [e.lookup(name), e]);
}

// The text of one expression part under `env`, and the env its one output bound: `<undefined>` when it has no
// output (a builtin error inside it set aside, unless strict), the conflict error when it has two different ones.
function partText(part, env) {
  let found = null;
  try {
    for (const [value, e] of partValues(part, env)) {
      if (found === null) found = { value, env: e };
      else if (keyOf(value) !== keyOf(found.value)) {
        throw regoError(CODES.evalConflict, 'template-strings must not produce multiple outputs');
      }
    }
  } catch (err) {
    if (!isBuiltinError(err)) throw err;
    if (!env.ctx.builtinErrors.includes(err)) env.ctx.builtinErrors.push(err);
    if (env.ctx.strict) throw err;
  }
  return found === null ? { text: '<undefined>', env } : { text: formatValue(found.value), env: found.env };
}

function* evalTemplate(node, env) {
  let out = '';
  let current = env;
  for (const part of node.parts) {
    if (typeof part === 'string') out += part;
    else {
      const { text, env: next } = partText(part, current);
      out += text;
      current = next;
    }
  }
  yield [out, current];
}

// internal.template_string(parts): the parts as text. A string part is itself, a scalar part its Rego text, and a
// set part the outputs of an expression: none is `<undefined>`, one is its text, several are the conflict error.
function templateString(args) {
  const [parts] = args;
  if (!isArray(parts)) throw regoError(CODES.type, 'internal.template_string: invalid argument(s)');
  let out = '';
  for (const part of parts) {
    if (isSet(part)) {
      const values = part.values();
      if (values.length === 0) out += '<undefined>';
      else if (values.length > 1) throw regoError(CODES.evalConflict, 'template-strings must not produce multiple outputs');
      else out += formatValue(values[0]);
    } else if (isArray(part) || isObject(part)) {
      throw regoError(CODES.evalInternal, `illegal argument type: ${typeName(part)}`);
    } else {
      out += formatValue(part);
    }
  }
  return out;
}

afterStages(liftFunctionArgs);

defineLexeme('$', lexTemplate);
defineSyntax('term', 'template', parseTemplate);
defineNode('Template', evalTemplate);
defineBuiltin('internal.template_string', { fn: templateString });
