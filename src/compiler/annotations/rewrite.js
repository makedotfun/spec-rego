// The replacement of rego.metadata.rule and rego.metadata.chain calls (OPA's RewriteRegoMetadataCalls stage, which
// follows the annotation set) by the value they hold in the rule that holds them: the head, the body and everything nested in them (comprehensions, `every`, `not`, `with` values). An `else`
// branch is a rule of its own, with its own value. A call given an output argument, `rego.metadata.rule(x)`, becomes
// `x = value`.
// Adapted from OPA v1.23.0 (Apache-2.0, Copyright The OPA Authors).

import { CODES, compileErrors } from '../../core/errors.js';
import { clone, rewriteChildren, walk } from '../../core/ast-walk.js';
import { RegoNumber } from '../../core/number.js';
import { ConversionError } from './value.js';

const NAMES = new Set(['rego.metadata.rule', 'rego.metadata.chain']);

const constant = (name) => ({ kind: 'Scalar', value: name, text: JSON.stringify(name) });
const isMetadataCall = (node) => node.kind === 'Call' && node.target?.kind === 'builtin' && NAMES.has(node.target.name);

// A term holding the Rego value `v` (a scalar, an array or an object): what a constant is in the AST.
function termOf(v) {
  if (Array.isArray(v)) return { kind: 'ArrayTerm', text: '[...]', items: v.map(termOf) };
  if (v !== null && typeof v === 'object' && !(v instanceof RegoNumber)) {
    return { kind: 'ObjectTerm', text: '{...}', entries: v.entries().map(([k, x]) => [termOf(k), termOf(x)]) };
  }
  return typeof v === 'string' ? constant(v) : { kind: 'Scalar', value: v, text: String(v instanceof RegoNumber ? v.text : v) };
}

function equality(output, term) {
  const fn = { kind: 'Ref', text: 'eq', head: { kind: 'Var', name: 'eq', text: 'eq' }, path: [] };
  return { kind: 'Call', text: `${output.text} = ${term.text}`, fn, args: [output, term], target: { kind: 'builtin', name: 'eq' }, infix: '=' };
}

// Resolution and local declaration checks see the original operands and modifiers.
// Only resolved metadata builtins participate, including calls written with brackets.
export function hasMetadataCalls(roots, name) {
  let found = false;
  walk(roots, (node) => {
    if (isMetadataCall(node) && (!name || node.target.name === name)) found = true;
    return !found;
  });
  return found;
}

const literal = (term, modifiers = []) => ({ kind: 'Expr', term, text: term.text, negated: false, with: modifiers });

// expandExprTerm lifts nested calls before RewriteRegoMetadataCalls drops surplus operands
// and modifiers. Their refs alone disappear, but lifted calls still run in the original scope.
function discarded(term, ctx, modifiers) {
  walk([term], (child) => {
    if (child.body) return false;
    if (child.kind !== 'Call') return true;
    const result = normalize(child, ctx);
    ctx.support.push(literal(equality(ctx.fresh(), result), clone(modifiers)));
    return false;
  });
}

function operands(call, ctx, modifiers) {
  for (const arg of call.args.slice(1)) discarded(arg, ctx, modifiers);
  call.args = call.args.slice(0, 1).map((arg) => normalize(arg, ctx));
}

function normalize(node, ctx, consumed = false) {
  if (node.kind === 'Expr' && isMetadataCall(node.term)) {
    for (const mod of node.with) discarded(mod.value, ctx, []);
    operands(node.term, ctx, node.with);
    node.negated = false;
    node.with = [];
  } else if (isMetadataCall(node) && node.args.length > 0) {
    operands(node, ctx, []);
    // A call used as another call's operand has a generated result variable.
    // Supplying an explicit output leaves that generated result unbound.
    if (consumed) {
      ctx.support.push(literal(node));
      return ctx.fresh(true);
    }
    return equality(node.args[0], { ...node, args: [] });
  } else if (Array.isArray(node.body)) {
    const body = node.body;
    node.body = [];
    const inner = { ...ctx, support: [] };
    const closure = node.kind.endsWith('Compr') || node.kind === 'Every';
    rewriteChildren(node, (child) => normalize(child, inner, closure));
    for (const expr of body) {
      const local = { ...ctx, support: [] };
      const outer = normalize(expr, local);
      // Type diagnostics follow the outer expression’s earlier source location.
      node.body.push(outer, ...local.support);
      if (local.support.length) ctx.lifts.push({ body: node.body, outer, support: local.support });
    }
    node.body.push(...inner.support);
  } else {
    const needsValue = consumed || ['Call', 'Ref', 'SomeIn'].includes(node.kind);
    rewriteChildren(node, (child) => normalize(child, ctx, needsValue));
  }
  return node;
}

