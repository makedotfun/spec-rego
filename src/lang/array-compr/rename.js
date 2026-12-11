// A comprehension's declared locals, renamed apart (DESIGN.md "Evaluation": after the locals stage every
// declared local has a name of its own). The locals stage checks a copy and leaves the program's names as
// written, so a `:=` inside a comprehension would otherwise match against the outer binding of its name
// instead of shadowing it (`[y | y := 1]` under `y = 2` is [1]). This leaf renames each local a comprehension
// declares — by `:=`, by `some`, by a `some … in` or `every` pattern — to a name of its own from its
// declaration on, its head included; a reference before the declaration keeps the outer name it had, as OPA's
// rewriteLocalVars leaves it. Only comprehension scopes are renamed: a rule's or query's own locals keep their
// source names, which the result's bindings show. The safety check runs before this, on the names as written.

import { ROOT_DOCUMENTS } from '../../core/syntax.js';
import { clearVarCaches } from './reads.js';
import { isComprehension } from './kinds.js';
import { clearOutsideCache } from './occurrences.js';

let counter = 0;
const freshName = (name) => `${name}$c${counter++}`;

const isRootRef = (term) => term.kind === 'Ref' && term.path.length === 0
  && term.head.kind === 'Var' && ROOT_DOCUMENTS.includes(term.head.name);

const isAssignCall = (term) => term.kind === 'Call'
  && (term.target?.kind === 'builtin' ? term.target.name === 'assign' : term.infix === ':=');

function declareVar(node, env) {
  const fresh = freshName(node.name);
  env.set(node.name, fresh);
  node.name = fresh;
}

// A `:=` or pattern target: its variables declared in `env`, everything else renamed under the declarations
// made so far. A root document named whole (`input := 1`) becomes the variable it declares.
function declarePattern(term, env) {
  if (term.kind === 'Var') {
    declareVar(term, env);
    return term;
  }
  if (isRootRef(term)) {
    const node = { kind: 'Var', name: term.head.name, text: term.text };
    declareVar(node, env);
    return node;
  }
  if (term.kind === 'ArrayTerm') {
    term.items = term.items.map((item) => declarePattern(item, env));
    return term;
  }
  if (term.kind === 'ObjectTerm') {
    for (const entry of term.entries) entry[0] = renameTerm(entry[0], env);
    for (const entry of term.entries) entry[1] = declarePattern(entry[1], env);
    return term;
  }
  return renameTerm(term, env);
}

function renameRef(ref, env) {
  if (isRootRef(ref) && env.has(ref.head.name)) {
    return { kind: 'Var', name: env.get(ref.head.name), text: ref.text };
  }
  if (ref.head.kind === 'Var') {
    if (env.has(ref.head.name)) ref.head.name = env.get(ref.head.name);
  } else ref.head = renameTerm(ref.head, env);
  ref.path = ref.path.map((seg) => renameTerm(seg, env));
  return ref;
}

function renameTerm(term, env) {
  if (term === null || term === undefined) return term;
  switch (term.kind) {
    case 'Var':
      if (env.has(term.name)) term.name = env.get(term.name);
      return term;
    case 'Ref':
      return renameRef(term, env);
    case 'Call':
      term.fn.path = term.fn.path.map((seg) => renameTerm(seg, env));
      term.args = term.args.map((arg) => renameTerm(arg, env));
      return term;
    case 'ArrayTerm':
    case 'SetTerm':
      term.items = term.items.map((item) => renameTerm(item, env));
      return term;
    case 'ObjectTerm':
      term.entries = term.entries.map(([key, value]) => [renameTerm(key, env), renameTerm(value, env)]);
      return term;
    case 'Template':
      term.parts = term.parts.map((part) => (typeof part === 'string' ? part : renameTerm(part, env)));
      return term;
    default:
      if (isComprehension(term)) processComprehension(term, env);
      return term;
  }
}

