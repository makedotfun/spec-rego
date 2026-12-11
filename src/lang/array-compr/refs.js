// What a literal binds and reads, for the array-compr leaf's locals and collection walks: a literal's
// outputs (unification and assignment patterns, a call's output pattern, a ref's key variables), the
// variables it reads (value positions and comprehension captures), the variables it assigns, and the
// pattern variables its unifications bind once earlier bindings are known.

import { walk } from '../../core/ast-walk.js';
import { patternVars } from '../../compiler/modules/safety.js';
import { collectPairs, compatible } from './eq.js';
import { comprehensionsIn, isComprehension } from './kinds.js';
import { callArity } from './safety.js';
import { termVars, readVars } from './reads.js';

// The variables a literal binds once its inputs are bound: unification and assignment patterns, a call's output
// pattern, a ref's key variables. OPA reports a literal's unsafe inputs before its outputs (`a = [x | x = 1]`
// then `x = a[0]` reports x, the captured input, before a).
function termOutputs(term, tree, out) {
  walk([term], (node) => {
    if (node.kind === 'Call') {
      const name = node.target?.kind === 'builtin' ? node.target.name : null;
      if (name === 'eq' && node.args.length === 2) {
        // A variable occurring on both sides is an input of the unification, not an output of it
        // (`[z, v] = {"k": v}` reports v before z); a lone variable is an output only against a value
        // term, not against a composite pattern (`[b, z] = v` reports v before b).
        const VALUE = new Set(['Ref', 'Call', 'ArrayCompr', 'SetCompr', 'ObjectCompr']);
        for (const [side, other] of [[node.args[0], node.args[1]], [node.args[1], node.args[0]]]) {
          if (side.kind === 'Var' && !VALUE.has(other.kind)) continue;
          const vars = [];
          patternVars(side, vars);
          const otherVars = new Set();
          termVars(other, otherVars);
          for (const v of vars) if (!otherVars.has(v)) out.push(v);
        }
      } else if (name === 'assign') patternVars(node.args[0], out);
      else {
        const arity = callArity(node, name, { tree });
        if (arity !== undefined && node.args.length === arity + 1) patternVars(node.args[arity], out);
      }
    } else if (node.kind === 'Ref') {
      for (const seg of node.path) {
        if (seg.kind === 'Var') out.push(seg.name);
        else patternVars(seg, out);
      }
    }
    return !isComprehension(node);
  });
}

export function literalOutputs(literal, tree) {
  const out = [];
  if (literal.negated) return new Set(out);
  for (const modifier of literal.with ?? []) termOutputs(modifier.value, tree, out);
  switch (literal.kind) {
    case 'Expr':
      termOutputs(literal.term, tree, out);
      break;
    case 'SomeIn':
      termOutputs(literal.domain, tree, out);
      if (literal.key) patternVars(literal.key, out);
      patternVars(literal.value, out);
      break;
    case 'Every':
      termOutputs(literal.domain, tree, out);
      break;
    case 'And':
    case 'Or':
      for (const side of [literal.left, literal.right]) {
        for (const inner of side) for (const name of literalOutputs(inner, tree)) out.push(name);
      }
      break;
    default:
      break;
  }
  return new Set(out);
}

// The variables a literal binds from a comprehension's value: pattern variables unified against a term
// holding a comprehension, a call's output pattern when an argument holds one, a `some … in` pattern over
// such a domain. OPA reports such a variable before the comprehension's own unsafe variables (`x = [y | y = x]`
// reports x), and a comprehension's before a variable bound independently of it (`[x, y] = [1, [z | z = x]]`
// reports z, the head variable, before x).

