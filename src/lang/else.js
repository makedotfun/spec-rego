// L017-else: `else` chains on complete rules and functions (DESIGN.md "Rules and documents").
//
// A definition with an `else` chain answers with the first branch that gives a value: the
// definition itself, then each `else` branch in order. A branch gives a value when its body
// holds and its head term is defined under some answer of the body; a body that never holds,
// a head undefined under every answer, and (not strict) a builtin error on the way all leave
// the branch silent and the next branch is tried. Strict, a builtin error stops the query.
//
// Functions reach the chain through core/definitions.js, which asks this leaf's `values`
// when a definition gives nothing. Complete rules are computed by L007-complete, whose
// evaluator answers one `else` level itself; this leaf takes over a complete rule set that
// holds a chain through the context's cache (the way L008-default puts a default there), so
// the whole chain is read here and cached for every later reader. A set with no chain is
// left to L007 untouched.
//
// A keyword that starts a ref (`some.foo`, `false.foo`) is a rule name, not the keyword.
// The literal syntax registered here answers only that ref form (and the plain scalar form
// of `false`/`true`/`null`, which it takes over) and refuses the rest as not implemented,
// which hands the ordinary `some`/`not`/`every` forms back to the parser core's reading.

import { afterStages } from '../core/compile.js';
import { Env } from '../core/env.js';
import { CODES, notImplemented, RegoError, regoError } from '../core/errors.js';
import { evalBody, evaluate, intercept } from '../core/eval.js';
import { defineLexeme, defineRule, defineSyntax } from '../core/registry.js';
import { ASSIGN, INFIX, noteRefHeadKeywords, UNIFY } from '../core/syntax.js';
import { refPathText, textOfCapped } from '../core/text.js';
import { equal } from '../core/value.js';

const isBuiltinError = (err) => err instanceof RegoError
  && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);

// Runs `run`, setting a builtin error aside as the evaluation core does: recorded on the
// context, fatal only when strict. Every other error passes straight through.
function guarded(ctx, run) {
  try {
    run();
  } catch (err) {
    if (!isBuiltinError(err)) throw err;
    ctx.builtinErrors.push(err);
    if (ctx.strict) throw err;
  }
}

// The values one branch gives under `env`: its head's value under every answer of its
// body, `true` for a branch with no head value written.
function branchValues(branch, env) {
  const found = [];
  guarded(env.ctx, () => {
    for (const e of evalBody(branch.body, env)) {
      if (branch.value === null) found.push(true);
      else guarded(env.ctx, () => {
        for (const [value] of evaluate(branch.value, e)) found.push(value);
      });
    }
  });
  return found;
}

// The [value, branch] pairs of the chain starting at `branch`: the first branch that
// gives an accepted value gives all of its accepted values, and no later branch is read.
function* chainEntries(branch, env, accepts = () => true) {
  for (let at = branch; at !== null; at = at.else) {
    const values = branchValues(at, env).filter(accepts);
    if (values.length === 0) continue;
    for (const value of values) yield [value, at];
    return;
  }
}

/** The values of `rule`'s else chain under `env` (core/definitions.js asks, for a function). */
function* values(rule, env, _args, accepts = () => true) {
  for (const [value] of chainEntries(rule.else, env, accepts)) yield value;
}

/** The [value, branch] pairs of `rule`'s else chain under `env`, for conflict attribution. */
function* entries(rule, env, _args) {
  yield* chainEntries(rule.else, env);
}

defineRule('else', { values, entries });

// Complete rule sets holding a chain, computed here and cached on the context.

const hasChain = (rs) => rs.kind === 'complete' && rs.rules.some((rule) => rule.else !== null);

function conflictError(rs, first, differing) {
  const at = ({ rule, value }) => `  ${textOfCapped(value, 80)} at module-${rule.module}.rego:${rule.line}`;
  const lines = [first, ...differing].map(at).join('\n');
  return regoError(CODES.evalConflict, `rule ${refPathText(rs.path)} produced conflicting values:\n${lines}`);
}

function computeComplete(rs, ctx) {
  const per = rs.rules.map((rule) => [...chainEntries(rule, Env.of(ctx))]);
  const answering = per.find((found) => found.length > 0);
  if (answering === undefined) return undefined;
  const first = { rule: answering[0][1], value: answering[0][0] };
  const differing = [];
  for (const found of per) {
    const hit = found.find(([value]) => !equal(value, first.value));
    if (hit !== undefined) differing.push({ rule: hit[1], value: hit[0] });
  }
  if (differing.length > 0) throw conflictError(rs, first, differing);
  return first.value;
}

// Per context: the else rule sets already computed, and the stack of those computing
// now, so a cycle through else rules is OPA's recursion error rather than the stack's.
const states = new WeakMap();

