// L036-interpolation: Template strings `$"..."` and $`...`: values as text, escapes, undefined parts. Its row is
// in DESIGN.md "Leaves".
//
// A template token carries its parts already split: literal text with its escapes read, and the source of each
// `{...}` expression. The syntax entry parses each expression on its own (parser/parser.js parseQuery, a body of
// one literal: a term, and any `with` it carries), so nested templates, comprehensions and `with` inside an
// expression are the parser's own business. The node evaluator then interpolates: a string part as itself, any
// other value in its Rego text (core/text.js textOf, as OPA's ast.Value String() writes it), and an expression
// with no value as `<undefined>`, never failing the whole template for it.

import { evaluate } from '../core/eval.js';
import { CODES, regoError } from '../core/errors.js';
import { parseQuery } from '../parser/parser.js';
import { defineBuiltin, defineLexeme, defineMatch, defineNode, defineSyntax } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { equal, isObject, objectOf } from '../core/value.js';

const UNDEFINED = '<undefined>';
const ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
const HEX4 = /^[0-9a-fA-F]{4}$/;

// --- lexing -----------------------------------------------------------------

function failLex(s, message) {
  throw regoError(CODES.parse, message);
}

// One escape sequence of a quoted string, the backslash already consumed.
function readEscape(s, out) {
  if (s.eof()) failLex(s, 'unterminated string');
  const ch = s.advance();
  if (ESCAPES[ch] !== undefined) return ESCAPES[ch];
  if (ch !== 'u') failLex(s, `invalid escape \\${ch}`);
  const hex = s.source.slice(s.pos, s.pos + 4);
  if (!HEX4.test(hex)) failLex(s, 'invalid \\u escape');
  for (let i = 0; i < 4; i++) s.advance();
  return String.fromCharCode(parseInt(hex, 16));
}

// A quoted or raw string inside an expression, consumed whole and returned as its source text.
function skipString(s) {
  const { pos: start } = s;
  const quote = s.advance();
  if (quote === '`') {
    while (!s.eof()) {
      if (s.advance() === '`') return s.source.slice(start, s.pos);
    }
    failLex(s, 'unterminated raw string');
  }
  while (!s.eof()) {
    const ch = s.peek();
    if (ch === '"') {
      s.advance();
      return s.source.slice(start, s.pos);
    }
    if (ch === '\n') failLex(s, 'invalid newline in string');
    if (ch === '\\') {
      s.advance();
      readEscape(s);
    } else {
      s.advance();
    }
  }
  failLex(s, 'unterminated string');
}

// The inside of an expression: from just after `{` up to its matching `}`, returned as source.
// Nested braces, strings and nested template strings do not end it.
function scanExpr(s) {
  const { pos: start } = s;
  let depth = 1;
  while (!s.eof()) {
    const ch = s.peek();
    if (ch === '{') {
      depth += 1;
      s.advance();
    } else if (ch === '}') {
      depth -= 1;
      s.advance();
      if (depth === 0) return s.source.slice(start, s.pos - 1);
    } else if (ch === '"' || ch === '`') {
      skipString(s);
    } else if (ch === '$' && (s.peek(1) === '"' || s.peek(1) === '`')) {
      skipTemplate(s);
    } else {
      s.advance();
    }
  }
  failLex(s, 'unterminated template string');
}

// A nested template string inside an expression, consumed whole and returned as its source text.
function skipTemplate(s) {
  const { pos: start } = s;
  s.advance(); // $
  const quote = s.advance();
  while (!s.eof()) {
    const ch = s.peek();
    if (ch === quote) {
      s.advance();
      return s.source.slice(start, s.pos);
    }
    if (ch === '\\' && s.peek(1) === '{') {
      s.advance();
      s.advance();
    } else if (ch === '\\' && quote === '"') {
      s.advance();
      readEscape(s);
    } else if (ch === '{') {
      s.advance();
      scanExpr(s);
    } else {
      s.advance();
    }
  }
  failLex(s, quote === '`' ? 'unterminated raw string' : 'unterminated string');
}

// The lexer of a template token: `$"..."` or $`...`$ into {type: 'template', value: parts}, each part a literal
// string or the source of one {...} expression.
function lexTemplate(s, nl) {
  const { pos: start, line, col } = s;
  s.advance(); // $
  const quote = s.advance();
  const parts = [];
  let text = '';
  const flush = () => {
    if (text !== '') {
      parts.push(text);
      text = '';
    }
  };
  while (!s.eof()) {
    const ch = s.peek();
    if (ch === quote) {
      s.advance();
      flush();
      return { type: 'template', value: parts, text: s.source.slice(start, s.pos), start, end: s.pos, line, col, nl };
    }
    if (quote === '"' && ch === '\n') failLex(s, 'invalid newline in string');
    if (ch === '\\' && s.peek(1) === '{') {
      s.advance();
      s.advance();
      text += '{';
    } else if (ch === '\\' && quote === '"') {
      s.advance();
      text += readEscape(s);
    } else if (ch === '{') {
      s.advance();
      flush();
      parts.push({ expr: scanExpr(s) });
    } else {
      text += s.advance();
    }
  }
  failLex(s, quote === '`' ? 'unterminated raw string' : 'unterminated string');
}

// --- parsing ----------------------------------------------------------------