// The variables a literal reads: value-position occurrences (pattern positions bind rather than read).
// A comprehension's captures are not reads here: safety reorders the enclosing scope to bind them, and
// a capture of a name declared later in that scope is no reference above (`z = [b | i = false]; i := 1`
// is unsafe b, not a locals error). An assignment's right side reads whole, captures included, so
// `x := [y | y = x]` reads x.
export function readRefsOf(literal, tree) {
  const out = new Set();
  for (const modifier of literal.with ?? []) readVars(modifier.value, out);
  if (literal.kind === 'Expr') {
    const term = literal.term;
    if (literal.negated) {
      termVars(term, out);
      for (const name of captureRefsOf(literal)) out.delete(name);
    }
    else if (term.kind === 'Call' && term.target?.kind === 'builtin' && term.target.name === 'assign') readVars(term.args[1], out);
    else readVars(term, out);
  } else if (literal.kind === 'SomeIn' || literal.kind === 'Every') {
    readVars(literal.domain, out);
  } else if (literal.kind === 'And' || literal.kind === 'Or') {
    for (const side of [literal.left, literal.right]) {
      for (const inner of side) for (const name of readRefsOf(inner, tree)) out.add(name);
    }
  }
  return out;
}

// The variables a literal reads through a comprehension's captures (an assignment's right side
// included): a capture reference answers in the comprehension's phase, not the enclosing locals'.
export function captureRefsOf(literal) {
  const out = new Set();
  const terms = [...(literal.with ?? []).map((modifier) => modifier.value)];
  if (literal.kind === 'Expr') terms.push(literal.term);
  else if (literal.kind === 'SomeIn' || literal.kind === 'Every') terms.push(literal.domain);
  else if (literal.kind === 'And' || literal.kind === 'Or') {
    for (const side of [literal.left, literal.right]) {
      for (const inner of side) for (const name of captureRefsOf(inner)) out.add(name);
    }
    return out;
  }
  for (const compr of comprehensionsIn(terms)) {
    const vars = new Set();
    termVars(compr, vars);
    for (const name of vars) out.add(name);
  }
  return out;
}

// The variables an assignment's right side reads: they answer to a later `some … in` declaration of
// the name (`y := count(z); some z in [1, 2]` reports z above), as other reads do not.
export function assignRhsRefsOf(literal) {
  const out = new Set();
  if (literal.kind === 'Expr' && literal.term.kind === 'Call' && literal.term.target?.kind === 'builtin' && literal.term.target.name === 'assign') {
    readVars(literal.term.args[1], out);
  } else if (literal.kind === 'And' || literal.kind === 'Or') {
    for (const side of [literal.left, literal.right]) {
      for (const inner of side) for (const name of assignRhsRefsOf(inner)) out.add(name);
    }
  }
  return out;
}

// The variables a `some … in` or `every` domain reads: a domain read answers to a later `some … in`
// declaration of the name (`some b in x; some x in input.xs` reports x above), as other reads do not.
export function domainRefsOf(literal) {
  const out = new Set();
  if (literal.kind === 'SomeIn' || literal.kind === 'Every') readVars(literal.domain, out);
  else if (literal.kind === 'And' || literal.kind === 'Or') {
    for (const side of [literal.left, literal.right]) {
      for (const inner of side) for (const name of domainRefsOf(inner)) out.add(name);
    }
  }
  return out;
}

// The pattern variables a literal's unifications bind once the variables bound before it are known
// (`{"k": 2} = b` binds b; `b = v` binds neither): pairs wait for one another, and a pair whose kinds
// cannot match binds nothing. Locals reads these as bound from the literal on.
export function eqBoundVars(literal, bound) {
  const out = new Set();
  if (literal.kind !== 'Expr' || literal.negated) return out;
  const known = new Set([...bound, 'data', 'input']);
  const pairs = [];
  walk([literal.term], (node) => {
    if (node.kind === 'Call' && node.target?.kind === 'builtin' && node.target.name === 'eq' && node.args.length === 2) {
      pairs.push(...collectPairs(node.args[0], node.args[1]));
    }
    return !isComprehension(node);
  });
  for (let progress = true; progress;) {
    progress = false;
    for (const [x, y] of pairs) {
      for (const [side, other] of [[x, y], [y, x]]) {
        if (!compatible(side, other)) continue;
        const vars = new Set();
        termVars(other, vars);
        const pat = [];
        patternVars(other, pat);
        const ready = other.kind === 'Var' ? known.has(other.name) : [...vars].every((name) => known.has(name) || pat.includes(name));
        if (!ready) continue;
        const sideVars = [];
        patternVars(side, sideVars);
        for (const name of sideVars) {
          if (!known.has(name)) {
            known.add(name);
            out.add(name);
            progress = true;
          }
        }
      }
    }
  }
  return out;
}

