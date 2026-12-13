// The locals of a body (L004-modules). A name is a local of a rule when it
// is a function argument, a `:=` target, a `some` var, or a builtin call's
// output argument; rule-name resolution skips locals, so a local shadows a
// rule of the same name in its package. A Ref head is a lookup, not a
// binding, so a pattern's Ref head never contributes a local (its path
// segments do).

import { catalogueEntry } from '../../core/catalogue.js';
import { treeNodeAt } from './tree.js';

/** The Var names a pattern binds: a Var binds; a Ref head is a lookup (its path segments bind). */
export function collectPatternVars(term, set) {
  switch (term.kind) {
    case 'Var':
      set.add(term.name);
      break;
    case 'Ref':
      if (term.head.kind !== 'Var') collectPatternVars(term.head, set);
      for (const s of term.path) collectPatternVars(s, set);
      break;
    case 'Call':
      for (const a of term.args) collectPatternVars(a, set);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) collectPatternVars(item, set);
      break;
    case 'ObjectTerm':
      for (const [k, v] of term.entries) {
        collectPatternVars(k, set);
        collectPatternVars(v, set);
      }
      break;
    case 'ArrayCompr':
    case 'SetCompr':
      collectPatternVars(term.term, set);
      break;
    case 'ObjectCompr':
      collectPatternVars(term.key, set);
      collectPatternVars(term.value, set);
      break;
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') collectPatternVars(part, set);
      break;
    default:
      break;
  }
}

/** The output argument of a builtin call (one argument more than the catalogue's arity), or null. */
function builtinOutputArg(call) {
  if (call.fn.kind !== 'Ref' || call.fn.head.kind !== 'Var') return null;
  const segments = [call.fn.head.name];
  for (const s of call.fn.path) {
    if (s.kind !== 'Scalar' || typeof s.value !== 'string') return null;
    segments.push(s.value);
  }
  const entry = catalogueEntry(segments.join('.'));
  if (entry === undefined || call.args.length <= entry.arity) return null;
  return call.args[call.args.length - 1];
}

/** The locals a term holds: a `:=` target's Vars and a builtin call's output argument's Vars. */
function collectTermLocals(term, set) {
  if (term.kind === 'Call') {
    if (term.infix === ':=' && term.args.length > 0) collectPatternVars(term.args[0], set);
    const out = builtinOutputArg(term);
    if (out !== null) collectPatternVars(out, set);
  }
  switch (term.kind) {
    case 'Ref':
      collectTermLocals(term.head, set);
      for (const s of term.path) collectTermLocals(s, set);
      break;
    case 'Call':
      collectTermLocals(term.fn, set);
      for (const a of term.args) collectTermLocals(a, set);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) collectTermLocals(item, set);
      break;
    case 'ObjectTerm':
      for (const [k, v] of term.entries) {
        collectTermLocals(k, set);
        collectTermLocals(v, set);
      }
      break;
    case 'ArrayCompr':
    case 'SetCompr':
      collectTermLocals(term.term, set);
      collectBodyLocals(term.body, set);
      break;
    case 'ObjectCompr':
      collectTermLocals(term.key, set);
      collectTermLocals(term.value, set);
      collectBodyLocals(term.body, set);
      break;
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') collectTermLocals(part, set);
      break;
    default:
      break;
  }
}

/** The locals a body holds: every literal's `:=` targets and builtin output arguments, and `some` vars. */
export function collectBodyLocals(body, set) {
  for (const literal of body) {
    if (literal.kind === 'Some') {
      for (const v of literal.vars) set.add(v.name);
    } else if (literal.kind === 'SomeIn') {
      if (literal.key !== null) collectPatternVars(literal.key, set);
      collectPatternVars(literal.value, set);
      collectTermLocals(literal.domain, set);
    } else if (literal.kind === 'Every') {
      if (literal.key !== null) collectPatternVars(literal.key, set);
      collectPatternVars(literal.value, set);
      collectTermLocals(literal.domain, set);
      collectBodyLocals(literal.body, set);
    } else if (literal.kind === 'And' || literal.kind === 'Or') {
      collectBodyLocals(literal.left, set);
      collectBodyLocals(literal.right, set);
    } else if (literal.kind === 'Expr') {
      collectTermLocals(literal.term, set);
    }
  }
  return set;
}

