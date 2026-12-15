// The scope of a `some` declaration (leaf L022-some), after OPA v1.23.0's rewriteLocalVars. A declared local
// belongs to the body that declares it: in that body the name may not have been referenced, assigned or declared
// above the declaration, nor be an argument of the rule (`var x referenced above` and its kin), and a `:=` below
// it may not assign it either (`var x declared above`). A nested body (a comprehension's, an `every`'s) is a
// scope of its own, so a declaration there shadows an outer name of the same spelling.
//
// The core keeps a local by its source name, so this walk changes only what the name alone cannot say: a declared
// `input` or `data` shadows the root document, so a bare mention of the name from the declaration on (and in the
// rule head, which sees the body's locals) is read as the variable it is. A mention above the declaration, and a
// `with` target, still name the document. The `locals` stage (L012-assign) has already reported the unused
// declaration, the shadowed function and the rest of its checks on a copy; this walk reports the declaration
// conflicts that are `some`'s own and rewrites the shadowed roots in the program itself.

import { CODES, compileErrors } from '../../core/errors.js';
import { ROOT_DOCUMENTS } from '../../core/syntax.js';

const CONFLICTS = {
  seen: 'referenced above',
  assigned: 'assigned above',
  declared: 'declared above',
};
const isRootName = (name) => ROOT_DOCUMENTS.includes(name);
const isRootRef = (term) => term.kind === 'Ref' && term.path.length === 0
  && term.head.kind === 'Var' && isRootName(term.head.name);
const isAssignCall = (term) => term.kind === 'Call' && term.args.length === 2
  && (term.infix === ':=' || term.target?.name === 'assign');

// One walk's state: a stack of scopes (name -> how the name first occurred there: 'seen', 'assigned',
// 'declared' or 'arg'), the root documents a declaration has shadowed where the walk stands, and the errors.
class Scope {
  constructor() {
    this.stack = [new Map()];
    this.roots = new Set();
    this.errors = [];
    // Rule head names whose value a shadowed root was rewritten in, shared with every nested scope: the
    // modules stage's recursion check reads the head before this walk runs, so a head that named the whole
    // `data` document only because the local shadowed it is refused as recursive there (see some.js).
    this.headRewrites = new Set();
    this.inHead = null;
  }

  current() {
    return this.stack[this.stack.length - 1];
  }

  // Runs `run` in a nested scope, which inherits the shadowed roots and may shadow more of its own.
  nested(run) {
    const roots = this.roots;
    this.stack.push(new Map());
    this.roots = new Set(roots);
    run();
    this.stack.pop();
    this.roots = roots;
  }

  // A reference to `name`: it is seen in the innermost scope that does not already know it, unless an outer
  // scope does, in which case the reference is that outer name's.
  reference(name) {
    if (name === '_' || name.startsWith('_$')) return;
    if (this.stack.some((scope) => scope.has(name))) return;
    this.current().set(name, 'seen');
  }

  // The declaration of `name` by `some` (or by a `some … in` pattern, with `shadowRoot` false: that leaf owns
  // its own roots). A name that already occurred in this scope is OPA's declaration conflict.
  declare(name, shadowRoot = true) {
    if (name === '_') return;
    const occurred = this.current().get(name);
    if (occurred === 'arg') this.errors.push(`arg ${name} redeclared`);
    else if (occurred !== undefined) this.errors.push(`var ${name} ${CONFLICTS[occurred]}`);
    else this.current().set(name, 'declared');
    if (shadowRoot && isRootName(name)) this.roots.add(name);
  }

  // A `:=` target `term`, each variable in it assigned; the term that stands in its place. Only assigning a
  // `some`-declared name is this leaf's conflict; the other assignment conflicts are the declarations leaf's.
  assignTarget(term) {
    if (term.kind === 'Var' || isRootRef(term)) {
      const name = term.kind === 'Var' ? term.name : term.head.name;
      if (this.current().get(name) === 'declared') this.errors.push(`var ${name} declared above`);
      this.current().set(name, 'assigned');
      if (isRootName(name)) this.roots.add(name);
      return term.kind === 'Var' ? term : { kind: 'Var', name, text: term.text };
    }
    if (term.kind === 'ArrayTerm') term.items = term.items.map((item) => this.assignTarget(item));
    else if (term.kind === 'ObjectTerm') {
      term.entries = term.entries.map(([key, value]) => [key, this.assignTarget(value)]);
    }
    return term;
  }

  // A `some … in` or `every` key/value pattern: its variables are declared, anything else is a reference.
  pattern(term) {
    if (term === null || term === undefined) return;
    if (term.kind === 'Var') this.declare(term.name, false);
    else if (term.kind === 'ArrayTerm') term.items.forEach((item) => this.pattern(item));
    else if (term.kind === 'ObjectTerm') term.entries.forEach(([, value]) => this.pattern(value));
    else this.term(term);
  }

  // The term `node` walked, with a shadowed root document read as its variable; the node that stands in its
  // place.
  term(node) {
    if (node === null || node === undefined) return node;
    switch (node.kind) {
      case 'Var':
        this.reference(node.name);
        return node;
      case 'Ref':
        return this.ref(node);
      case 'Call':
        return this.call(node);
      case 'ArrayTerm':
      case 'SetTerm':
        node.items = node.items.map((item) => this.term(item));
        return node;
      case 'ObjectTerm':
        node.entries = node.entries.map(([key, value]) => [this.term(key), this.term(value)]);
        return node;
      case 'ArrayCompr':
      case 'SetCompr':
      case 'ObjectCompr':
        this.nested(() => {
          this.body(node.body);
          if (node.term) node.term = this.term(node.term);
          if (node.key) node.key = this.term(node.key);
          if (node.value) node.value = this.term(node.value);
        });
        return node;
      case 'Template':
        node.parts = node.parts.map((part) => (typeof part === 'string' ? part : this.term(part)));
        return node;
      default:
        return node;
    }
  }

