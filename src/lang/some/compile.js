// The compile-time half of L022-some. The core this leaf lands over keeps a local by its source name, and the
// `locals` stage (L012) checks a copy of the program, so a `some` declaration needs no renaming here: the
// declaration shadows by the name itself, the evaluator clears any outer binding of it, and this pass adds
// what the core does not know of `some`:
//   - a name referenced, or declared by a `some … in`, above its `some` in the same body is OPA's compile
//     error (`var x referenced above`, `var x declared above`), as is a `some _`, which nothing can use
//     (`declared var _ unused`);
//   - a `some input` or `some data` makes the root document a variable from there on in its scope, the rule
//     head included: a bare mention is rewritten to the variable it is, and a use nothing binds is unsafe;
//   - a `some` literal of the query is dropped, as OPA's result expressions never show one.

import { runChecks } from '../../compiler/modules/checks.js';
import { CODES, regoError } from '../../core/errors.js';
import { compareStrings } from '../../core/value.js';
import { checkRootSafety } from './safety.js';
import { copyOf } from '../../core/respell.js';
import { ROOTS, declaredIn, isComprehension, needsAndGives, patternNames, referencesIn } from './terms.js';

const rescued = new WeakSet();
export const markRescued = (program) => rescued.add(program);

const isAssign = (literal) => literal.kind === 'Expr' && literal.term.kind === 'Call'
  && literal.term.target?.name === 'assign' && literal.term.args.length === 2;

// The bodies nested inside a term (comprehensions), each with the head terms that see its locals.
function nestedInTerm(term, out = []) {
  if (term === null || term === undefined || typeof term !== 'object') return out;
  if (isComprehension(term)) {
    out.push({ body: term.body, head: [term.term, term.key, term.value].filter(Boolean) });
    return out;
  }
  for (const value of Object.values(term)) {
    if (Array.isArray(value)) value.flat().forEach((item) => nestedInTerm(item, out));
    else if (value !== null && typeof value === 'object' && typeof value.kind === 'string') nestedInTerm(value, out);
  }
  return out;
}

// Every name a body declares or assigns at its own level, for a nested scope's starting knowledge.
function bodyNames(body) {
  const names = new Set();
  for (const literal of body) declaredIn(literal).forEach((name) => names.add(name));
  return names;
}

/**
 * What the `some` declarations of `program` refuse, in declaration order: `errors` is [{index, message}] of
 * OPA's compile errors the core does not raise, `declarations` every `some` variable as {name, index}, and
 * `rootSome` whether any `some` declares `input` or `data`. Nothing is rewritten.
 */
