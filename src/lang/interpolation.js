// L036-interpolation: template strings `$"…{expr}…"` and `` $`…` `` (DESIGN.md "Leaves"). OPA lowers a template to
// internal.template_string over an array of literal strings and, per expression, a one-element set of its value;
// the builtin renders each operand as text (string itself, number/boolean/null by textOf, a set its elements,
// an empty set "<undefined>") and raises eval_conflict_error past one combination. The lexeme scans the template:
// quoted takes scan.js escapes plus `\{`, raw only `\{` (other backslashes stay literal, a backtick ends it). An
// expression part is brace-counted (strings, raw strings, nested templates, `#` comments never close it), then
// parsed as one body literal — `not`, `=`, `:=`, `some`, `every` are parse errors, as in OPA — and may carry
// `with` modifiers, applied to the part alone. No ref suffix (`$"a"[0]` is a parse error). Matching splits the
// string on the literal parts and matches each part against its substring, every split tried.

import { walk } from '../core/ast-walk.js';
import { CODES, regoError } from '../core/errors.js';
import { evaluate } from '../core/eval.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin, defineLexeme, defineMatch, defineNode, defineSyntax } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { equal, isNumber, isObject, isSet, keyOf, objectOf, typeName } from '../core/value.js';
import { parseQuery } from '../parser/parser.js';

const UNDEFINED = '<undefined>';
const CONFLICT = 'template-strings must not produce multiple outputs';
const ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
const HEX4 = /^[0-9a-fA-F]{4}$/;
const WILDCARD = /^_\$\d+$/;

/** The text of a rendered value: a string as itself, anything else by textOf. */
const renderValue = (v) => (typeof v === 'string' ? v : textOf(v));
function readEscape(s) {
  if (s.eof()) s.fail('unterminated string');
  const ch = s.advance();
  if (ESCAPES[ch] !== undefined) return ESCAPES[ch];
  if (ch !== 'u') s.fail(`invalid escape \\${ch}`);
  const hex = s.source.slice(s.pos, s.pos + 4);
  if (!HEX4.test(hex)) s.fail('invalid \\u escape');
  for (let i = 0; i < 4; i++) s.advance();
  return String.fromCharCode(parseInt(hex, 16));
}

// Skip a "..." (raw false) or `...` (raw true) string the scanner is on, for brace counting in an expression.
function skipQuoted(s, raw) {
  s.advance(); // opening quote
  for (;;) {
    if (s.eof()) s.fail('unterminated string');
    const ch = s.peek();
    if (raw ? ch === '`' : ch === '"') { s.advance(); return; }
    if (!raw && ch === '\n') s.fail('invalid newline in string');
    if (!raw && ch === '\\') {
      s.advance();
      if (s.eof()) s.fail('unterminated string');
      s.advance();
    } else s.advance();
  }
}
function skipTemplate(s) {
  s.advance(); // $
  const multiline = s.peek() === '`';
  s.advance(); // " or `
  for (;;) {
    if (s.eof()) s.fail('unterminated string');
    const ch = s.peek();
    if (ch === (multiline ? '`' : '"')) { s.advance(); return; }
    if (ch === '\\') {
      s.advance();
      if (!multiline) {
        if (s.eof()) s.fail('unterminated string');
        s.advance();
      } else if (s.peek() === '{') s.advance();
      continue;
    }
    if (ch === '{') { s.advance(); scanExpression(s); }
    else s.advance();
  }
}

// The expression part after the `{` the scanner is on: braces nest, strings/templates/comments never close it.
function scanExpression(s) {
  const start = s.pos;
  let depth = 1;
  for (;;) {
    if (s.eof()) s.fail('unterminated string');
    const ch = s.peek();
    if (ch === '"') skipQuoted(s, false);
    else if (ch === '`') skipQuoted(s, true);
    else if (ch === '$' && (s.peek(1) === '"' || s.peek(1) === '`')) skipTemplate(s);
    else if (ch === '#') while (!s.eof() && s.peek() !== '\n' && s.peek() !== '\r') s.advance();
    else if (ch === '{') { depth += 1; s.advance(); }
    else if (ch === '}') {
      depth -= 1;
      s.advance();
      if (depth === 0) return { start, end: s.pos - 1 };
    } else s.advance();
  }
}

