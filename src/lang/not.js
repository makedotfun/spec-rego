// L021-not: Negation: `not expr`, undefined as true. Its row is in DESIGN.md "Leaves".
//
// A negated literal holds exactly when the literal itself has no result: the inner call, ref or
// comparison is evaluated as usual and the negation is its absence. The core's reduced reading
// (core/eval.js evalNot) refuses every negated call and `not false`; this leaf takes the
// evaluation of negated literals over and evaluates the inner literal plainly.
//
// `not` takes three shapes after it. A single expression (`not input.a`, `not a = f(1)`), a
// parenthesised one (`not (input.a or input.b)`, where `and`/`or` join literals as OPA's
// logicaland/logicalor do), and a braced body (`not { input.a; input.b }`), which holds the
// block's body and is only a body when the module turns the keyword on (`import
// future.keywords[.not]` or `import rego.v2`); without it `{...}` after `not` is a set or object
// term, as OPA reads it, and a body-looking brace with a comma, a colon or a `|` in it
// is that term, not a body, so it is refused as a parse error. `not` never negates `some` or
// `every`, and never a second `not`.
//
// Safety is the seed's check read over a respelled program (core/respell.js): a negated
// literal's variables may be bound by a later literal of the same body, as OPA reorders bodies,
// so the spelling in not/safety.js moves such a literal after its binders before the check
// runs, and the same move is applied to the program itself once the stages have passed.

