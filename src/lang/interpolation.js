// L036-interpolation: Template strings `$"...{expr}..."` and `` $`...` ``: values as text, escapes, undefined parts. Its
// row is in DESIGN.md "Leaves". The behaviour reference is OPA v1.23.0 (v1/ast/parser.go parseTemplateStringParts,
// v1/ast/internal/scanner scanTemplateString/scanRawTemplateString): a `{` that is not escaped opens an
// interpolation, `\{` is a literal `{` (in both forms), a double-quoted template takes the escapes of a string
// (`\" \\ \/ \b \f \n \r \t \uXXXX`, nothing else) and no raw newline, a raw template takes no other escape, a
// literal `}` is text, an empty `{}` is a parse error, and an interpolation holds one term (no `not`, `=`, `:=`,
// `some`, `every`, `with`). A part's value is its text when it is not a string (src/core/text.js textOf); an
// undefined part interpolates as the text "<undefined>" and the template still holds; ref suffixes on a template
// are a parse error, as OPA's are.
// The seed's stub registered all four entries as not-implemented; this replaces it whole, in this file only.

import { mapChildren } from '../core/ast.js';
import { CODES, regoError } from '../core/errors.js';
import { evaluate } from '../core/eval.js';
import { defineBuiltin, defineLexeme, defineNode, defineSyntax } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { parseQuery } from '../parser/parser.js';

function failParse(msg) {
  throw regoError(CODES.parse, msg);
}

// The string of the parts' values: a string part as itself, any other value as its Rego text.
function templateStringOf(values) {
  let out = '';
  for (const v of values) out += typeof v === 'string' ? v : textOf(v);
  return out;
}

// --- The lexeme: `$` followed by `"` or a backtick (the lexer core only calls it then). ---

const ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
const HEX4 = /^[0-9a-fA-F]{4}$/;

// Skip a `"..."` string starting at the scanner's position (the opening quote).
function skipString(s) {
  s.advance(); // opening "
  for (;;) {
    if (s.eof()) failParse('unterminated string');
    const ch = s.peek();
    if (ch === '"') {
      s.advance();
      return;
    }
    if (ch === '\n') failParse('invalid newline in string');
    if (ch === '\\') {
      s.advance();
      if (s.eof()) failParse('unterminated string');
      s.advance();
      continue;
    }
    s.advance();
  }
}

// Skip a raw `` `...` `` string starting at the scanner's position (the opening backtick).
function skipRawString(s) {
  s.advance(); // opening `
  for (;;) {
    if (s.eof()) failParse('unterminated string');
    if (s.peek() === '`') {
      s.advance();
      return;
    }
    s.advance();
  }
}

// One escape in a double-quoted template, the scanner on its backslash: the character it stands for. `\{` is
// the literal-brace escape, `\uXXXX` is a code unit, the rest are a string's escapes; anything else is a parse
// error, as OPA's scanner reports it.
function scanEscape(s) {
  s.advance(); // backslash
  if (s.eof()) failParse('unterminated string');
  const esc = s.advance();
  if (esc === '{') return '{';
  if (ESCAPES[esc] !== undefined) return ESCAPES[esc];
  if (esc === 'u') {
    const hex = s.source.slice(s.pos, s.pos + 4);
    if (!HEX4.test(hex)) failParse('invalid \\u escape');
    for (let i = 0; i < 4; i++) s.advance();
    return String.fromCharCode(parseInt(hex, 16));
  }
  failParse(`invalid escape \\${esc}`);
}

// Scan a template string starting at the scanner's position (the `$`): its parts, each a decoded literal string
// or {e: the raw source of one interpolation}, and whether it is the raw (backtick) form. A nested template inside
// an interpolation is scanned the same way and discarded here; the interpolation's raw source keeps its text, and
// the term parser below re-reads it.
function scanTemplate(s) {
  s.advance(); // $
  const quote = s.peek();
  if (quote !== '"' && quote !== '`') failParse('unexpected character $');
  const multiline = quote === '`';
  s.advance(); // " or `
  const parts = [];
  let lit = '';
  let litStart = s.pos;
  const appendRun = (end) => {
    if (end > litStart) lit += s.source.slice(litStart, end);
  };
  const flushLit = () => {
    if (lit.length > 0) {
      parts.push(lit);
      lit = '';
    }
  };
  for (;;) {
    if (s.eof()) failParse('unterminated string');
    const ch = s.peek();
    if (ch === quote) {
      appendRun(s.pos);
      s.advance();
      flushLit();
      break;
    }
    if (ch === '{') {
      appendRun(s.pos);
      flushLit();
      s.advance(); // {
      const exprStart = s.pos;
      scanExpr(s);
      parts.push({ e: s.source.slice(exprStart, s.pos - 1) });
      litStart = s.pos;
      continue;
    }
    if (ch === '\\') {
      const backslash = s.pos;
      if (!multiline) {
        appendRun(backslash);
        lit += scanEscape(s);
        litStart = s.pos;
      } else if (s.peek(1) === '{') {
        // Raw: only \{ is an escape; any other backslash is literal text and stays in the run.
        appendRun(backslash);
        s.advance(); // backslash
        s.advance(); // {
        lit += '{';
        litStart = s.pos;
      } else {
        s.advance(); // a literal backslash; it stays in the run, unflushed
      }
      continue;
    }
    if (!multiline) {
      if (ch === '\n') failParse('invalid newline in string');
      if (ch.charCodeAt(0) < 0x20 && ch !== '\r' && ch !== '\t') failParse('invalid control character in string');
    }
    s.advance();
  }
  return { parts, multiline };
}

