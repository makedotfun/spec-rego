// The vocabulary of Rego v1's syntax (DESIGN.md "Tokens" and "The parser"): the keywords, the punctuation, the
// infix operators with their binding powers, and the key a token's syntax is registered under. The lexer, the parser
// core and every leaf that registers syntax read it here, so they agree on one grammar.

import { infixBuiltin } from './catalogue.js';

/** The keywords of Rego v1. `and` and `or` are keywords only in a module that enables them (DESIGN.md "Tokens"). */
export const KEYWORDS = Object.freeze([
  'as', 'contains', 'default', 'else', 'every', 'false', 'if', 'import', 'in', 'not', 'null', 'package', 'some', 'true',
  'with',
]);

/** The keywords a module turns on by `import rego.v2`, `import future.keywords.and` or `import future.keywords.or`. */
export const LOGIC_KEYWORDS = Object.freeze(['and', 'or']);

/**
 * The punctuation tokens, longest first, so a lexer that takes the first match takes the longest. `.` is not
 * among them: the else leaf registers it as a lexeme, so a keyword heading a ref (`else.foo`) can be told
 * from the keyword itself before the parser asks (noteKeywordRef below).
 */
export const PUNCTUATION = Object.freeze([
  ':=', '==', '!=', '<=', '>=', '=', '<', '>', '+', '-', '*', '/', '%', '&', '|', '{', '}', '[', ']', '(', ')', ',',
  ';', ':',
]);

/**
 * The infix operators of terms, loosest first, as OPA's parser nests them (parseTermIn, parseTermRelation,
 * parseTermOr, parseTermAnd, parseTermArith, parseTermFactor): each binds tighter than the ones above it, and every
 * one is left-associative. `builtin` is the catalogue's builtin the operator calls; `in` is internal.member_2, and
 * `k, v in xs` its three-argument twin internal.member_3, whose parse function is the membership leaf's.
 */
export const INFIX = Object.freeze(
  Object.fromEntries(
    [
      [10, ['in']],
      [20, ['==', '!=', '<', '<=', '>', '>=']],
      [30, ['|']],
      [40, ['&']],
      [50, ['+', '-']],
      [60, ['*', '/', '%']],
    ].flatMap(([power, ops]) => ops.map((op) => [op, Object.freeze({ power, builtin: infixBuiltin(op) })])),
  ),
);

/** The binding power of a term's operands: tighter than every infix operator. */
export const TERM_POWER = 70;

/** The builtin a literal `a := b` calls, and the one `a = b` calls. */
export const ASSIGN = infixBuiltin(':=');
export const UNIFY = infixBuiltin('=');

/** The root documents: a variable of one of these names is a ref (`data`, `input`). */
export const ROOT_DOCUMENTS = Object.freeze(['data', 'input']);

// A keyword immediately before a `.` heads a ref (`default.foo`, `true.foo`), as OPA reads it at a rule
// head and at a literal's head; it is no keyword there. The `.` lexeme notes each such head's place in the
// source being lexed, and tokenKey answers `ident` for it, so `default.foo := 1` is no default rule and a
// rule named `else.foo` after another rule is no `else` chain. A source is lexed whole and parsed before
// the next is lexed, so the notes of one source never answer for another: a new source clears them.
let notedSource = null;
const keywordRefHeads = new Set();

/** Notes a `.` at `dot` in `source`: a keyword ending just before it heads a ref. */
export function noteKeywordRef(source, dot) {
  if (source !== notedSource) {
    notedSource = source;
    keywordRefHeads.clear();
  }
  const head = /[A-Za-z_][A-Za-z0-9_]*$/.exec(source.slice(0, dot));
  if (head !== null && KEYWORDS.includes(head[0])) keywordRefHeads.add(dot - head[0].length);
}

/**
 * The key `token`'s syntax is registered under (core/registry.js): its text for `punct` and `keyword` tokens, else
 * its type; `ident` for a keyword heading a ref. The empty set `set()`, three tokens, is the parser core's to
 * spot: its term key is `set()`.
 */
export function tokenKey(token) {
  if (token.type === 'keyword' && keywordRefHeads.has(token.start)) return 'ident';
  if (token.type === 'punct' || token.type === 'keyword') return token.value;
  return token.type;
}
