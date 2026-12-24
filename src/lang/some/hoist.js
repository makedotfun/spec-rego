// The dynamic terms of a body that mention a `some` variable, taken out of the literal that
// holds them (OPA v1.23.0's RewriteDynamicTerms, for the variables `some` declares). A
// declared local starts unbound, and a ref that indexes by it binds it by iterating:
// `some foo; foo == input.foos[foo]` holds for the index that is its own element. Safety
// reads the literal that way, but an evaluator that reads a call's arguments left to right
// meets `foo` before the ref that binds it. So each ref or call nested in a literal that
// mentions a `some` variable of an enclosing body is moved before the literal, as
// `__local_some<N>__ = <term>`, and the variable stands in its place; the moved literal
// iterates the ref first and binds the variable, and the literal then only checks it. A
// chain (`a == xs[b]; b == ys[a]`) becomes the two moved literals and the two checks,
// which safety can order. Nothing is taken out of a negated literal, where binding would
// leak past the negation, nor out of a pattern (an assignment's left side, a call's output
// argument, a `some … in` pattern), where matching already binds in order. A literal with
// `with` modifiers gives them to the literals taken out of it, so they read the same
// documents. Comprehension, `every` and explicit `and`/`or` bodies are bodies of their
// own and are rewritten in place, with the `some` variables around them in scope. The
// query's own literals keep their number and text, as the result shows both: what is
// taken out of one is sequenced inside its term instead of standing before it.

import { treeNodeAt } from '../../compiler/modules.js';
import { catalogueEntry } from '../../core/catalogue.js';
import { num } from '../../core/number.js';
import { copyOf } from '../../core/respell.js';
import { CLOSURES, isCallOf, patternVars, poolRecords, resolvePatternCalls } from './terms.js';

class Hoister {
  constructor(tree) {
    this.tree = tree;
    this.fresh = 0;
    this.changed = false;
    // In the query a taken-out variable is a wildcard name, so no result binding shows it.
    this.prefix = '__local_some';
    this.pooled = [];
  }

  // The arity of the call `call`, or undefined when it is not resolved to a known function.
  arityOf(call) {
    if (call.target?.kind === 'builtin') return catalogueEntry(call.target.name)?.arity;
    if (call.target?.kind === 'function' && this.tree) {
      const rules = treeNodeAt(this.tree, call.target.path)?.rules;
      return rules?.rules[0]?.args?.length ?? rules?.default?.args?.length;
    }
    return undefined;
  }

  // A call's input arguments: all of them, save a trailing output argument.
  inputsOf(call) {
    const arity = this.arityOf(call);
    return arity !== undefined && call.args.length === arity + 1 ? call.args.slice(0, arity) : call.args;
  }

  // Whether `term` mentions a variable of `active` where evaluating it reads the variable:
  // not inside a comprehension, whose body is a scope of its own, and not in a call's
  // output argument, which matching binds.
  mentions(term, active) {
    if (term === null || typeof term !== 'object') return false;
    switch (term.kind) {
      case 'Var': return active.has(term.name);
      case 'Ref':
        return this.mentions(term.head, active) || term.path.some((seg) => this.mentions(seg, active));
      case 'Call': return this.inputsOf(term).some((arg) => this.mentions(arg, active));
      case 'ArrayTerm':
      case 'SetTerm': return term.items.some((item) => this.mentions(item, active));
      case 'ObjectTerm':
        return term.entries.some(([key, value]) => this.mentions(key, active) || this.mentions(value, active));
      case 'Template':
        return term.parts.some((part) => typeof part !== 'string' && this.mentions(part, active));
      default: return false;
    }
  }

  // Whether evaluating `term` takes more than reading its variables.
  dynamic(term) {
    if (term === null || typeof term !== 'object') return false;
    if (['Ref', 'Call', 'Template'].includes(term.kind)) return true;
    if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') return term.items.some((i) => this.dynamic(i));
    if (term.kind === 'ObjectTerm') return term.entries.flat().some((i) => this.dynamic(i));
    return false;
  }