import { afterStages } from '../core/compile.js';
import { evalBody, evalLiteral, evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { spelling } from '../core/respell.js';
import { holds } from '../core/value.js';
import { checkNegatedLogic, reorderNegations } from './not/safety.js';
import { checkNotBlockSafety, resolveNotBodies } from './not/blocks.js';

// What the module's imports turn on: the `not` body form, and the logic words. A bare `import
// future.keywords` turns on every future keyword and `import rego.v2` turns on the logic
// words and the body form; `import future.keywords.not` turns on only the body form, and the
// parser core records only the specific `future.keywords.<word>` and `rego.v2` imports, so the
// bare import is read here. The imports stand at the top of the file, so a scan of the token
// stream finds them; a query has no imports and never turns anything on. Cached on the parser.
function importFlags(p) {
  if (p.notFlags !== undefined) return p.notFlags;
  const flags = new Set();
  const tokens = p.tokens;
  for (let i = 0; i + 3 < tokens.length; i += 1) {
    if (tokens[i].value !== 'import' || tokens[i].type !== 'keyword') continue;
    if (tokens[i + 1].value === 'rego' && tokens[i + 2].value === '.' && tokens[i + 3].value === 'v2') {
      flags.add('not-block');
      flags.add('and');
      flags.add('or');
      continue;
    }
    if (tokens[i + 1].value !== 'future' || tokens[i + 2].value !== '.' || tokens[i + 3].value !== 'keywords') continue;
    if (i + 5 >= tokens.length || tokens[i + 4].value !== '.') {
      flags.add('not-block');
      flags.add('and');
      flags.add('or');
    } else if (tokens[i + 5].value === 'not') {
      flags.add('not-block');
    }
  }
  p.notFlags = flags;
  return flags;
}

// Whether the module turns on the `not` body form: `import future.keywords` (all of them),
// `import future.keywords.not`, or `import rego.v2`.
function notBlockEnabled(p) {
  return importFlags(p).has('not-block');
}

// Whether the module turns on a logic word: the parser's own set, or a bare `import
// future.keywords`, which the parser does not record in that set.
function logicEnabled(p, word) {
  return p.logic.has(word) || importFlags(p).has(word);
}

// The `{...}` after `not` is a term (a set, an object, or a comprehension), not a body, when a
// comma, a colon or a `|` stands at its own level: OPA reads it as that term and refuses it in
// an operand position. A semicolon, a newline, an `=` or the closing brace makes it a body.
// The scan tracks every bracket so separators inside a nested term do not count.
function braceIsTerm(p) {
  const tokens = p.tokens;
  let depth = 0;
  for (let i = p.pos; i < tokens.length; i += 1) {
    const value = tokens[i].value;
    if (value === '{' || value === '[' || value === '(') depth += 1;
    else if (value === '}' || value === ']' || value === ')') {
      depth -= 1;
      if (depth === 0) return false;
    } else if (depth === 1 && (value === ',' || value === ':' || value === '|')) {
      return true;
    }
  }
  return false;
}

function logicWord(p, word) {
  const next = p.peek();
  return next.type === 'ident' && next.value === word && logicEnabled(p, word);
}

// One literal, without letting the logic tail of the parser core call the unlanded logic leaf:
// the parser's logic set is cleared while the literal is read and restored after, and this
// leaf joins the literals itself. A parenthesised group is read here too, so `or` and `and`
// inside it are this leaf's, not the term parser's.
function parseOperand(p) {
  if (p.at('(')) {
    const open = p.next();
    const inner = parseLogic(p);
    p.expect(')');
    return { ...inner, text: p.text(open) };
  }
  const kept = [...p.logic];
  p.logic.clear();
  try {
    return p.parseLiteral();
  } finally {
    for (const word of kept) p.logic.add(word);
  }
}

function parseAnd(p) {
  const first = p.peek();
  let left = parseOperand(p);
  for (;;) {
    if (!logicWord(p, 'and')) return left;
    p.next();
    const right = parseOperand(p);
    left = { kind: 'And', left: [left], right: [right], negated: false, with: [], text: p.text(first) };
  }
}

function parseLogic(p) {
  const first = p.peek();
  let left = parseAnd(p);
  for (;;) {
    if (!logicWord(p, 'or')) return left;
    p.next();
    const right = parseAnd(p);
    left = { kind: 'Or', left: [left], right: [right], negated: false, with: [], text: p.text(first) };
  }
}

// The body of a `not { ... }` block: literals joined by `and`/`or`, separated by `;` or a
// newline, as the parser core's body loop does it.
function parseBlockBody(p) {
  const literals = [];
  if (p.at('}')) {
    p.next();
    return literals;
  }
  for (;;) {
    literals.push(parseLogic(p));
    if (p.at('}')) break;
    if (p.accept(';')) {
      if (p.at('}')) p.fail('unexpected trailing semicolon');
    } else if (!p.peek().nl) {
      p.fail('expected ";" or newline between expressions');
    }
  }
  p.expect('}');
  return literals;
}

function parseNot(p, start) {
  if (p.at('{') && notBlockEnabled(p)) {
    if (braceIsTerm(p)) p.fail('`{...}` after `not` must hold expressions');
    p.next();
    return { kind: 'Not', body: parseBlockBody(p), negated: false, with: [], text: p.text(start) };
  }
  if (p.at('(')) {
    const inner = parseOperand(p);
    if (inner.negated) p.fail('unexpected not keyword');
    if (inner.kind === 'Some' || inner.kind === 'SomeIn') p.fail("unexpected some keyword: illegal negation of 'some'");
    if (inner.kind === 'Every') p.fail("unexpected every keyword: illegal negation of 'every'");
    return { ...inner, negated: true, text: p.text(start) };
  }
  const inner = p.parseLiteral();
  if (inner.negated) p.fail('unexpected not keyword');
  if (inner.kind === 'Some' || inner.kind === 'SomeIn') p.fail("unexpected some keyword: illegal negation of 'some'");
  if (inner.kind === 'Every') p.fail("unexpected every keyword: illegal negation of 'every'");
  return { ...inner, negated: true, text: p.text(start) };
}

defineSyntax('literal', 'not', parseNot);

// A negated literal holds exactly when the literal itself has no result. The inner literal is
// evaluated as usual and its bindings are dropped: nothing under a negation binds. A composite
// term after `not` is different: OPA hoists it into an assignment first, so when the term has
// no value the rule fails instead of the negation holding (`not {q}` with `q` undefined is
// undefined, while `not q` is true).
const COMPOSITE_TERMS = new Set([
  'SetTerm', 'ObjectTerm', 'ArrayTerm', 'ArrayCompr', 'SetCompr', 'ObjectCompr', 'Template',
]);

function* evalNegated(literal, env) {
  const inner = { ...literal, negated: false };
  if (COMPOSITE_TERMS.has(inner.term?.kind)) {
    for (const [value, e] of evaluate(inner.term, env)) {
      if (!holds(value)) yield e;
    }
    return;
  }
  const it = evalLiteral(inner, env)[Symbol.iterator]();
  const any = !it.next().done;
  it.return?.();
  if (!any) yield env;
}

intercept('literal', 'Not', (literal, env, next) => {
  if (literal.negated) return evalNegated(literal, env);
  return next();
});

// A negated block holds exactly when its body has no result.
function* evalNotBody(literal, env) {
  const it = evalBody(literal.body, env)[Symbol.iterator]();
  const any = !it.next().done;
  it.return?.();
  if (!any) yield env;
}

defineNode('Not', evalNotBody);

// A disjunction holds for the results of either side.
function* evalOr(literal, env) {
  yield* evalBody(literal.left, env);
  yield* evalBody(literal.right, env);
}

intercept('literal', 'Or', (literal, env) => evalOr(literal, env));

// The safety spelling and the last rewrite: see not/safety.js.
spelling((program) => reorderNegations(program));
afterStages((program) => {
  resolveNotBodies(program);
  reorderNegations(program);
  checkNegatedLogic(program);
  checkNotBlockSafety(program);
});