// The lexeme the lexer calls on `$` plus `"` or backtick: a `template` token of {parts, multiline}.
function lexTemplate(s, nl) {
  const { pos: start, line, col } = s;
  s.advance(); // $
  const multiline = s.peek() === '`';
  s.advance(); // " or `
  const parts = [];
  let text = '';
  const flush = () => {
    if (text.length > 0) { parts.push(text.toWellFormed()); text = ''; }
  };
  for (;;) {
    if (s.eof()) s.fail('unterminated string');
    const ch = s.peek();
    if (ch === (multiline ? '`' : '"')) { s.advance(); break; }
    if (ch === '{') {
      flush();
      s.advance();
      parts.push(scanExpression(s));
      continue;
    }
    if (ch === '\\') {
      s.advance();
      if (s.peek() === '{') { s.advance(); text += '{'; }
      else if (multiline) text += '\\';
      else text += readEscape(s);
      continue;
    }
    if (!multiline && ch === '\n') s.fail('invalid newline in string');
    if (!multiline && ch.charCodeAt(0) < 0x20 && ch !== '\r' && ch !== '\t') s.fail('invalid control character in string');
    if (ch === '\r') {
      text += '\r';
      if (s.peek(1) === '\n') text += '\n';
      s.advance();
      continue;
    }
    text += s.advance();
  }
  flush();
  return { type: 'template', value: { parts, multiline }, text: s.source.slice(start, s.pos), start, end: s.pos, line, col, nl };
}

// A `_` of an expression part carries the inner parse's fresh name; rename it to one of the outer parser's.
function renameWildcards(term, p) {
  const fresh = new Map();
  walk([term], (node) => {
    if (node.kind !== 'Var' || !WILDCARD.test(node.name)) return;
    if (!fresh.has(node.name)) fresh.set(node.name, p.freshWildcard());
    node.name = fresh.get(node.name);
  });
}
function parseTemplate(p, token) {
  const parts = [];
  for (const part of token.value.parts) {
    if (typeof part === 'string') { parts.push(part); continue; }
    const body = parseQuery(p.source.slice(part.start, part.end));
    if (body.length !== 1) p.fail('invalid template-string expression');
    const lit = body[0];
    if (lit.kind !== 'Expr' || lit.negated) p.fail('invalid template-string expression');
    const term = lit.term;
    if (term.kind === 'Call' && (term.infix === '=' || term.infix === ':=')) {
      p.fail('invalid template-string expression');
    }
    if (lit.with.length > 0) term.with = lit.with;
    renameWildcards(term, p);
    parts.push(term);
  }
  if (p.adjacent() && (p.at('.') || p.at('['))) p.fail('illegal ref (head cannot be templatestring)');
  return { kind: 'Template', text: token.text, parts, multiline: token.value.multiline };
}
function setAtPath(doc, path, value) {
  if (path.length === 0) return value;
  const pairs = isObject(doc) ? doc.entries().filter(([k]) => !equal(k, path[0])) : [];
  const child = isObject(doc) ? doc.get(path[0]) : undefined;
  pairs.push([path[0], setAtPath(child, path.slice(1), value)]);
  return objectOf(pairs);
}

// A part term's [value, env] pairs, its `with` modifiers applied for the part alone (a `false` part still renders "false").
function* valuesOfPart(part, env) {
  const mods = part.with ?? [];
  if (mods.length === 0) { yield* evaluate(part, env); return; }
  yield* applyWith(part, mods, 0, env.ctx, env);
}

function* applyWith(part, mods, index, ctx, env) {
  if (index === mods.length) {
    for (const [v, e] of evaluate(part, env.withContext(ctx))) yield [v, e.withContext(env.ctx)];
    return;
  }
  const { target, value } = mods[index];
  for (const [v, e] of evaluate(value, env)) {
    const path = target.path.map((s) => (s.kind === 'Scalar' ? s.value : undefined));
    if (path.includes(undefined)) continue;
    const head = target.head.name;
    if (head !== 'input' && head !== 'data') continue;
    yield* applyWith(part, mods, index + 1, ctx.derive({ [head]: setAtPath(ctx[head], path, v) }), e);
  }
}