// Advance past the interpolation that starts at the scanner's position (just past its `{`): to just past its
// matching `}`, skipping strings, comments and nested templates, so a `}` inside one of those does not close it.
function scanExpr(s) {
  let depth = 1;
  for (;;) {
    if (s.eof()) failParse('unterminated string');
    const ch = s.peek();
    if (ch === '"') {
      skipString(s);
      continue;
    }
    if (ch === '`') {
      skipRawString(s);
      continue;
    }
    if (ch === '$' && (s.peek(1) === '"' || s.peek(1) === '`')) {
      scanTemplate(s);
      continue;
    }
    if (ch === '#') {
      while (!s.eof() && s.peek() !== '\n' && s.peek() !== '\r') s.advance();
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
      if (depth === 0) return;
      continue;
    }
    s.advance();
  }
}

function lexTemplate(s, nl) {
  const { pos: start, line, col } = s;
  const { parts, multiline } = scanTemplate(s);
  return { type: 'template', value: { parts, multiline }, text: s.source.slice(start, s.pos), start, end: s.pos, line, col, nl };
}

// --- The term: a `template` token becomes a Template node. ---

const WILDCARD = /^_\$\d+$/;

// A span's wildcards renamed to fresh names of the outer parser: the span is parsed by its own parser, whose
// wildcard counter restarts at _$0, and without this a `_` in a span would share a name with an unrelated `_`
// outside it. The walk uses the tree's own children map (src/core/ast.js), so only real child nodes are visited
// and strings and scalar values (RegoNumber, RegoObject, RegoSet) are left alone.
function renameWildcards(node, p) {
  if (node?.kind === 'Var' && WILDCARD.test(node.name)) return { ...node, name: p.freshWildcard() };
  return mapChildren(node, (child) => renameWildcards(child, p));
}

// One interpolation's source as a term: a single expression, as OPA's parseLiteral gives for a template
// expression. `not`, `=`, `:=`, `some`, `every` and `with` are parse errors there (OPA's words differ; the code
// is what a case compares).
function parseSpan(p, src) {
  if (src.trim() === '') p.fail('empty template-string expression');
  const body = parseQuery(src);
  if (body.length !== 1) p.fail('invalid template-string expression');
  const lit = body[0];
  if (lit.kind !== 'Expr' || lit.negated || (lit.with?.length ?? 0) > 0) p.fail('invalid template-string expression');
  const term = lit.term;
  if (term.kind === 'Call' && (term.infix === '=' || term.infix === ':=')) p.fail('invalid template-string expression');
  return renameWildcards(term, p);
}

function parseTemplate(p, token) {
  const { parts, multiline } = token.value;
  const out = [];
  for (const part of parts) {
    if (typeof part === 'string') {
      out.push(part);
      continue;
    }
    out.push(parseSpan(p, part.e));
  }
  const node = { kind: 'Template', text: p.text(token), parts: out, multiline };
  // OPA: a template string cannot head a ref.
  if ((p.at('[') || p.at('.')) && p.adjacent()) p.fail('template string cannot be indexed');
  return node;
}

// --- The node: every way the parts take values, joined. ---

function* evalParts(parts, env, index, acc) {
  if (index === parts.length) {
    yield [templateStringOf(acc), env];
    return;
  }
  const part = parts[index];
  if (typeof part === 'string') {
    yield* evalParts(parts, env, index + 1, [...acc, part]);
    return;
  }
  let any = false;
  for (const [val, e] of evaluate(part, env)) {
    any = true;
    yield* evalParts(parts, e, index + 1, [...acc, val]);
  }
  if (!any) {
    // OPA: an undefined part interpolates as the text "<undefined>", and the template still holds
    // (a builtin error in strict mode still throws, as evaluate() above does before it gets here).
    yield* evalParts(parts, env, index + 1, [...acc, '<undefined>']);
  }
}

function* evalTemplate(node, env) {
  yield* evalParts(node.parts, env, 0, []);
}

// --- The builtin: internal.template_string([parts]) is the same join, over values. A non-array operand is
// OPA's own wording for this builtin: `internal.template_string: invalid argument(s)` (a rego_type_error).

function templateStringBuiltin(args) {
  const arr = args[0];
  if (!Array.isArray(arr)) throw regoError(CODES.evalType, 'internal.template_string: invalid argument(s)');
  return templateStringOf(arr);
}

defineLexeme('$', lexTemplate);
defineSyntax('term', 'template', parseTemplate);
defineNode('Template', evalTemplate);
defineBuiltin('internal.template_string', { fn: templateStringBuiltin });
