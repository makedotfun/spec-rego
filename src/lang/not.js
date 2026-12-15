// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Evaluation"). A negated literal holds
// exactly when the literal it negates does not: its term is undefined, or every value it takes is
// `false`, or its explicit body `{ … }` has no way to hold. Nothing the negated literal binds is seen
// outside it, so it answers the env it was given, once, or not at all. An error the inner literal
// raises is raised here too, as OPA does; a builtin error the core already made undefined (not strict)
// simply makes the inner literal not hold.
//
// The explicit body is OPA's not-body: inside `not { … }` and `not ( … )` literals may be joined by
// `and` and `or` (`and` binding tighter), as under `import future.keywords`. That grouping is this
// leaf's, not L037-logic-ops' general `and`/`or`, so it is read here and evaluated here: the core's
// reduced `Or` answers its left side alone.
//
// The core this leaf lands over answers a negated call and `not false` itself, always as not holding,
// so this leaf's evaluator stands in front of it (core/eval.js intercept) and strips `negated` before
// evaluating the rest with evalLiteral. A literal with `with` modifiers is left to the core, which
// applies them and comes back to this evaluator with none left.
//
// Safety: a variable used only inside `not` must be bound outside it, but OPA's safety stage reorders
// the body, so `not a = f(1); a = f(2)` compiles. The modules stage's check runs in source order and
// refuses it; the review below answers that refusal when every negated variable is bound by the rest
// of the same body, moving the negated literals after the literals that bind them (a negated literal
// binds nothing outside itself, so nothing else can depend on its place). A variable bound nowhere
// outside the `not` keeps the refusal, as OPA reports it.

import { checkUnsafe } from '../compiler/modules/safety.js';
import { onStageError } from '../core/compile.js';
import { CODES, RegoError } from '../core/errors.js';
import { evalLiteral, intercept } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { compareStrings } from '../core/value.js';

const builtinRef = (name) => ({ kind: 'Ref', text: name, head: { kind: 'Var', name, text: name }, path: [] });

const isLogicWord = (p, word) => p.peek().type === 'ident' && p.peek().value === word;

// Whether the parenthesised group at the current `(` holds a top-level `and` or `or`, which makes it
// a not-body rather than a parenthesised term.
function groupHasLogic(p) {
  let depth = 0;
  for (let n = 0; ; n += 1) {
    const tok = p.peek(n);
    if (tok.type === 'eof') return false;
    if (tok.value === '(' || tok.value === '[' || tok.value === '{') depth += 1;
    else if (tok.value === ')' || tok.value === ']' || tok.value === '}') {
      depth -= 1;
      if (depth === 0) return false;
    } else if (depth === 1 && tok.type === 'ident' && (tok.value === 'and' || tok.value === 'or')) return true;
  }
}

// One operand of a not-body: a parenthesised group, or one literal. The module's general `and`/`or`
// (L037) is switched off while reading, so the grouping here is the not-body's own.
function parseOperand(p) {
  if (p.at('(') && groupHasLogic(p)) {
    const start = p.next();
    const body = parseNotBody(p, ')');
    return body.length === 1 ? body[0] : { kind: 'And', text: p.text(start), left: body, right: [], negated: false, with: [] };
  }
  const logic = p.logic;
  p.logic = new Set();
  try {
    return p.parseLiteral();
  } finally {
    p.logic = logic;
  }
}

// A not-body up to `close` (consumed): literals separated by `;`, a newline or `and`, and groups of
// those separated by `or`. Answers the body as literals, an `or` group as one `Or` literal.
function parseNotBody(p, close) {
  if (p.at(close)) {
    p.next();
    return [];
  }
  const groups = [[parseOperand(p)]];
  for (;;) {
    if (p.at(close)) break;
    if (isLogicWord(p, 'or')) {
      p.next();
      groups.push([parseOperand(p)]);
    } else if (isLogicWord(p, 'and')) {
      p.next();
      groups[groups.length - 1].push(parseOperand(p));
    } else if (p.accept(';')) {
      if (p.at(close)) p.fail('unexpected trailing semicolon');
      groups[groups.length - 1].push(parseOperand(p));
    } else if (p.peek().nl) {
      groups[groups.length - 1].push(parseOperand(p));
    } else {
      p.fail('expected ";", "and" or "or" between expressions');
    }
  }
  p.expect(close);
  if (groups.length === 1) return groups[0];
  const [first, ...rest] = groups;
  return [{
    kind: 'Or',
    text: groups.flat().map((lit) => lit.text).join(' or '),
    left: first,
    right: rest.length === 1 ? rest[0] : [{
      kind: 'Or',
      text: rest.flat().map((lit) => lit.text).join(' or '),
      left: rest[0],
      right: rest.slice(1).flat(),
      negated: false,
      with: [],
    }],
    negated: false,
    with: [],
  }];
}

