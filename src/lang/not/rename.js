// L021-not: a local declared in a nested body under a name an outer body already uses. Evaluation binds by
// name, so a `:=`, a `some … in` pattern or an `every` variable inside a `not { … }` body (or an `every`
// body, an operand) that shadows an outer variable would compare against the outer binding instead of
// binding its own. Such a declaration is renamed apart here, with the references in its scope from the
// declaration on; a reference before the declaration keeps the outer name it had, as OPA's locals rewrite
// leaves it. `some` declarations are L022-some's and are only recorded, so a nested declaration still sees
// the name they occupy.

const ROOTS = new Set(['data', 'input']);
const COMPREHENSIONS = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);

class Scope {
  constructor() {
    this.declared = new Map();
    this.used = new Set();
  }
}

class Renamer {
  constructor() {
    this.count = 0;
    this.renamed = new Map();
  }

  fresh(source) {
    const name = `_$loc${this.count}`;
    this.count += 1;
    this.renamed.set(name, source);
    return name;
  }

  // The name `name` has where the walk stands: the innermost scope that declares it.
  lookup(stack, name) {
    for (let i = stack.length - 1; i >= 0; i--) {
      const found = stack[i].declared.get(name);
      if (found !== undefined) return found;
    }
    return undefined;
  }

  // Whether an enclosing scope declares or has used `name`.
  shadowed(stack, name) {
    for (let i = 0; i < stack.length - 1; i++) {
      if (stack[i].declared.has(name) || stack[i].used.has(name)) return true;
    }
    return false;
  }

  // Whether an enclosing scope declares `name` (an assignment, a `some`, a pattern, an argument).
  outerDeclared(stack, name) {
    for (let i = 0; i < stack.length - 1; i++) if (stack[i].declared.has(name)) return true;
    return false;
  }

  // The variable node `v` declared in the innermost scope, renamed apart when it shadows an outer name.
  declare(v, stack) {
    const scope = stack[stack.length - 1];
    if (scope.declared.has(v.name)) {
      v.name = scope.declared.get(v.name);
    } else if (ROOTS.has(v.name) || this.shadowed(stack, v.name)) {
      const fresh = this.fresh(v.name);
      scope.declared.set(v.name, fresh);
      v.name = fresh;
    } else {
      scope.declared.set(v.name, v.name);
    }
  }

  // The declarations of `literals` made scope-wide before the walk: a declaration captures every
  // occurrence in its scope, even one before it, unless an enclosing scope declares the name, in
  // which case occurrences before the declaration keep the outer name.
  predeclare(literals, stack) {
    const scope = stack[stack.length - 1];
    const names = [];
    for (const lit of literals) {
      if (lit.kind === 'Some') lit.vars.forEach((v) => names.push(v.name));
      else if (lit.kind === 'SomeIn') {
        for (const t of [lit.key, lit.value]) {
          const vars = [];
          collectVars(t, vars);
          vars.forEach((v) => names.push(v.name));
        }
      } else if (lit.kind === 'Expr' && !lit.negated && lit.term.kind === 'Call'
        && lit.term.target?.kind === 'builtin' && lit.term.target.name === 'assign') {
        const vars = [];
        collectVars(lit.term.args[0], vars);
        vars.forEach((v) => names.push(v.name));
      }
    }
    for (const name of names) {
      if (scope.declared.has(name) || this.outerDeclared(stack, name)) continue;
      scope.declared.set(name, this.shadowed(stack, name) ? this.fresh(name) : name);
    }
  }

  // A `some` variable recorded in its scope under its own name, a root document's name renamed apart.
  record(v, stack) {
    const scope = stack[stack.length - 1];
    if (!scope.declared.has(v.name)) {
      scope.declared.set(v.name, ROOTS.has(v.name) ? this.fresh(v.name) : v.name);
    }
    v.name = scope.declared.get(v.name);
  }

  reference(v, stack) {
    const found = this.lookup(stack, v.name);
    if (found !== undefined) v.name = found;
    else stack[stack.length - 1].used.add(v.name);
  }

