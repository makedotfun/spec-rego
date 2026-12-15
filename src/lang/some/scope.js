// The declared scope of a `some` (leaf L022-some), marked once the compile stages have passed. The core this
// leaf lands over reads a local by its source name, so two parts of the scope need marking here: a comparison
// whose one side needs a declared variable the other side's ref generates (`some foo; foo == input.foos[foo]`)
// is marked `generating`, for some.js to run the generating side first, as OPA's safety order does; and a
// declared `input` or `data` is the local from the declaration on, not the root document (a bare mention
// becomes the variable, a ref under it is marked `localRoots`, and a mention nothing binds is unsafe).
//
// The same reading on a copy with the declared roots renamed apart is a spelling (core/respell.js): the
// compiler's recursion check reads a declared `data` as the document and calls its rule recursive, so that
// refusal stands only if the respelled program still has a cycle of data refs.

import { checkCalls } from '../../compiler/modules/calls.js';
import { checkRefs } from '../../compiler/modules/refs.js';
import { children } from '../../core/ast-walk.js';
import { afterStages, onStageError } from '../../core/compile.js';
import { CODES, compileErrors, regoError } from '../../core/errors.js';
import { copyOf, spelling } from '../../core/respell.js';
import { ROOT_DOCUMENTS } from '../../core/syntax.js';

/** Comparison calls in a declared scope that may need their generating side first. */
export const generating = new WeakSet();
/** Refs under a declared root document, which read the local rather than the document. */
export const localRoots = new WeakSet();

const COMPARISONS = new Set(['equal', 'neq', 'lt', 'lte', 'gt', 'gte']);
const COMPREHENSIONS = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);
const isRootName = (name) => ROOT_DOCUMENTS.includes(name);
const isRootRef = (node, roots) => node.kind === 'Ref' && node.head.kind === 'Var' && roots.has(node.head.name);

// The variable names mentioned under `node`, a call's function name aside.
function mentioned(node, out = new Set()) {
  if (node === null || typeof node !== 'object') return out;
  if (node.kind === 'Var') out.add(node.name);
  for (const child of children(node)) {
    if (node.kind === 'Call' && child === node.fn) continue;
    mentioned(child, out);
  }
  return out;
}

// One body's declared-root account: the names its mentions need bound and the names it binds. A nested body's
// account answers to its parent's, whose bindings it sees; its own bindings do not leak out.
function account(parent) {
  const record = { parent, children: [], required: new Set(), produced: new Set() };
  if (parent !== null) parent.children.push(record);
  return record;
}

// `name`, a declared root, mentioned in `record`'s body: bound there when `pattern`, needed bound otherwise.
function note(record, name, pattern) {
  if (record !== null) (pattern ? record.produced : record.required).add(name);
}

// `node` read in a scope declaring `declared` (every `some` name around it) and `roots` (the declared root
// documents in force where it stands), under `record`'s account. In a spelling (`spell`) a declared root is
// renamed apart in the copy, so a check that reads it as the document sees the local it is. `pattern` marks a
// place that binds: a unification or assignment target, a call's output argument, a ref's variable segment.
function visitTerm(node, declared, roots, record, spell, pattern = false) {
  if (node === null || typeof node !== 'object') return;
  const visit = (child, childPattern = false) => visitTerm(child, declared, roots, record, spell, childPattern);
  if (node.kind === 'Var') {
    if (roots.has(node.name)) {
      note(record, node.name, pattern);
      if (spell) node.name = `${node.name}$declared`;
    }
    return;
  }
  if (isRootRef(node, roots)) {
    visitRootRef(node, record, spell, pattern, visit);
    return;
  }
  if (COMPREHENSIONS.has(node.kind)) {
    const inner = visitBody(node.body, declared, roots, record, spell);
    for (const field of ['term', 'key', 'value']) {
      if (node[field]) visitTerm(node[field], inner.declared, inner.roots, inner.record, spell);
    }
    return;
  }
  if (node.kind === 'Call') {
    visitCall(node, declared, roots, record, spell, visit);
    return;
  }
  visitComposite(node, pattern, visit);
}