// `not` and its literal: an explicit body `not { … }` or `not ( … or … )`, or one expression, an `=`
// or `:=` of it read as the call of `eq` or `assign` as the parser core reads a plain literal.
function parseNot(p, token) {
  if (p.at('{')) {
    p.next();
    const body = parseNotBody(p, '}');
    return { kind: 'Not', text: p.text(token), body, negated: true, with: [] };
  }
  if (p.at('(') && groupHasLogic(p)) {
    p.next();
    const body = parseNotBody(p, ')');
    return { kind: 'Not', text: p.text(token), body, negated: true, with: [] };
  }
  let term = p.parseTerm(0);
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    term = {
      kind: 'Call',
      text: p.text(token),
      fn: builtinRef(op.value === ':=' ? ASSIGN : UNIFY),
      args: [term, right],
      target: null,
      infix: op.value,
    };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

// The envs under which a not-body holds, its `and`/`or` grouping read as written.
function* evalInnerBody(body, env, from = 0) {
  if (from === body.length) {
    yield env;
    return;
  }
  for (const e of evalInner(body[from], env)) yield* evalInnerBody(body, e, from + 1);
}

function* evalInner(literal, env) {
  if (literal.kind === 'And') {
    yield* evalInnerBody([...literal.left, ...literal.right], env);
  } else if (literal.kind === 'Or') {
    yield* evalInnerBody(literal.left, env);
    yield* evalInnerBody(literal.right, env);
  } else {
    yield* evalLiteral(literal, env);
  }
}

function* evalNot(literal, env) {
  const inner = literal.kind === 'Not'
    ? evalInnerBody(literal.body, env)
    : evalLiteral({ ...literal, negated: false }, env);
  const it = inner[Symbol.iterator]();
  const any = !it.next().done;
  it.return?.();
  if (!any) yield env;
}

// ---- the safety review ----

const ROOTS = new Set(['data', 'input']);

// Every variable name under `node`, a ref's head included, `data` and `input` left out.
function varsIn(node, out = new Set()) {
  if (node === null || typeof node !== 'object') return out;
  if (node.kind === 'Var' && !ROOTS.has(node.name)) out.add(node.name);
  for (const [field, value] of Object.entries(node)) {
    if (field === 'target' && node.kind === 'Call') continue;
    if (Array.isArray(value)) for (const item of value) varsIn(item, out);
    else varsIn(value, out);
  }
  return out;
}

// Whether moving `body`'s negated literals to its end makes every negated variable bound outside its
// `not`: each must appear in a non-negated literal of the body or in `bound` (a rule's arguments).
// The body is reordered in place only when it does.
function reorderBody(body, bound) {
  const negated = body.filter((lit) => lit.negated);
  if (negated.length === 0) return true;
  const outside = new Set(bound);
  for (const lit of body) if (!lit.negated) varsIn(lit, outside);
  for (const lit of negated) {
    for (const name of varsIn(lit)) {
      if (!name.startsWith('_$') && !outside.has(name)) return false;
    }
  }
  body.splice(0, body.length, ...body.filter((lit) => !lit.negated), ...negated);
  return true;
}

function reorderRule(rule) {
  const bound = varsIn(rule.args ?? []);
  for (let link = rule; link !== null && link !== undefined; link = link.else) {
    if (!reorderBody(link.body, bound)) return false;
  }
  return true;
}

onStageError((stage, error, program) => {
  if (stage !== 'modules' || error?.code !== CODES.unsafeVar || program.tree === null) return false;
  const rules = program.modules.flatMap((mod) => mod.rules);
  if (!rules.every(reorderRule) || !reorderBody(program.query, new Set())) return false;
  // The refusal stands unless the reordered program is safe whole: another unsafe variable, one the
  // first refusal never reached, is still OPA's error.
  const ordered = program.modules
    .map((mod, idx) => ({ mod, name: `module-${idx}.rego` }))
    .sort((a, b) => compareStrings(a.name, b.name))
    .map((entry) => entry.mod);
  const errors = [];
  checkUnsafe(ordered, program.tree, program.query, errors);
  if (errors.length > 0) throw new RegoError(errors);
  return true;
});

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
intercept('literal', 'Not', (literal, env, next) => (literal.with.length > 0 ? next() : evalNot(literal, env)));