  // A declaration target: pattern variables declared, an object's keys and any other term read first.
  target(term, stack) {
    if (term.kind === 'Var') this.declare(term, stack);
    else if (term.kind === 'ArrayTerm') term.items.forEach((item) => this.target(item, stack));
    else if (term.kind === 'ObjectTerm') {
      for (const [key, value] of term.entries) {
        this.term(key, stack);
        this.target(value, stack);
      }
    } else this.term(term, stack);
  }

  term(node, stack) {
    if (node === null || node === undefined) return;
    switch (node.kind) {
      case 'Var':
        this.reference(node, stack);
        return;
      case 'Ref': {
        const head = node.head;
        if (head.kind === 'Var') {
          if (!ROOTS.has(head.name) || this.lookup(stack, head.name) !== undefined) this.reference(head, stack);
        } else this.term(head, stack);
        node.path.forEach((seg) => this.term(seg, stack));
        return;
      }
      case 'Call':
        node.args.forEach((arg) => this.term(arg, stack));
        return;
      case 'ArrayTerm':
      case 'SetTerm':
        node.items.forEach((item) => this.term(item, stack));
        return;
      case 'ObjectTerm':
        node.entries.flat().forEach((part) => this.term(part, stack));
        return;
      case 'Template':
        node.parts.forEach((part) => {
          if (typeof part !== 'string') this.term(part, stack);
        });
        return;
      default:
        if (COMPREHENSIONS.has(node.kind)) {
          const inner = [...stack, new Scope()];
          this.body(node.body, inner);
          for (const field of ['term', 'key', 'value']) if (node[field]) this.term(node[field], inner);
        }
    }
  }

  literal(lit, stack) {
    for (const mod of lit.with ?? []) this.term(mod.value, stack);
    const isAssign = lit.kind === 'Expr' && !lit.negated && lit.term.kind === 'Call'
      && lit.term.target?.kind === 'builtin' && lit.term.target.name === 'assign' && lit.term.args.length === 2;
    if (isAssign) {
      this.term(lit.term.args[1], stack);
      this.target(lit.term.args[0], stack);
      return;
    }
    switch (lit.kind) {
      case 'Expr':
        this.term(lit.term, stack);
        return;
      case 'Some':
        // A `some` in a nested scope that shadows an outer name is renamed apart like any nested
        // declaration; a `some` in the outermost scope is L022-some's and only recorded.
        lit.vars.forEach((v) => (stack.length > 1 ? this.declare(v, stack) : this.record(v, stack)));
        return;
      case 'SomeIn':
        this.term(lit.domain, stack);
        if (lit.key) this.target(lit.key, stack);
        this.target(lit.value, stack);
        return;
      case 'Every': {
        this.term(lit.domain, stack);
        const inner = [...stack, new Scope()];
        if (lit.key) this.target(lit.key, inner);
        this.target(lit.value, inner);
        this.body(lit.body, inner);
        return;
      }
      case 'Not':
        this.body(lit.body, [...stack, new Scope()]);
        return;
      case 'And':
      case 'Or':
        this.body(lit.left, [...stack, new Scope()]);
        this.body(lit.right, [...stack, new Scope()]);
        return;
      default:
    }
  }

  body(literals, stack) {
    this.predeclare(literals, stack);
    for (const lit of literals) this.literal(lit, stack);
  }

  rule(rule) {
    for (let link = rule; link !== null && link !== undefined; link = link.else) {
      const scope = new Scope();
      const stack = [scope];
      for (const arg of link.args ?? []) {
        const vars = [];
        collectVars(arg, vars);
        vars.forEach((v) => scope.declared.set(v.name, v.name));
      }
      this.body(link.body, stack);
      link.ref.path.forEach((seg) => this.term(seg, stack));
      if (link.key) this.term(link.key, stack);
      if (link.value) this.term(link.value, stack);
    }
  }
}

export function collectVars(term, out) {
  if (term === null || typeof term !== 'object') return;
  if (term.kind === 'Var') out.push(term);
  else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') term.items.forEach((t) => collectVars(t, out));
  else if (term.kind === 'ObjectTerm') term.entries.forEach(([, v]) => collectVars(v, out));
}

/** Renames apart every nested declaration of `program` that shadows an outer name. */
export function renameProgram(program) {
  const renamer = new Renamer();
  for (const mod of program.modules) for (const rule of mod.rules) renamer.rule(rule);
  renamer.body(program.query, [new Scope()]);
  program.localNames = renamer.renamed;
}