function rewriteRules(modules, set, errors) {
  set.lifts = [];
  let index = 0;
  const fresh = (unbound = false) => {
    if (unbound) set.unbound = true;
    const name = `~metadata$${index++}`;
    return { kind: 'Var', name, text: name, unbound };
  };
  for (const mod of modules) {
    for (const rule of mod.rules) {
      if (!hasMetadataCalls([rule])) continue;
      normalize(rule, { fresh, support: [], lifts: set.lifts });
      rewriteRule(rule, set, errors);
    }
  }
}

// OPA's unifier follows array and object values for assignment outputs.
// Closures check their own variables. Sets and object keys do not bind.
function unboundResult(term) {
  if (term.kind === 'ObjectTerm') return term.entries.some(([, value]) => unboundResult(value));
  if (term.kind === 'ArrayTerm') return term.items.some(unboundResult);
  if (term.kind === 'SetTerm') return false;
  let missing = false;
  walk([term], (node) => {
    if (node.unbound) missing = true;
    return !missing && !node.body;
  });
  return missing;
}

// Generated outputs have no user-facing name. OPA reports ordinary unsafe vars first.
export function reviewOutputs(error) {
  const visible = error.errors.filter((e) => !e.message.startsWith('var ~metadata$'));
  if (visible.length === error.errors.length) return;
  if (visible.length) throw compileErrors(visible);
  throw compileErrors([{ code: CODES.unsafeVar, message: 'expression is unsafe' }]);
}

// A generated binding preserves the inferred type while the ref printer sees the call's
// canonical spelling. Parentheses make this name disjoint from every source variable.
function replaceIn(node, values, bindings) {
  // OPA lowers assignments into equality after resolving locals. A missing generated
  // result makes both sides unsafe, including any names introduced by the assignment.
  if (node.target?.name === 'assign' && node.args.length === 2 && unboundResult(node.args[1])) {
    return equality(node.args[0], replaceIn(node.args[1], values, bindings));
  }
  if (node.kind === 'Ref' && isMetadataCall(node.head)) {
    const name = node.head.target.name;
    const text = `${name}()`;
    node.head = { kind: 'Var', name: text, text };
    if (!bindings.has(name)) {
      const term = equality({ ...node.head }, termOf(values[name]));
      bindings.set(name, literal(term));
    }
  }
  if (isMetadataCall(node)) {
    const term = termOf(values[node.target.name]);
    return node.args.length === 0 ? term : equality(replaceIn(node.args[0], values, bindings), term);
  }
  rewriteChildren(node, (child) => replaceIn(child, values, bindings));
  return node;
}

// The values of the calls under `rule`, `rule.else` included: OPA computes them for the head rule, and so refuses a
// bad annotation, whichever branch of the chain holds the call.
function valuesOf(rule, set) {
  const values = {};
  if (hasMetadataCalls([rule], 'rego.metadata.chain')) values['rego.metadata.chain'] = set.chainValue(rule);
  if (hasMetadataCalls([rule], 'rego.metadata.rule')) values['rego.metadata.rule'] = set.ruleValue(rule);
  return values;
}

// One rule of a chain: its own head and body, never the `else` that hangs off it.
function rewriteRule(rule, set, errors) {
  const next = rule.else;
  try {
    const values = valuesOf(rule, set);
    rule.else = null;
    const bindings = new Map();
    rewriteChildren(rule, (child) => replaceIn(child, values, bindings));
    rule.body.unshift(...bindings.values());
  } catch (error) {
    if (!(error instanceof ConversionError)) throw error;
    errors.push(error);
  }
  rule.else = next;
  if (next !== null) rewriteRule(next, set, errors);
}

const order = (a, b) => (a.file === b.file ? a.row - b.row : a.file < b.file ? -1 : 1);

/** Replaces the metadata calls of every rule of `program`; throws the compile errors of the annotations it cannot convert. */
export function rewriteMetadataCalls(program) {
  const set = program.annotationSet;
  const errors = [];
  rewriteRules(program.modules, set, errors);
  if (errors.length === 0) return;
  const places = errors.map((e) => ({ file: e.at.file, row: e.at.row, code: CODES.compile, message: e.message }));
  throw Object.assign(compileErrors(places.sort(order)), { at: places[0] });
}