function processComprehension(node, env) {
  const inner = new Map(env);
  processBody(node.body, inner);
  if (node.kind === 'ObjectCompr') {
    node.key = renameTerm(node.key, inner);
    node.value = renameTerm(node.value, inner);
  } else node.term = renameTerm(node.term, inner);
}

function processLiteral(literal, env) {
  for (const modifier of literal.with ?? []) modifier.value = renameTerm(modifier.value, env);
  switch (literal.kind) {
    case 'Expr': {
      const term = literal.term;
      if (!literal.negated && isAssignCall(term) && term.args.length === 2) {
        term.args[1] = renameTerm(term.args[1], env);
        term.args[0] = declarePattern(term.args[0], env);
      } else literal.term = renameTerm(term, env);
      break;
    }
    case 'Some':
      for (const v of literal.vars) declareVar(v, env);
      break;
    case 'SomeIn':
      literal.domain = renameTerm(literal.domain, env);
      if (literal.key) literal.key = declarePattern(literal.key, env);
      literal.value = declarePattern(literal.value, env);
      break;
    case 'Every': {
      literal.domain = renameTerm(literal.domain, env);
      const inner = new Map(env);
      if (literal.key) literal.key = declarePattern(literal.key, inner);
      literal.value = declarePattern(literal.value, inner);
      processBody(literal.body, inner);
      break;
    }
    case 'And':
    case 'Or':
      processBody(literal.left, new Map(env));
      processBody(literal.right, new Map(env));
      break;
    default:
      break;
  }
}

function processBody(body, env) {
  for (const literal of body) processLiteral(literal, env);
}

// Outside a comprehension scope nothing is renamed; the walk only finds the comprehensions to process, each
// with the declarations of the comprehension scopes around it.
function descendTerm(term, env) {
  if (term === null || term === undefined) return;
  if (isComprehension(term)) {
    processComprehension(term, env);
    return;
  }
  switch (term.kind) {
    case 'Ref':
      if (term.head.kind !== 'Var') descendTerm(term.head, env);
      for (const seg of term.path) descendTerm(seg, env);
      break;
    case 'Call':
      for (const seg of term.fn.path) descendTerm(seg, env);
      for (const arg of term.args) descendTerm(arg, env);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) descendTerm(item, env);
      break;
    case 'ObjectTerm':
      for (const [key, value] of term.entries) {
        descendTerm(key, env);
        descendTerm(value, env);
      }
      break;
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') descendTerm(part, env);
      break;
    default:
      break;
  }
}

function descendLiteral(literal, env) {
  for (const modifier of literal.with ?? []) descendTerm(modifier.value, env);
  switch (literal.kind) {
    case 'Expr':
      descendTerm(literal.term, env);
      break;
    case 'SomeIn':
      descendTerm(literal.domain, env);
      descendTerm(literal.key, env);
      descendTerm(literal.value, env);
      break;
    case 'Every':
      descendTerm(literal.domain, env);
      descendTerm(literal.key, env);
      descendTerm(literal.value, env);
      for (const inner of literal.body) descendLiteral(inner, env);
      break;
    case 'And':
    case 'Or':
      for (const inner of [...literal.left, ...literal.right]) descendLiteral(inner, env);
      break;
    default:
      break;
  }
}

/** Renames the declared locals of every comprehension scope of `program` apart from the names around them. */
export function renameComprehensionLocals(program) {
  const env = new Map();
  for (const mod of program.modules) {
    for (const rule of mod.rules) {
      for (let link = rule; link !== null; link = link.else) {
        for (const arg of link.args ?? []) descendTerm(arg, env);
        for (const seg of link.ref.path) descendTerm(seg, env);
        descendTerm(link.key, env);
        descendTerm(link.value, env);
        for (const literal of link.body) descendLiteral(literal, env);
      }
    }
  }
  for (const literal of program.query) descendLiteral(literal, env);
  clearVarCaches();
  clearOutsideCache();
}