function answerElse(ctx) {
  let state = states.get(ctx);
  if (state === undefined) {
    state = { done: new Set(), stack: [] };
    states.set(ctx, state);
  }
  if (state.installed) return;
  state.installed = true;
  const cache = ctx.cache;
  const has = cache.has.bind(cache);
  cache.has = (rs) => {
    if (rs === null || typeof rs !== 'object' || !hasChain(rs)) return has(rs);
    if (state.done.has(rs)) return true;
    const at = state.stack.indexOf(rs);
    if (at !== -1) {
      const cycle = [...state.stack.slice(at), rs].map((s) => refPathText(s.path)).join(' -> ');
      throw regoError(CODES.recursion, `rule ${refPathText(rs.path)} is recursive: ${cycle}`);
    }
    state.stack.push(rs);
    try {
      cache.set(rs, computeComplete(rs, ctx));
    } finally {
      state.stack.pop();
    }
    state.done.add(rs);
    return true;
  };
}

intercept('node', 'Ref', (ref, env, next) => {
  answerElse(env.ctx);
  return next();
});

// The line each else branch starts at, for a conflict message: the parser records the
// root rule's line only, so a branch's line is found by its text in its module, in order.
afterStages((program) => {
  for (const mod of program.modules) {
    let cursor = 0;
    let delta = null;
    const lineAt = (text) => {
      const at = mod.text.indexOf(text, cursor);
      if (at === -1) return null;
      cursor = at + text.length;
      return mod.text.slice(0, at).split('\n').length;
    };
    for (const rule of mod.rules) {
      const rootLine = lineAt(rule.text);
      if (delta === null && rootLine !== null && Number.isInteger(rule.line)) {
        delta = rule.line - rootLine;
      }
      for (let branch = rule.else; branch !== null; branch = branch.else) {
        const line = lineAt(branch.text);
        branch.line = line === null || delta === null ? rule.line : line + delta;
      }
    }
  }
});

// Keyword-headed refs as literals: `some.foo == 1`, `false.foo == 1`.

function builtinRef(name) {
  return { kind: 'Ref', text: name, head: { kind: 'Var', name, text: name }, path: [] };
}

// The rest of an expression literal whose first term is `term`: infix operators, then an
// `=` or `:=` at the literal's own level, as the parser core reads an expression literal.
function exprLiteral(p, tok, term) {
  let left = term;
  for (;;) {
    const at = p.peek();
    const info = at.type === 'punct' || at.type === 'keyword' ? INFIX[at.value] : undefined;
    if (info === undefined) break;
    p.next();
    const right = p.parseTerm(info.power + 1);
    left = {
      kind: 'Call', text: p.text(tok), fn: builtinRef(info.builtin),
      args: [left, right], target: null, infix: at.value,
    };
  }
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    left = {
      kind: 'Call', text: p.text(tok),
      fn: builtinRef(op.value === ':=' ? ASSIGN : UNIFY),
      args: [left, right], target: null, infix: op.value,
    };
  }
  return { kind: 'Expr', text: p.text(tok), term: left, negated: false, with: [] };
}

function keywordLiteral(p, tok) {
  const scalar = tok.value === 'true' || tok.value === 'false' || tok.value === 'null';
  if (!(p.at('.') && p.adjacent())) {
    if (!scalar) throw notImplemented('L017-else');
    const value = tok.value === 'null' ? null : tok.value === 'true';
    return exprLiteral(p, tok, { kind: 'Scalar', value, text: tok.text });
  }
  const base = {
    kind: 'Ref', text: tok.text,
    head: { kind: 'Var', name: tok.value, text: tok.text }, path: [],
  };
  let term = p.parseRef(base);
  if (p.at('(') && p.adjacent()) {
    p.next();
    const args = [];
    if (!p.accept(')')) {
      for (;;) {
        args.push(p.parseTerm(0));
        if (p.accept(')')) break;
        p.expect(',');
        if (p.accept(')')) break;
      }
    }
    term = p.parseRef({ kind: 'Call', text: p.text(tok), fn: term, args, target: null, infix: null });
  }
  return exprLiteral(p, tok, term);
}

for (const word of ['some', 'not', 'every']) defineSyntax('literal', word, keywordLiteral);
// `false`/`true`/`null` literals are L014-collections'; only the ref form is this leaf's.
for (const word of ['false', 'true', 'null']) defineSyntax('literal', `ref-head:${word}`, keywordLiteral);

// `default.foo`, `else.foo` and `import.foo` rule heads: the parser core eats those keywords
// unconditionally, with no lookahead, so core/syntax.js keys a ref-headed spelling as `ident`
// (noteRefHeadKeywords there). Noting a source happens while it tokenizes, through the lexemes
// of the punctuation a ref head or a genuine keyword form stands next to; the tokens themselves
// are the punctuation tokens the lexer core would have made.
let notedScanner = null;

function punctLexeme(ch) {
  return (s, nl) => {
    if (s !== notedScanner) {
      notedScanner = s;
      noteRefHeadKeywords(s.source);
    }
    const { pos: start, line, col } = s;
    const text = (ch === ':' || ch === '=') && s.peek(1) === '=' ? `${ch}=` : ch;
    for (let i = 0; i < text.length; i++) s.advance();
    return { type: 'punct', value: text, text, start, end: s.pos, line, col, nl };
  };
}

for (const ch of ['.', '{', '(', ':', '=', ',', ';']) defineLexeme(ch, punctLexeme(ch));
