// Safety of negation (L021-not): a variable a negated literal names must be
// bound by the rest of its body, never by the negation itself, and the
// negated literal runs after the literals that bind it. OPA's compiler
// reorders bodies to that end; the core's own safety check (the modules
// stage) reads a body in source order, so `not a = f(1); a = f(2)` is
// refused there although OPA accepts it. This leaf answers that refusal:
// it reorders each body the way OPA's safety reordering does -- a literal
// whose variables are not yet bound waits, a negated one until the end --
// and lets the compile go on only when every literal found its variables
// bound and every rule head is bound by its body. A variable declared by
// `:=`, `some` or `some … in` after the negated literal that names it is
// no deferral: OPA reports it referenced above its declaration, as it
// reports an assignment inside a negated expression where the core's
// declaration check would say assigned above. The same deferral, of
// negated literals alone so a query that already compiled keeps its
// expression order, runs after the stages over the bodies the modules
// check does not reach: a comprehension's, an `every`'s, an explicit
// body's, before the comprehension leaves check their own safety.

import { checkCalls } from '../../compiler/modules/calls.js';
import { checkRefs } from '../../compiler/modules/refs.js';
import { walk } from '../../core/ast-walk.js';
import { afterStages, onStageError } from '../../core/compile.js';
import { CODES, compileErrors } from '../../core/errors.js';
import {
  declared, isAssign, litBinds, litReady, namesIn, patternNames, requiredNames, termBinds,
} from './analysis.js';

const COMPREHENSIONS = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);

// The names outside `lit` in its body, with the context `outer` around the
// body: what an explicit body captures from. And the names `some` declares
// there, which an explicit body may still bind inside itself.
function outsideNames(body, lit, outer) {
  const names = new Set(outer);
  const someDeclared = new Set();
  for (const other of body) {
    if (other === lit) continue;
    namesIn(other, names);
    if (other.kind === 'Some') other.vars.forEach((v) => someDeclared.add(v.name));
  }
  return { names, someDeclared };
}

function referencedAbove(body, outer, tree) {
  body.forEach((lit, i) => {
    if (!lit.negated) {
      // A negation nested in this literal, in a comprehension or an
      // explicit body, capturing a variable declared after it: unsafe.
      const laterTexts = declared(body.slice(i + 1), true);
      if (laterTexts.size === 0) return;
      walk([lit], (node) => {
        if (node === lit || !node.negated) return true;
        const outside = outsideNames(body, lit, outer);
        for (const name of requiredNames(node, outside.names, tree, outside.someDeclared)) {
          if (!name.startsWith('$') && laterTexts.has(name)) {
            throw compileErrors([{ code: CODES.unsafeVar, message: `var ${name} is unsafe` }]);
          }
        }
        return false;
      });
      return;
    }
    const later = declared(body.slice(i + 1));
    const laterTexts = declared(body.slice(i + 1), true);
    const outside = outsideNames(body, lit, outer);
    for (const name of requiredNames(lit, outside.names, tree, outside.someDeclared)) {
      if (later.has(name) || (!name.startsWith('$') && laterTexts.has(name))) {
        throw compileErrors([{ code: CODES.compile, message: `var ${name} referenced above` }]);
      }
    }
  });
}

// The bodies nested in `lit`, each deferred in its turn; the count of
// literals in them that never found their variables bound.
function nestedBodies(lit, bound, outer, tree) {
  let leftover = 0;
  let unsafe;
  const take = (result) => {
    leftover += result.leftover;
    unsafe ??= result.unsafe;
  };
  walk([lit], (node) => {
    if (COMPREHENSIONS.has(node.kind)) {
      take(defer(node.body, bound, outer, tree, true, 'all'));
      return false;
    }
    if (node.kind === 'Every') {
      const initial = new Set([...bound, ...patternNames(node.key), ...patternNames(node.value)]);
      take(defer(node.body, initial, outer, tree, true, 'all'));
      return false;
    }
    if (node.notBody) {
      take(defer(node.left, bound, outer, tree, true, 'all'));
      return false;
    }
    if (node.kind === 'And' || node.kind === 'Or') {
      take(defer(node.left, bound, new Set([...outer, ...namesIn(node.right, new Set())]), tree, true, 'all'));
      take(defer(node.right, bound, new Set([...outer, ...namesIn(node.left, new Set())]), tree, true, 'all'));
      return false;
    }
    return true;
  });
  return { leftover, unsafe };
}