// A ref headed by a declared root document: bare, it becomes the variable it is; under a path, it reads the
// local (marked, or renamed apart in a spelling).
function visitRootRef(node, record, spell, pattern, visit) {
  const { name } = node.head;
  if (node.path.length === 0) {
    note(record, name, pattern);
    node.kind = 'Var';
    node.name = spell ? `${name}$declared` : name;
    delete node.head;
    delete node.path;
    return;
  }
  note(record, name, false);
  if (spell) node.head = { ...node.head, name: `${name}$declared` };
  else localRoots.add(node);
  for (const segment of node.path) visit(segment, isSegmentVar(segment));
}

const isSegmentVar = (segment) =>
  segment.kind === 'Var' || (segment.kind === 'Ref' && segment.path.length === 0);

// A ref, a composite term, or any other node: its parts, a pattern's binding places kept.
function visitComposite(node, pattern, visit) {
  if (node.kind === 'Ref') {
    if (node.head.kind !== 'Var') visit(node.head);
    for (const segment of node.path) visit(segment, isSegmentVar(segment));
  } else if (node.kind === 'ArrayTerm' || node.kind === 'SetTerm') {
    for (const item of node.items) visit(item, pattern);
  } else if (node.kind === 'ObjectTerm') {
    for (const [key, value] of node.entries) {
      visit(key);
      visit(value, pattern);
    }
  } else {
    for (const child of children(node)) visit(child);
  }
}

function visitCall(node, declared, roots, record, spell, visit) {
  const name = node.target?.kind === 'builtin' ? node.target.name : null;
  if (COMPARISONS.has(name) && node.args.length >= 2) {
    const inA = mentioned(node.args[0]);
    const inB = mentioned(node.args[1]);
    if ([...declared].some((declaredName) => inA.has(declaredName) && inB.has(declaredName))) {
      generating.add(node);
    }
  }
  node.args.forEach((arg, i) => {
    // A unification binds either side's pattern; an assignment its target; any other call its output argument,
    // written last. A declared root in one of those places is bound by the call, not needed by it.
    const binds = name === 'eq' || (name === 'assign' && i === 0)
      || (name !== 'assign' && !COMPARISONS.has(name) && i === node.args.length - 1 && node.args.length > 1);
    visit(arg, binds);
  });
}

// A body read in the scope around it; answers the scope its head (or a comprehension's term) is read in: every
// name the body declares, wherever the declaration stands in it, and the body's account.
function visitBody(body, declared, roots, parent, spell) {
  const here = new Set(declared);
  const hereRoots = new Set(roots);
  for (const literal of body) {
    if (literal.kind === 'Some') {
      for (const v of literal.vars) {
        here.add(v.name);
        if (isRootName(v.name)) hereRoots.add(v.name);
      }
    }
  }
  const record = account(parent);
  const inForce = new Set(roots);
  for (const literal of body) {
    visitLiteral(literal, here, inForce, record, spell);
    if (literal.kind === 'Some') {
      for (const v of literal.vars) {
        if (isRootName(v.name)) {
          inForce.add(v.name);
          if (spell) v.name = `${v.name}$declared`;
        }
      }
    }
  }
  return { declared: here, roots: hereRoots, record };
}

function visitLiteral(literal, declared, roots, record, spell) {
  for (const modifier of literal.with ?? []) visitTerm(modifier.value, declared, roots, record, spell);
  if (literal.kind === 'Every') {
    visitTerm(literal.domain, declared, roots, record, spell);
    const inner = visitBody(literal.body, declared, roots, record, spell);
    for (const term of [literal.key, literal.value]) {
      if (term) visitTerm(term, declared, roots, inner.record, spell, true);
    }
  } else if (literal.kind === 'And' || literal.kind === 'Or') {
    visitBody(literal.left, declared, roots, record, spell);
    visitBody(literal.right, declared, roots, record, spell);
  } else if (literal.kind === 'SomeIn') {
    visitTerm(literal.domain, declared, roots, record, spell);
    for (const term of [literal.key, literal.value]) {
      if (term) visitTerm(term, declared, roots, record, spell, true);
    }
  } else if (literal.kind !== 'Some') {
    visitTerm(literal.term, declared, roots, record, spell);
  }
}

function visitRule(rule, spell) {
  const scope = visitBody(rule.body, new Set(), new Set(), null, spell);
  for (const segment of rule.ref.path) visitTerm(segment, scope.declared, scope.roots, scope.record, spell);
  if (rule.key) visitTerm(rule.key, scope.declared, scope.roots, scope.record, spell);
  if (rule.value) visitTerm(rule.value, scope.declared, scope.roots, scope.record, spell);
  if (rule.else) visitRule(rule.else, spell);
  return scope.record;
}

