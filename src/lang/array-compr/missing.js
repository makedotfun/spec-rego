// Which variable of a literal that cannot join its body's safety order OPA reports: the literal's own
// inputs before its outputs, a variable bound from a comprehension before that comprehension's own
// unsafe variables, and a variable bound independently of a comprehension it feeds after them.

import { walk } from '../../core/ast-walk.js';
import { patternVars } from '../../compiler/modules/safety.js';
import { collectPairs } from './eq.js';
import { comprehensionsIn, containsComprehension, isComprehension, patternSetOf } from './kinds.js';
import { literalOutputs } from './refs.js';
import { callArity, capturedIn } from './safety.js';

export function comprBoundVars(literal, tree) {
  const out = new Set();
  const addPattern = (term) => {
    const vars = [];
    patternVars(term, vars);
    for (const name of vars) out.add(name);
  };
  const scan = (term) => {
    walk([term], (node) => {
      if (node.kind === 'Call') {
        const name = node.target?.kind === 'builtin' ? node.target.name : null;
        if (name === 'eq' && node.args.length === 2) {
          for (const [s, t] of collectPairs(node.args[0], node.args[1])) {
            if (isComprehension(t)) addPattern(s);
            if (isComprehension(s)) addPattern(t);
          }
        } else {
          const arity = callArity(node, name, { tree });
          if (arity !== undefined && node.args.length === arity + 1
            && node.args.slice(0, arity).some((arg) => containsComprehension([arg]))) addPattern(node.args[arity]);
        }
      }
      return !isComprehension(node);
    });
  };
  if (literal.negated) return out;
  for (const modifier of literal.with ?? []) scan(modifier.value);
  if (literal.kind === 'Expr') scan(literal.term);
  if (literal.kind === 'SomeIn' && containsComprehension([literal.domain])) {
    if (literal.key) addPattern(literal.key);
    addPattern(literal.value);
  }
  return out;
}

function pairBoundIndependent(literal, name, scope) {
  if (literal.kind !== 'Expr') return false;
  let found = false;
  walk([literal.term], (node) => {
    if (node.kind === 'Call' && node.target?.kind === 'builtin' && node.target.name === 'eq' && node.args.length === 2) {
      for (const [s, t] of collectPairs(node.args[0], node.args[1])) {
        for (const [pattern, term] of [[s, t], [t, s]]) {
          const vars = [];
          patternVars(pattern, vars);
          if (vars.includes(name) && !isComprehension(term)) found = true;
        }
      }
    }
    return !isComprehension(node);
  });
  if (!found) return false;
  return comprehensionsIn([literal.term]).some((compr) => capturedIn(compr, scope).has(name));
}

function pairPatternVars(literal) {
  const out = new Set();
  if (literal.kind !== 'Expr') return out;
  walk([literal.term], (node) => {
    if (node.kind === 'Call' && node.target?.kind === 'builtin' && node.target.name === 'eq' && node.args.length === 2) {
      for (const [x, y] of collectPairs(node.args[0], node.args[1])) {
        for (const side of [x, y]) {
          const vars = [];
          patternVars(side, vars);
          for (const name of vars) out.add(name);
        }
      }
    }
    return !isComprehension(node);
  });
  return out;
}

// In a rule body a lone-variable unification's input is the side that is not its output: the head
// variable's side outputs, else the left side (`i = a` in a rule reports a; `i = x` with head x
// reports i). A query's unification reports in occurrence order.
function ruleEqInput(literal, missing, scope) {
  if (!scope.ruleBody || literal.kind !== 'Expr' || literal.term.kind !== 'Call') return null;
  const term = literal.term;
  if (term.target?.kind !== 'builtin' || term.target.name !== 'eq' || term.args.length !== 2) return null;
  if (term.args[0].kind !== 'Var' || term.args[1].kind !== 'Var') return null;
  const [lhs, rhs] = term.args.map((arg) => arg.name);
  const outVar = scope.headVars.has(rhs) && !scope.headVars.has(lhs) ? rhs : lhs;
  const inVar = outVar === lhs ? rhs : lhs;
  return missing.includes(inVar) ? inVar : null;
}

export function collectMissing(literal, missing, scope, analysis, descend) {
  if (literal.kind === 'SomeIn') {
    const pattern = patternSetOf(literal);
    const domainMissing = missing.filter((name) => !pattern.has(name));
    if (domainMissing.length > 0) return descend() ?? domainMissing[0];
    const patternMissing = [...pattern].filter((name) => !analysis.produced.has(name));
    if (patternMissing.length > 0) return patternMissing[0];
  }
  const ruleEq = ruleEqInput(literal, missing, scope);
  if (ruleEq !== null) return ruleEq;
  const outputs = literalOutputs(literal, scope.tree);
  const pairVars = pairPatternVars(literal);
  const pairFirst = pairVars.has(missing[0]) && !comprBoundVars(literal, scope.tree).has(missing[0]);
  const input = pairFirst ? undefined : missing.find((name) => !outputs.has(name) && !pairVars.has(name));
  if (input !== undefined) {
    if (pairBoundIndependent(literal, input, scope)) return descend() ?? input;
    const deeper = descend();
    if (deeper !== null && deeper.bad === input) return deeper;
    if (deeper !== null && comprehensionsIn([literal.term ?? literal.domain]).some((compr) => capturedIn(compr, scope).has(input))) return deeper;
    return input;
  }
  if (comprBoundVars(literal, scope.tree).has(missing[0])) return missing[0];
  return descend() ?? missing[0];
}