export function findings(program) {
  const found = { errors: [], declarations: [], rootSome: false, scopes: [] };
  let seq = 0;
  const fail = (index, message) => found.errors.push({ index, message });

  function scanBody(body, head, initial, inheritedRoots) {
    const roots = new Set(inheritedRoots);
    for (const literal of body) {
      if (literal.kind === 'Some') literal.vars.forEach((v) => { if (ROOTS.has(v.name)) roots.add(v.name); });
    }
    found.scopes.push({ body, head, initial, roots });
    const referenced = new Set();
    const declared = new Set();
    const declaredSome = new Set();
    const assigned = new Set();
    const known = new Set([...initial, ...bodyNames(body)]);
    const nested = (terms, extra = []) => {
      for (const scope of terms.flatMap((term) => nestedInTerm(term))) {
        scanBody(scope.body, scope.head, new Set([...known, ...extra]), roots);
      }
    };
    nested(head);
    for (const literal of body) {
      scanLiteral(literal, { referenced, declared, declaredSome, assigned, known, roots, nested });
    }
  }

  function declareSome(literal, scope) {
    for (const v of literal.vars) {
      const index = seq++;
      found.declarations.push({ name: v.name, index });
      if (ROOTS.has(v.name)) found.rootSome = true;
      if (v.name === '_') fail(index, 'declared var _ unused');
      else if (scope.assigned.has(v.name)) fail(index, `var ${v.name} assigned above`);
      else if (scope.referenced.has(v.name)) fail(index, `var ${v.name} referenced above`);
      else if (scope.declared.has(v.name)) fail(index, `var ${v.name} declared above`);
      scope.declared.add(v.name);
      scope.declaredSome.add(v.name);
    }
  }

  function declarePattern(names, scope) {
    // One `some … in` pattern may name a variable twice (`some x, x in xs`, `some [x, x] in xss`): the
    // pattern declares it once and matching binds it, as OPA reads it; only a declaration above this
    // literal, or an assignment above it, is the error.
    const own = new Set();
    for (const name of names) {
      const index = seq++;
      if (own.has(name)) continue;
      own.add(name);
      if (scope.declared.has(name)) fail(index, `var ${name} declared above`);
      else if (scope.assigned.has(name)) fail(index, `var ${name} assigned above`);
      scope.declared.add(name);
    }
  }

  function scanLiteral(literal, scope) {
    for (const modifier of literal.with ?? []) {
      referencesIn(modifier.value, scope.referenced);
      scope.nested([modifier.value]);
    }
    if (literal.kind === 'Some') return declareSome(literal, scope);
    if (literal.kind === 'SomeIn') {
      referencesIn(literal.domain, scope.referenced);
      scope.nested([literal.domain]);
      return declarePattern([...patternNames(literal.key), ...patternNames(literal.value)], scope);
    }
    if (literal.kind === 'Every') {
      referencesIn(literal.domain, scope.referenced);
      scope.nested([literal.domain]);
      const inner = new Set([...scope.known, ...patternNames(literal.key), ...patternNames(literal.value)]);
      const shadowed = new Set([...patternNames(literal.key), ...patternNames(literal.value)]);
      const roots = new Set([...scope.roots].filter((name) => !shadowed.has(name)));
      return scanBody(literal.body, [], inner, roots);
    }
    if (literal.kind === 'And' || literal.kind === 'Or') {
      scanBody(literal.left, [], scope.known, scope.roots);
      return scanBody(literal.right, [], scope.known, scope.roots);
    }
    if (literal.kind === 'Expr') {
      referencesIn(literal.term, scope.referenced);
      scope.nested([literal.term]);
      if (isAssign(literal)) {
        for (const name of patternNames(literal.term.args[0])) {
          const index = seq++;
          if (scope.declared.has(name) && !scope.assigned.has(name)) {
            // A `:=` of a `some` variable is the core's `declared above`; of a `some … in` variable, this pass's.
            if (!scope.declaredSome.has(name)) fail(index, `var ${name} declared above`);
          }
          scope.assigned.add(name);
        }
      }
    }
    return undefined;
  }

  for (const module of program.modules) {
    for (const rule of module.rules) {
      for (let link = rule; link !== null && link !== undefined; link = link.else) {
        const head = [...link.ref.path, link.key, link.value].filter(Boolean);
        const initial = new Set((link.args ?? []).flatMap((arg) => patternNames(arg)));
        scanBody(link.body, head, initial, new Set());
      }
    }
  }
  scanBody(program.query, [], new Set(), new Set());
  found.errors.sort((a, b) => a.index - b.index);
  return found;
}

// `term` with each bare mention of an active root variable read as that variable. A mention with a path
// (`input.x`) keeps its ref: the evaluator reads a bound local of the head's name before the document.
function rewriteTerm(term, active) {
  if (term === null || term === undefined) return term;
  if (term.kind === 'Ref' && term.path.length === 0 && term.head.kind === 'Var' && active.has(term.head.name)) {
    return { kind: 'Var', name: term.head.name, text: term.text };
  }
  if (isComprehension(term)) {
    const inner = rewriteBody(term.body, active);
    for (const field of ['term', 'key', 'value']) {
      if (term[field]) term[field] = rewriteTerm(term[field], new Set([...active, ...inner]));
    }
    return term;
  }
  if (term.kind === 'Call') {
    term.args = term.args.map((arg) => rewriteTerm(arg, active));
    return term;
  }
  for (const field of ['head', 'path', 'items', 'entries', 'parts']) {
    const value = term[field];
    if (Array.isArray(value)) term[field] = value.map((item) => (Array.isArray(item) ? item.map((x) => rewriteTerm(x, active)) : rewriteTerm(item, active)));
    else if (value !== null && typeof value === 'object' && typeof value.kind === 'string') term[field] = rewriteTerm(value, active);
  }
  return term;
}