// `body` reordered in place: in mode 'all' every literal waits until the
// variables it needs are bound; in mode 'negated' only a negated literal
// waits, and to the end of the body. Answers the names bound at the end
// and how many literals never became ready.
function defer(body, initial, outer, tree, checkDeclared, mode) {
  if (checkDeclared) referencedAbove(body, outer, tree);
  const bound = new Set(initial);
  const waiting = [...body];
  const ordered = [];
  let progress = true;
  while (progress && waiting.length > 0) {
    progress = false;
    for (let i = 0; i < waiting.length; i++) {
      const lit = waiting[i];
      const outside = outsideNames(body, lit, outer);
      const ready = mode === 'negated' && !lit.negated
        ? true : litReady(lit, bound, outside.names, tree, outside.someDeclared);
      if (!ready) continue;
      waiting.splice(i, 1);
      i -= 1;
      ordered.push(lit);
      litBinds(lit, tree).forEach((n) => bound.add(n));
      progress = true;
    }
  }
  body.splice(0, body.length, ...ordered, ...waiting);
  let leftover = waiting.length;
  let unsafe;
  const negatedWaiting = waiting.find((lit) => lit.negated);
  if (negatedWaiting !== undefined) {
    const outside = outsideNames(body, negatedWaiting, outer);
    const needed = requiredNames(negatedWaiting, outside.names, tree, outside.someDeclared);
    unsafe = [...needed].find((name) => !bound.has(name));
  }
  const seen = new Set(initial);
  for (const lit of body) {
    const nested = nestedBodies(lit, seen, outsideNames(body, lit, outer).names, tree);
    leftover += nested.leftover;
    unsafe ??= nested.unsafe;
    litBinds(lit, tree).forEach((n) => seen.add(n));
  }
  return { bound, leftover, unsafe };
}

function processRule(rule, tree, mode) {
  const outer = namesIn([rule.ref.path, rule.args, rule.key, rule.value], new Set());
  const initial = new Set();
  (rule.args ?? []).forEach((arg) => patternNames(arg, initial));
  const { bound, leftover, unsafe } = defer(rule.body, initial, outer, tree, true, mode);
  const head = namesIn([rule.ref.path, rule.key, rule.value], new Set());
  const headBinds = new Set();
  [rule.ref.path, rule.key, rule.value].forEach((term) => termBinds(term, tree, headBinds));
  const unbound = [...head].filter((name) => !bound.has(name) && !initial.has(name)
    && !headBinds.has(name) && !name.startsWith('_'));
  const rest = rule.else ? processRule(rule.else, tree, mode) : { leftover: 0 };
  return {
    leftover: leftover + unbound.length + rest.leftover,
    unsafe: unsafe ?? rest.unsafe,
  };
}

function processProgram(program, mode) {
  let leftover = 0;
  let unsafe;
  for (const mod of program.modules) {
    for (const rule of mod.rules) {
      const result = processRule(rule, program.tree, mode);
      leftover += result.leftover;
      unsafe ??= result.unsafe;
    }
  }
  const query = defer(program.query, new Set(), new Set(), program.tree, true, mode);
  return { leftover: leftover + query.leftover, unsafe: unsafe ?? query.unsafe };
}

function hasNegatedAssign(program, name) {
  let found = false;
  walk([...program.modules.flatMap((m) => m.rules), ...program.query], (node) => {
    if (node.kind === 'Expr' && node.negated && isAssign(node)
      && patternNames(node.term.args[0]).has(name)) found = true;
    return !found;
  });
  return found;
}

onStageError((stage, error, program) => {
  if (stage !== 'modules' || program.tree === null) return false;
  if (error?.code === CODES.compile) {
    const name = /^var (\S+) assigned above$/.exec(error.message ?? '')?.[1];
    if (name !== undefined && hasNegatedAssign(program, name)) {
      throw compileErrors([{ code: CODES.compile, message: 'cannot assign vars inside negated expression' }]);
    }
    return false;
  }
  if (error?.code !== CODES.unsafeVar) return false;
  if (processProgram(program, 'all').leftover > 0) return false;
  // The families the modules stage runs after its safety check, which the
  // refusal it just withdrew had kept from running (its recursion check
  // stays the recursion leaf's).
  const rest = [];
  checkCalls(program.modules, program.tree, program.query, rest, 'kinds');
  if (rest.length === 0) checkRefs(program.modules, program.tree, program.query, rest);
  if (rest.length > 0) throw compileErrors(rest);
  return true;
});

afterStages((program) => {
  const { leftover, unsafe } = processProgram(program, 'all');
  if (leftover > 0 && unsafe !== undefined) {
    const name = unsafe.startsWith('_$') ? '_' : unsafe;
    throw compileErrors([{ code: CODES.unsafeVar, message: `var ${name} is unsafe` }]);
  }
});