  ref(node) {
    if (isRootRef(node) && this.roots.has(node.head.name)) {
      if (this.inHead !== null) this.headRewrites.add(this.inHead);
      return { kind: 'Var', name: node.head.name, text: node.text };
    }
    if (node.head.kind === 'Var') {
      if (!isRootName(node.head.name)) this.reference(node.head.name);
    } else {
      node.head = this.term(node.head);
    }
    node.path = node.path.map((segment) => this.term(segment));
    return node;
  }

  call(node) {
    if (isAssignCall(node)) {
      node.args[1] = this.term(node.args[1]);
      node.args[0] = this.assignTarget(node.args[0]);
      return node;
    }
    // A called builtin's name is referenced by the call (`count(xs); some count` declares a name already
    // referenced above), as is a ref through a local (`x.f(…)`); a user function's ref names its document, and
    // an operator's name is the operator's, not a variable's.
    const { head, path } = node.fn;
    if (head.kind === 'Var' && !isRootName(head.name)
      && (path.length > 0 || (node.infix === null && node.target?.kind === 'builtin'))) {
      this.reference(head.name);
    }
    node.fn.path = path.map((segment) => this.term(segment));
    node.args = node.args.map((arg) => this.term(arg));
    return node;
  }

  // A literal's `with` modifiers: the target names a document or a function, never the local that shadows it,
  // so only the value (and a variable in the target's path) is walked.
  modifiers(literal) {
    for (const modifier of literal.with ?? []) {
      modifier.target.path = modifier.target.path.map((segment) => this.term(segment));
      modifier.value = this.term(modifier.value);
    }
  }

  literal(node) {
    switch (node.kind) {
      case 'Some':
        node.vars.forEach((v) => this.declare(v.name));
        this.modifiers(node);
        return;
      case 'SomeIn':
        node.domain = this.term(node.domain);
        this.pattern(node.key);
        this.pattern(node.value);
        this.modifiers(node);
        return;
      case 'Every':
        node.domain = this.term(node.domain);
        this.modifiers(node);
        this.nested(() => {
          this.pattern(node.key);
          this.pattern(node.value);
          this.body(node.body);
        });
        return;
      case 'And':
      case 'Or':
        this.modifiers(node);
        for (const [side, explicit] of [['left', node.explicitLeft], ['right', node.explicitRight]]) {
          if (explicit === false) this.body(node[side]);
          else this.nested(() => this.body(node[side]));
        }
        return;
      case 'Expr':
        if (isAssignCall(node.term)) {
          node.term.args[1] = this.term(node.term.args[1]);
          this.modifiers(node);
          node.term.args[0] = this.assignTarget(node.term.args[0]);
        } else {
          node.term = this.term(node.term);
          this.modifiers(node);
        }
        return;
      default:
        if (Array.isArray(node.body)) {
          this.modifiers(node);
          this.nested(() => this.body(node.body));
        } else {
          this.modifiers(node);
        }
    }
  }

  body(literals) {
    for (const literal of literals) this.literal(literal);
  }

  // A rule: its arguments and its body's locals in one scope, which its head sees too. Each `else` link is a
  // body of its own over the same arguments.
  rule(rule) {
    for (let link = rule; link !== null && link !== undefined; link = link.else) {
      const scope = new Scope();
      scope.errors = this.errors;
      scope.headRewrites = this.headRewrites;
      for (const arg of link.args ?? []) scope.argument(arg);
      scope.body(link.body);
      scope.inHead = link.ref.head.name;
      link.ref.path = link.ref.path.map((segment) => scope.term(segment));
      if (link.key !== null && link.key !== undefined) link.key = scope.term(link.key);
      if (link.value !== null && link.value !== undefined) link.value = scope.term(link.value);
      scope.inHead = null;
    }
  }

  // An argument term: every variable in it is an argument of the rule, a root document's name included.
  argument(term) {
    if (term.kind === 'Var') this.current().set(term.name, 'arg');
    else if (term.kind === 'Ref') {
      if (term.head.kind === 'Var') this.current().set(term.head.name, 'arg');
      else this.argument(term.head);
      term.path.forEach((segment) => this.argument(segment));
    } else if (term.kind === 'ArrayTerm') {
      term.items.forEach((item) => this.argument(item));
    } else if (term.kind === 'ObjectTerm') {
      term.entries.forEach(([, value]) => this.argument(value));
    }
  }
}

/**
 * The declaration conflicts of the `some` declarations of `program` ({modules, query}), thrown as one
 * RegoError in the order the walk meets them; the shadowed root documents are rewritten as it goes.
 */
export function checkSomeScope(program) {
  const scope = new Scope();
  // Modules in file-name order, as the compiler takes them, so the first conflict is OPA's first.
  const ordered = program.modules
    .map((module, index) => ({ module, name: `module-${module.rules[0]?.module ?? index}.rego` }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const { module } of ordered) for (const rule of module.rules) scope.rule(rule);
  const query = new Scope();
  query.errors = scope.errors;
  query.headRewrites = scope.headRewrites;
  query.body(program.query);
  if (scope.errors.length > 0) {
    throw compileErrors(scope.errors.map((message) => ({ code: CODES.compile, message })));
  }
  return scope.headRewrites;
}