// A part's distinct [value, env] pairs: equal values are one element of OPA's set, the first spelling standing.
function partValues(part, env) {
  const byKey = new Map();
  for (const [v, e] of valuesOfPart(part, env)) if (!byKey.has(keyOf(v))) byKey.set(keyOf(v), [v, e]);
  return [...byKey.values()];
}

// Every [rendered string, env] the template takes, parts left to right, each part's bindings threading on.
function* combine(parts, index, env) {
  if (index === parts.length) { yield ['', env]; return; }
  const part = parts[index];
  if (typeof part === 'string') {
    for (const [rest, e] of combine(parts, index + 1, env)) yield [part + rest, e];
    return;
  }
  const values = partValues(part, env);
  if (values.length === 0) {
    for (const [rest, e] of combine(parts, index + 1, env)) yield [`${UNDEFINED}${rest}`, e];
    return;
  }
  for (const [v, e] of values) {
    const text = renderValue(v);
    for (const [rest, e2] of combine(parts, index + 1, e)) yield [text + rest, e2];
  }
}

// The single value an iterator of combinations yields, or undefined when it yields none; a second one is the template conflict error.
function onlyOne(it) {
  const first = it.next();
  if (first.done) return undefined;
  if (!it.next().done) throw regoError(CODES.evalConflict, CONFLICT);
  return first.value;
}

function* evalTemplate(node, env) {
  const only = onlyOne(combine(node.parts, 0, env)[Symbol.iterator]());
  if (only !== undefined) yield only;
}

function minRest(parts, index) {
  return parts.slice(index).reduce((n, p) => n + (typeof p === 'string' ? [...p].length : 0), 0);
}

function* matchPart(part, sub, env) {
  if (part.kind === 'Var') {
    const bound = env.lookup(part.name);
    if (bound === undefined) { yield env.bind(part.name, sub); return; }
    if (renderValue(bound) === sub) yield env;
    return;
  }
  const values = partValues(part, env);
  if (values.length === 0) { if (sub === UNDEFINED) yield env; return; }
  if (values.length > 1) throw regoError(CODES.evalConflict, CONFLICT);
  const [v, e] = values[0];
  if (renderValue(v) === sub) yield e;
}

// The envs under which the template equals `value`: split on the literal parts, every split tried (code points).
function* matchTemplate(node, value, env) {
  if (typeof value !== 'string') return;
  yield* splitMatch(node.parts, 0, [...value], 0, env);
}

function* splitMatch(parts, index, cps, pos, env) {
  if (index === parts.length) { if (pos === cps.length) yield env; return; }
  const part = parts[index];
  if (typeof part === 'string') {
    const lit = [...part];
    let ok = pos + lit.length <= cps.length;
    for (let i = 0; ok && i < lit.length; i++) ok = cps[pos + i] === lit[i];
    if (ok) yield* splitMatch(parts, index + 1, cps, pos + lit.length, env);
    return;
  }
  const rest = minRest(parts, index + 1);
  for (let end = pos; end <= cps.length - rest; end++) {
    const sub = cps.slice(pos, end).join('');
    for (const e of matchPart(part, sub, env)) yield* splitMatch(parts, index + 1, cps, end, e);
  }
}

defineLexeme('$', lexTemplate);
defineSyntax('term', 'template', parseTemplate);
defineNode('Template', evalTemplate);
defineMatch('Template', matchTemplate);

// The texts one builtin operand renders as (a set its elements, an empty set "<undefined>"); anything else is OPA's internal error.
function operandTexts(el) {
  if (typeof el === 'string') return [el];
  if (el === null || typeof el === 'boolean' || isNumber(el)) return [textOf(el)];
  if (isSet(el)) {
    const texts = [...new Map([...el].map((v) => [keyOf(v), renderValue(v)])).values()];
    return texts.length > 0 ? texts : [UNDEFINED];
  }
  throw regoError(CODES.evalInternal, `illegal argument type: ${typeName(el)}`);
}

function* crossProduct(els, i) {
  if (i === els.length) { yield ''; return; }
  for (const text of operandTexts(els[i])) for (const rest of crossProduct(els, i + 1)) yield text + rest;
}

defineBuiltin('internal.template_string', {
  fn: ([arr]) => onlyOne(crossProduct(operandOf('internal.template_string', 1, arr, 'array'), 0)[Symbol.iterator]()) ?? '',
});