// Every body's account of the program, modules first and the query last, nested bodies through their parents.
export function visitProgram(program, spell) {
  const records = [];
  const roots = [];
  for (const module of program.modules) for (const rule of module.rules) roots.push(visitRule(rule, spell));
  roots.push(visitBody(program.query, new Set(), new Set(), null, spell).record);
  const gather = (record) => {
    records.push(record);
    for (const child of record.children ?? []) gather(child);
  };
  for (const record of roots) gather(record);
  return records;
}

// A declared root nothing in its scope binds is unsafe, as a declared variable of any other name is.
function checkRoots(records) {
  const producedIn = (record, name) =>
    record !== null && (record.produced.has(name) || producedIn(record.parent, name));
  for (const record of records) {
    for (const name of record.required) {
      if (!producedIn(record, name)) throw regoError(CODES.unsafeVar, `var ${name} is unsafe`);
    }
  }
}

afterStages((program) => {
  checkRoots(visitProgram(program, false));
});

spelling((program) => {
  visitProgram(program, true);
});

// Whether any body of the program declares a root document (`data`, or either root
// when `names` is null) with a `some`.
export function declaresRoot(body, names = null) {
  return body.some((literal) =>
    (literal.kind === 'Some' && literal.vars.some((v) => isRootName(v.name) && (names === null || names.has(v.name))))
    || (literal.kind === 'Every' && declaresRoot(literal.body, names))
    || ((literal.kind === 'And' || literal.kind === 'Or')
      && (declaresRoot(literal.left, names) || declaresRoot(literal.right, names))));
}

const declaresData = (body) => declaresRoot(body, new Set(['data']));

// The data refs under `node`, a declared `data` already renamed apart in the copy this reads.
function dataRefs(node, out = []) {
  if (node === null || typeof node !== 'object') return out;
  if (node.kind === 'Ref' && node.head.kind === 'Var' && node.head.name === 'data') out.push(node);
  for (const child of children(node)) dataRefs(child, out);
  return out;
}

// Whether the respelled program still has a cycle of rules reading rules through `data`.
function stillRecursive(program) {
  const rules = [];
  for (const module of program.modules) {
    const pkg = module.package.path.map((segment) => segment.value);
    for (const rule of module.rules) {
      for (let link = rule; link !== null && link !== undefined; link = link.else) {
        const path = [...pkg, link.ref.head.name];
        for (const segment of link.ref.path) {
          if (segment.kind !== 'Scalar') break;
          path.push(segment.value);
        }
        rules.push({ path, refs: [link.ref, link.key, link.value, ...link.body].flatMap((node) => dataRefs(node)) });
      }
    }
  }
  const reads = (ref, path) => ref.path.every((segment, i) =>
    i >= path.length || segment.kind !== 'Scalar' || segment.value === path[i]);
  const edges = rules.map((rule) =>
    rules.flatMap((other, i) => (rule.refs.some((ref) => reads(ref, other.path)) ? [i] : [])));
  const state = new Array(rules.length).fill(0);
  const cyclic = (at) => {
    state[at] = 1;
    for (const next of edges[at]) {
      if (state[next] === 1 || (state[next] === 0 && cyclic(next))) return true;
    }
    state[at] = 2;
    return false;
  };
  return rules.some((_, i) => state[i] === 0 && cyclic(i));
}

// The recursion check reads a declared `data` as the root document: its refusal is none of OPA's when the
// respelled program has no cycle, and the checks it cut short (call kinds, refs) are run on the copy instead.
onStageError((stage, error, program) => {
  if (stage !== 'modules' || error?.code !== CODES.recursion || program.tree === null) return false;
  const declares = program.modules.some((module) => module.rules.some((rule) => declaresData(rule.body)));
  if (!declares) return false;
  const copy = { modules: copyOf(program.modules), query: copyOf(program.query), tree: program.tree };
  visitProgram(copy, true);
  if (stillRecursive(copy)) return false;
  const errors = [];
  checkCalls(copy.modules, copy.tree, copy.query, errors, 'kinds');
  if (errors.length === 0) checkRefs(copy.modules, copy.tree, copy.query, errors);
  if (errors.length > 0) throw compileErrors(errors);
  return true;
});