// Wildcards are renamed part by part: each sub-parse starts its own count and two parts must not share one.
function renameWildcards(node, prefix) {
  if (Array.isArray(node)) return node.map((n) => renameWildcards(n, prefix));
  if (node === null || typeof node !== 'object' || node.constructor !== Object) return node;
  const out = {};
  for (const [k, v] of Object.entries(node)) out[k] = renameWildcards(v, prefix);
  if (out.kind === 'Var' && /^_\$\d+$/.test(out.name)) out.name = `${prefix}${out.name}`;
  return out;
}

function parsePart(source, index) {
  const body = parseQuery(source);
  if (body.length !== 1) throw regoError(CODES.parse, 'expected } to end template string expression');
  const [literal] = body;
  if (literal.negated) throw regoError(CODES.parse, `unexpected negation ('not') in template-string expression`);
  const term = literal.term;
  if (term.kind === 'Call' && (term.infix === ':=' || term.infix === '=')) {
    throw regoError(CODES.parse, `unexpected assignment ('${term.infix}') in template-string expression`);
  }
  const renamed = renameWildcards(term, `_t${index}_`);
  if (literal.with.length === 0) return renamed;
  // A term's `with` rides on the term itself. A bare variable wraps, because resolution turns it into a ref and
  // would drop the modifiers (compiler/modules/resolve.js resolveTerm spreads every other kind).
  if (renamed.kind === 'Var') {
    return { kind: 'ArrayTerm', text: renamed.text, items: [renamed], with: literal.with, templatePart: true };
  }
  return { ...renamed, with: literal.with };
}

// The syntax entry: a template token into a Template node of strings and expression terms.
function parseTemplate(p, tok) {
  const parts = [];
  tok.value.forEach((part, i) => {
    parts.push(typeof part === 'string' ? part : parsePart(part.expr, i));
  });
  return { kind: 'Template', text: p.text(tok), parts };
}

// --- evaluation -------------------------------------------------------------

// A value as the template writes it: a string as itself, any other in its Rego text.
function shown(value) {
  return typeof value === 'string' ? value : textOf(value);
}

function setAtPath(doc, path, value) {
  if (path.length === 0) return value;
  const [head, ...rest] = path;
  const pairs = isObject(doc) ? doc.entries().filter(([k]) => !equal(k, head)) : [];
  const child = isObject(doc) ? doc.get(head) : undefined;
  pairs.push([head, setAtPath(child, rest, value)]);
  return objectOf(pairs);
}

// One expression part as [term, mods]: the wrapper a bare variable with `with` rides in, unwrapped.
function partOf(part) {
  if (part.templatePart === true) return [part.items[0], part.with];
  return [part, part.with ?? []];
}

// Every [text, env] of one expression part: its term under its `with` modifiers (as core/eval.js evalWith
// applies them, the context stripped back off afterwards), or `<undefined>` when the term has no value.
function* partValues(part, env) {
  const [term, mods] = partOf(part);
  function* apply(index, ctx, e) {
    if (index === mods.length) {
      const pairs = [...evaluate(term, e.withContext(ctx))];
      if (pairs.length === 0) yield [UNDEFINED, env];
      for (const [v, e2] of pairs) yield [shown(v), e2.withContext(env.ctx)];
      return;
    }
    const { target, value } = mods[index];
    for (const [v, e2] of evaluate(value, e)) {
      const path = target.path.map((seg) => (seg.kind === 'Scalar' ? seg.value : undefined));
      if (path.includes(undefined)) continue;
      let next;
      if (target.head.name === 'input') next = ctx.derive({ input: setAtPath(ctx.input, path, v) });
      else if (target.head.name === 'data') next = ctx.derive({ data: setAtPath(ctx.data, path, v) });
      else continue;
      yield* apply(index + 1, next, e2);
    }
  }
  yield* apply(0, env.ctx, env);
}

function* glue(parts, index, acc, env) {
  if (index === parts.length) {
    yield [acc, env];
    return;
  }
  const part = parts[index];
  if (typeof part === 'string') {
    yield* glue(parts, index + 1, acc + part, env);
    return;
  }
  for (const [text, e] of partValues(part, env)) yield* glue(parts, index + 1, acc + text, e);
}

function* evalTemplate(node, env) {
  for (const [text, e] of glue(node.parts, 0, '', env)) yield [text, e];
}

// Matching a template against a string, as a function argument pattern does: literal parts must appear, an
// unbound variable part takes the substring between its neighbours (every split tried), any other part must
// evaluate to the text found there. The envs under which the whole string matches, backtracking.
function* matchParts(parts, index, value, pos, env) {
  if (index === parts.length) {
    if (pos === value.length) yield env;
    return;
  }
  const part = parts[index];
  if (typeof part === 'string') {
    if (value.startsWith(part, pos)) yield* matchParts(parts, index + 1, value, pos + part.length, env);
    return;
  }
  const [term] = partOf(part);
  if (term.kind === 'Var' && !env.isBound(term.name)) {
    for (let end = pos; end <= value.length; end += 1) {
      yield* matchParts(parts, index + 1, value, end, env.bind(term.name, value.slice(pos, end)));
    }
    return;
  }
  for (const [text, e] of partValues(part, env)) {
    if (value.startsWith(text, pos)) yield* matchParts(parts, index + 1, value, pos + text.length, e);
  }
}

function* matchTemplate(node, value, env) {
  if (typeof value !== 'string') return;
  yield* matchParts(node.parts, 0, value, 0, env);
}

defineLexeme('$', lexTemplate);
defineSyntax('term', 'template', parseTemplate);
defineNode('Template', evalTemplate);
defineMatch('Template', matchTemplate);
defineBuiltin('internal.template_string', { fn: (vals) => vals.map(shown).join('') });