/** The local names of a rule: its function args and its body's locals. */
export function ruleLocals(rule) {
  const locals = new Set();
  if (rule.args !== null) for (const arg of rule.args) collectPatternVars(arg, locals);
  collectBodyLocals(rule.body, locals);
  return locals;
}

// The term half of the modules stage's safety check (see modules.js).
export const isRootName = (name) => name === 'data' || name === 'input';
export function addAll(set, names) {
  for (const name of names) set.add(name);
  return set;
}
function childTerms(term) {
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') return term.items;
  if (term.kind === 'ObjectTerm') return term.entries.flatMap(([key, value]) => [key, value]);
  if (term.kind === 'Template') return term.parts.filter((part) => typeof part !== 'string');
  return [];
}

/** The variables a pattern binds: bare Vars, never a Ref head or a Ref segment Var. */
export function safetyPatternVars(term, set = new Set()) {
  if (term.kind === 'Var') set.add(term.name);
  else if (term.kind === 'Ref') {
    for (const segment of term.path) if (segment.kind !== 'Var') safetyPatternVars(segment, set);
  } else if (term.kind === 'Call') {
    for (const arg of term.args) safetyPatternVars(arg, set);
  } else if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr') safetyPatternVars(term.term, set);
  else if (term.kind === 'ObjectCompr') safetyPatternVars(term.value, safetyPatternVars(term.key, set));
  else for (const child of childTerms(term)) safetyPatternVars(child, set);
  return set;
}

/** The unsafe variable uses of a pattern: its Ref heads and Ref segment Vars. */
export function safetyPatternUses(term, safe, ctx) {
  if (term.kind === 'Var') return [];
  if (term.kind === 'Ref') {
    const uses = [];
    if (term.head.kind === 'Var') {
      if (!safe.has(term.head.name)) uses.push(term.head.name);
    } else uses.push(...safetyTermUses(term.head, safe, ctx));
    for (const segment of term.path) {
      if (segment.kind === 'Var') {
        if (!safe.has(segment.name)) uses.push(segment.name);
      } else uses.push(...safetyTermUses(segment, safe, ctx));
    }
    return uses;
  }
  if (term.kind === 'Call') return term.args.flatMap((arg) => safetyPatternUses(arg, safe, ctx));

  if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr') return safetyPatternUses(term.term, safe, ctx);
  if (term.kind === 'ObjectCompr') return [term.key, term.value].flatMap((part) => safetyPatternUses(part, safe, ctx));
  return childTerms(term).flatMap((child) => safetyPatternUses(child, safe, ctx));
}

/** The unsafe variable uses of an ordinary term, in source order. */
export function safetyTermUses(term, safe, ctx) {
  switch (term.kind) {
    case 'Var':
      return isRootName(term.name) || ctx.roots.has(term.name) || safe.has(term.name) ? [] : [term.name];
    case 'Ref': {
      const uses = [];
      if (term.head.kind === 'Var') {
        const name = term.head.name;
        if (!isRootName(name) && !ctx.roots.has(name) && !safe.has(name)) uses.push(name);
      } else uses.push(...safetyTermUses(term.head, safe, ctx));
      for (const segment of term.path) if (segment.kind !== 'Var') uses.push(...safetyTermUses(segment, safe, ctx));
      return uses;
    }
    case 'Call': return callUses(term, safe, ctx);
    case 'ArrayCompr':
    case 'SetCompr': return safetyTermUses(term.term, safe, ctx);
    case 'ObjectCompr': return [term.key, term.value].flatMap((part) => safetyTermUses(part, safe, ctx));
    default: return childTerms(term).flatMap((child) => safetyTermUses(child, safe, ctx));
  }
}