  // The literal `__local_some<N>__ = term`, and the variable that stands for it.
  takenOut(term, hoists) {
    const name = `${this.prefix}${this.fresh}__`;
    this.fresh += 1;
    this.changed = true;
    const variable = { kind: 'Var', name, text: name };
    hoists.push({
      kind: 'Expr',
      text: term.text ?? '',
      negated: false,
      with: [],
      term: {
        kind: 'Call',
        text: term.text ?? '',
        fn: { kind: 'Ref', text: 'eq', head: { kind: 'Var', name: 'eq', text: 'eq' }, path: [] },
        args: [variable, term],
        target: { kind: 'builtin', name: 'eq' },
        infix: '=',
      },
    });
    return { ...variable };
  }

  // `term` with the dynamic terms in it that mention an `active` variable taken out into
  // `hoists`; `itself` when `term` too may be taken out, as a nested ref or call may.
  lift(term, active, hoists, itself) {
    if (term === null || typeof term !== 'object' || term.someSequenced) return term;
    switch (term.kind) {
      case 'ArrayTerm':
      case 'SetTerm':
        term.items = term.items.map((item) => this.lift(item, active, hoists, true));
        return term;
      case 'ObjectTerm':
        term.entries = term.entries.map(([key, value]) => [
          this.lift(key, active, hoists, true), this.lift(value, active, hoists, true),
        ]);
        return term;
      case 'Template':
        term.parts = term.parts.map((part) => (typeof part === 'string' ? part : this.lift(part, active, hoists, true)));
        return term;
      case 'Ref': {
        if (term.head.kind !== 'Var') term.head = this.lift(term.head, active, hoists, true);
        term.path = term.path.map((seg) => this.lift(seg, active, hoists, true));
        return itself && this.mentions(term, active) ? this.takenOut(term, hoists) : term;
      }
      case 'Call': {
        const inputs = this.inputsOf(term).length;
        term.args = term.args.map((arg, i) => (i < inputs
          ? this.lift(arg, active, hoists, true)
          : this.nested(arg, active)));
        return itself && this.mentions(term, active) ? this.takenOut(term, hoists) : term;
      }
      default:
        return this.nested(term, active);
    }
  }

  // The bodies nested in `node` (a comprehension's, wherever it stands), rewritten with
  // the `some` variables of `active` in scope around them; `node` itself stands.
  nested(node, active) {
    if (Array.isArray(node)) {
      node.forEach((item) => this.nested(item, active));
      return node;
    }
    if (node === null || typeof node !== 'object') return node;
    if (CLOSURES.has(node.kind)) {
      this.body(node.body, active);
      const inner = new Set(active);
      for (const lit of node.body) if (lit.kind === 'Some') for (const v of lit.vars) inner.add(v.name);
      for (const field of ['term', 'key', 'value']) {
        const head = node[field];
        if (!head) continue;
        // A dynamic head that mentions a `some` variable is taken into the body, as
        // OPA's rewriteComprehensionTerms takes it: `[input.xs[x] | some x]` binds `x`
        // by iterating the ref there, and the head is then the variable it bound.
        if (this.dynamic(head) && this.mentions(head, inner)) {
          this.nested(head, inner);
          const hoists = [];
          node[field] = this.takenOut(head, hoists);
          node.body.push(...hoists);
        } else this.nested(head, inner);
      }
      return node;
    }
    for (const [field, value] of Object.entries(node)) {
      if (field !== 'target' && value !== null && typeof value === 'object') this.nested(value, active);
    }
    return node;
  }

  // The term of a body literal, with its dynamic terms taken out into `hoists`. A
  // unification's or an assignment's sides stand where they are: matching a side binds
  // the variables of its refs, and an assignment's left side is a pattern.
  literalTerm(term, active, hoists) {
    if (isCallOf(term, 'assign')) {
      this.nested(term.args[0], active);
      term.args[1] = this.lift(term.args[1], active, hoists, false);
      return term;
    }
    if (isCallOf(term, 'eq')) {
      term.args = term.args.map((arg) => this.lift(arg, active, hoists, false));
      return term;
    }
    return this.lift(term, active, hoists, false);
  }

  // `term` sequenced after the literals taken out of it, as the last element of an array
  // of them: evaluating the array runs each taken-out term, binding its variable, before
  // `term` itself. The query's own literals are sequenced this way rather than given new
  // literals before them, which the result would show as expressions of their own.
  sequenced(term, hoists) {
    if (hoists.length === 0) return term;
    const items = [...hoists.map((hoist) => hoist.term), term];
    const index = String(items.length - 1);
    return {
      kind: 'Ref',
      text: term.text ?? '',
      someSequenced: true,
      head: { kind: 'ArrayTerm', text: term.text ?? '', items },
      path: [{ kind: 'Scalar', value: num(index), text: index }],
    };
  }