// The root variables `body` declares, its literals rewritten from each declaration on; nested bodies inherit
// the active roots, less any their own pattern declares. Answers the roots active at the body's end.
function rewriteBody(body, inherited) {
  const active = new Set(inherited);
  for (const literal of body) {
    for (const modifier of literal.with ?? []) modifier.value = rewriteTerm(modifier.value, active);
    if (literal.kind === 'Some') {
      literal.vars.forEach((v) => { if (ROOTS.has(v.name)) active.add(v.name); });
    } else if (literal.kind === 'SomeIn') {
      literal.domain = rewriteTerm(literal.domain, active);
      patternNames(literal.key).concat(patternNames(literal.value)).forEach((name) => { if (ROOTS.has(name)) active.add(name); });
    } else if (literal.kind === 'Every') {
      literal.domain = rewriteTerm(literal.domain, active);
      const shadowed = new Set([...patternNames(literal.key), ...patternNames(literal.value)]);
      rewriteBody(literal.body, new Set([...active].filter((name) => !shadowed.has(name))));
    } else if (literal.kind === 'And' || literal.kind === 'Or') {
      rewriteBody(literal.left, active);
      rewriteBody(literal.right, active);
    } else if (literal.kind === 'Expr') {
      literal.term = rewriteTerm(literal.term, active);
      if (isAssign(literal)) {
        patternNames(literal.term.args[0]).forEach((name) => { if (ROOTS.has(name)) active.add(name); });
      }
    }
  }
  return active;
}

/** Every bare mention of a `some`-declared root document in `program` read as the variable it is. */
export function rewriteRoots(program) {
  for (const module of program.modules) {
    for (const rule of module.rules) {
      for (let link = rule; link !== null && link !== undefined; link = link.else) {
        const active = rewriteBody(link.body, new Set());
        link.ref.path = link.ref.path.map((segment) => rewriteTerm(segment, active));
        if (link.key) link.key = rewriteTerm(link.key, active);
        if (link.value) link.value = rewriteTerm(link.value, active);
      }
    }
  }
  rewriteBody(program.query, new Set());
}

/**
 * The last word on a compiled program: this leaf's compile errors, the root-variable rewrite and its safety,
 * the query's `some` literals dropped, and, for a program the modules stage refused over a root variable
 * (its checks read `data` as the document), those checks asked again over the rewritten program.
 */
// An object rule's head is read key first, then value (`p[x] := input.b[x]`), so a key variable that only
// the value's ref iteration binds (`some x` in the body, `x` in `input.b[x]`) is bound by one more literal
// at the body's end, unifying the value with a wildcard: the key then reads the variable bound.
function bindHeadKeys(program) {
  const unbound = { isBound: () => false };
  for (const module of program.modules) {
    for (const rule of module.rules) {
      for (let link = rule; link !== null && link !== undefined; link = link.else) {
        if (link.kind !== 'object' || link.key === null || link.value === null) continue;
        const declared = new Set(link.body.flatMap((literal) => (literal.kind === 'Some' ? literal.vars.map((v) => v.name) : [])));
        const wanted = [...needsAndGives(link.key, unbound).required]
          .filter((name) => declared.has(name) && needsAndGives(link.value, unbound).produced.has(name));
        if (wanted.length === 0) continue;
        const eq = {
          kind: 'Call', text: '', infix: '=', target: { kind: 'builtin', name: 'eq' },
          fn: { kind: 'Ref', text: 'eq', head: { kind: 'Var', name: 'eq', text: 'eq' }, path: [] },
          args: [{ kind: 'Var', name: '_$some', text: '_' }, copyOf(link.value)],
        };
        link.body = [...link.body, { kind: 'Expr', text: '', term: eq, negated: false, with: [] }];
      }
    }
  }
}

export function finish(program) {
  const found = findings(program);
  if (found.errors.length > 0) throw regoError(CODES.compile, found.errors[0].message);
  rewriteRoots(program);
  bindHeadKeys(program);
  checkRootSafety(program, found.scopes);
  program.query = program.query.filter((literal) => literal.kind !== 'Some');
  if (rescued.has(program)) {
    const ordered = program.modules
      .map((module, index) => ({ module, name: `module-${index}.rego` }))
      .sort((a, b) => compareStrings(a.name, b.name))
      .map((entry) => entry.module);
    runChecks(ordered, program.tree, program.query);
  }
}