/** The variables a term can bind under `safe`: ref segments and call outputs. */
export function safetyTermBinders(term, safe, ctx) {
  const binders = new Set();
  if (term.kind === 'Ref') {
    if (term.head.kind !== 'Var') addAll(binders, safetyTermBinders(term.head, safe, ctx));
    for (const segment of term.path) {
      if (segment.kind === 'Var') binders.add(segment.name);
      else addAll(binders, safetyTermBinders(segment, safe, ctx));
    }
  } else if (term.kind === 'Call') addAll(binders, callBinders(term, safe, ctx));
  else for (const child of childTerms(term)) addAll(binders, safetyTermBinders(child, safe, ctx));
  return binders;
}

/** A call's shape for safety, or null when a type error (not safety) decides it. */
function callParts(term, ctx) {
  const target = term.target;
  if (target === null) return null;
  if (target.kind === 'builtin' && (target.name === 'assign' || target.name === 'eq')) {
    return { kind: target.name, inputs: term.args, output: null };
  }
  if (target.kind === 'builtin' && target.name.startsWith('internal.member_')) {
    return { kind: 'member', inputs: term.args, output: null };
  }
  const arity = target.kind === 'builtin'
    ? catalogueEntry(target.name).arity
    : treeNodeAt(ctx.program.tree, target.path)?.rules?.rules[0]?.args?.length ?? 0;
  if (term.args.length > arity + 1) return null;
  const hasOutput = term.args.length === arity + 1;
  const inputs = hasOutput ? term.args.slice(0, arity) : term.args;
  return { kind: 'call', inputs, output: hasOutput ? term.args[term.args.length - 1] : null };
}

const allSafe = (uses, safe) => uses.every((name) => safe.has(name));

/** The unsafe variable uses of a call, in source order. */
function callUses(term, safe, ctx) {
  const parts = callParts(term, ctx);
  if (parts === null) return [];
  if (parts.kind === 'assign') {
    const [target, value] = parts.inputs;
    return [...safetyPatternUses(target, safe, ctx), ...safetyTermUses(value, safe, ctx)];
  }
  if (parts.kind === 'eq') {
    const [left, right] = parts.inputs;
    const known = new Set([...safe, ...safetyTermBinders(left, safe, ctx), ...safetyTermBinders(right, safe, ctx)]);
    const leftUses = safetyTermUses(left, safe, ctx);
    const rightUses = safetyTermUses(right, safe, ctx);
    const uses = [];
    if (!allSafe(rightUses, known)) uses.push(...leftUses.filter((name) => !known.has(name)));
    if (!allSafe(leftUses, known)) uses.push(...rightUses.filter((name) => !known.has(name)));
    return uses;
  }
  const uses = parts.inputs.flatMap((arg) => safetyTermUses(arg, safe, ctx));
  if (parts.output !== null) uses.push(...safetyPatternUses(parts.output, safe, ctx));
  return uses;
}

/** The variables a call can bind under `safe`. */
function callBinders(term, safe, ctx) {
  const parts = callParts(term, ctx);
  const binders = new Set();
  if (parts === null) return binders;
  if (parts.kind === 'assign') {
    const [target, value] = parts.inputs;
    addAll(binders, safetyTermBinders(value, safe, ctx));
    const known = new Set([...safe, ...binders]);
    if (allSafe(safetyTermUses(value, safe, ctx), known)) addAll(binders, safetyPatternVars(target));
    return binders;
  }
  if (parts.kind === 'eq') {
    const [left, right] = parts.inputs;
    const known = new Set([...safe, ...safetyTermBinders(left, safe, ctx), ...safetyTermBinders(right, safe, ctx)]);
    for (let grew = true; grew;) {
      grew = false;
      for (const [side, other] of [[left, right], [right, left]]) {
        if (!allSafe(safetyTermUses(other, safe, ctx), known)) continue;
        for (const name of safetyPatternVars(side)) {
          if (!known.has(name)) { known.add(name); grew = true; }
        }
      }
    }
    return addAll(binders, [...known].filter((name) => !safe.has(name)));
  }
  for (const arg of parts.inputs) addAll(binders, safetyTermBinders(arg, safe, ctx));
  if (parts.output !== null) {
    const known = new Set([...safe, ...binders]);
    const inputUses = parts.inputs.flatMap((arg) => safetyTermUses(arg, safe, ctx));
    if (allSafe(inputUses, known)) addAll(binders, safetyPatternVars(parts.output));
  }
  return binders;
}