  // The literals taken out of `lit`, given its `with` modifiers so they read as it does.
  withModifiers(hoists, lit) {
    if ((lit.with ?? []).length > 0) for (const hoist of hoists) hoist.with = copyOf(lit.with);
    return hoists;
  }

  // One literal of a body: the literals that stand in its place, and `active` updated by
  // what it declares (`some`) or binds afresh (`:=`, `some … in`), which shadows a
  // `some` variable of the same name around it from there on.
  literal(lit, active, attach = false) {
    const hoists = [];
    for (const modifier of lit.with ?? []) this.nested(modifier.value, active);
    if (lit.kind === 'Some') {
      for (const variable of lit.vars) active.add(variable.name);
      return [lit];
    }
    if (lit.kind === 'Expr') {
      if (lit.negated) this.nested(lit.term, active);
      else lit.term = this.literalTerm(lit.term, active, hoists);
      if (isCallOf(lit.term, 'assign')) {
        for (const name of patternVars(lit.term.args[0])) active.delete(name);
      }
      if (attach === 'pool') this.pooled.push({ lit, hoists });
      else if (attach) lit.term = this.sequenced(lit.term, hoists);
      return attach ? [lit] : [...this.withModifiers(hoists, lit), lit];
    }
    if (lit.kind === 'SomeIn' || lit.kind === 'Every') {
      if (lit.kind === 'SomeIn') resolvePatternCalls([lit.key, lit.value], this.tree);
      this.nested(lit.key, active);
      this.nested(lit.value, active);
      if (lit.negated) this.nested(lit.domain, active);
      else lit.domain = this.lift(lit.domain, active, hoists, false);
      if (lit.kind === 'Every') {
        const inner = new Set(active);
        for (const name of [...patternVars(lit.key), ...patternVars(lit.value)]) inner.delete(name);
        this.body(lit.body, inner);
      } else {
        for (const name of [...patternVars(lit.key), ...patternVars(lit.value)]) active.delete(name);
      }
      if (attach === 'pool') this.pooled.push({ lit, hoists });
      else if (attach) lit.domain = this.sequenced(lit.domain, hoists);
      return attach ? [lit] : [...this.withModifiers(hoists, lit), lit];
    }
    if (lit.kind === 'And' || lit.kind === 'Or') {
      for (const [side, explicit] of [[lit.left, lit.explicitLeft], [lit.right, lit.explicitRight]]) {
        if (explicit === false || lit.grouped) side.forEach((inner) => this.nested(inner.term ?? inner, active));
        else this.body(side, active);
      }
      return [lit];
    }
    this.nested(lit, active);
    return [lit];
  }

  // A body rewritten in place, with the `some` variables of `inherited` in scope.
  // `attach` sequences what is taken out inside the query's own literals; `'pool'`
  // sequences a chain's taken-out terms together, as terms.js decides.
  body(literals, inherited, attach = false) {
    const active = new Set(inherited);
    const pooled = this.pooled;
    this.pooled = [];
    const out = literals.flatMap((lit) => this.literal(lit, active, attach));
    if (attach === 'pool') poolRecords(this.pooled, literals, (c) => this.inputsOf(c), (t, h) => this.sequenced(t, h));
    this.pooled = pooled;
    literals.splice(0, literals.length, ...out);
  }

  // A rule: its body, then the comprehensions of its head, which see the body's `some`
  // variables; its `else` chain likewise.
  rule(rule) {
    this.body(rule.body, new Set());
    const declared = new Set();
    for (const lit of rule.body) if (lit.kind === 'Some') for (const v of lit.vars) declared.add(v.name);
    this.nested([rule.args, rule.ref.path, rule.key, rule.value], declared);
    if (rule.else) this.rule(rule.else);
  }
}

/**
 * Rewrites `program` ({modules, query, tree}) in place, taking the dynamic terms that
 * mention a `some` variable out of the literals that hold them. Answers whether anything
 * was taken out.
 */
export function hoistSomeDynamics(program, attachQuery = true, poolQuery = false) {
  const hoister = new Hoister(program.tree);
  for (const { rules } of program.modules) for (const rule of rules) hoister.rule(rule);
  hoister.prefix = '_$some';
  hoister.body(program.query, new Set(), poolQuery ? 'pool' : attachQuery);
  return hoister.changed;
}
