// L096-metadata: a program with its metadata calls in place before OPA v1.23.0's type checker: how its literals stand
// there, and how the errors read that come out.
//
// `some x in xs` as OPA's compiler hands it to its type checker: `x = xs[key]`, the key a local of its own when the
// source names none, so a domain that has no member is an undefined ref of that local (`undefined ref:
// rego.metadata.rule().custom.tags[__local0__]`). The number of the local is OPA's: one count runs over the modules
// in the order of their files and gives a local to every declared variable, in the order its rewrite of the locals
// (rewriteLocalVars) meets them: the arguments of a function, the comprehensions of a head, then each literal of a
// body: the right side of a `:=` before its left, the key and the value of an `every`, and for a `some x in xs` its
// key, that key once more as a variable, and x.
//
// The errors of the checks that ran over the program, as OPA words and orders them: a variable by the name it has in
// the source, a wildcard as `_`, a result nothing binds by the variable it was meant for (or `expression is unsafe`),
// and of several undefined refs the one that stands first in the source first (OPA sorts its errors by place: the
// element of a comprehension before its body).

import { termText } from '../../core/annotation-blocks/texts.js';
import { children, walk } from '../../core/ast-walk.js';
import { compileErrors } from '../../core/errors.js';
import { headLocals } from '../../core/head-locals.js';
import { compareStrings } from '../../core/value.js';
import { equality, givenNames } from './rewrite.js';

// The mark of the branch `k` of the rules in the names of its variables.
const MARK = '\u0001';
const MARKS = new RegExp(`${MARK}(\\d+)${MARK}`, 'g');
const markOf = (k) => `${MARK}${k}${MARK}`;
const ruleOf = (message) => Number(new RegExp(MARKS).exec(message)?.[1] ?? -1);

// The source name of each variable that a leaf gave a name of its own.
function sourceNames(modules) {
  const names = new Map();
  walk(modules.flatMap((module) => module.rules), (node) => {
    const name = node.kind === 'Var' ? node.name.replace(MARKS, '') : '';
    if (/^__\w+__$/.test(name) && node.text !== undefined) names.set(name, node.text);
  });
  return names;
}

const UNSAFE = /^var (.+) is unsafe$/;
const UNDEFINED = 'undefined ref: ';

const shown = (text, names) => text.replace(MARKS, '').replace(/_\$\d+/g, '_').replace(/__\w+?__/g, (name) => names.get(name) ?? name);

function reworded(message, unbound, names) {
  const variable = UNSAFE.exec(message)?.[1];
  if (unbound.has(variable)) return unbound.get(variable) === null ? 'expression is unsafe' : `var ${unbound.get(variable)} is unsafe`;
  return shown(message, names);
}

/** `modules` in the order of their file names. */
export const inFileOrder = (modules) => modules.map((module, i) => ({ module, file: `module-${i}.rego` }))
  .sort((a, b) => compareStrings(a.file, b.file)).map(({ module }) => module);

// The nodes right under `node` as the source has them: a body that a check has reordered by the texts of its literals.
function inSource(node) {
  const place = (child) => (node.body?.includes(child) ? (node.text ?? '').lastIndexOf(child.text) : -1);
  return children(node).map((child, i) => ({ child, i, at: place(child) })).sort((a, b) => a.at - b.at || a.i - b.i).map(({ child }) => child);
}

// The rules of `modules` and the branches of their `else` chains, in the order of the source.
function branchesOf(modules) {
  const chain = (rule) => (rule ? [rule, ...chain(rule.else)] : []);
  return inFileOrder(modules).flatMap((module) => module.rules).flatMap(chain);
}

// The texts of the refs of each branch of `modules`, in the order of the source.
function refTexts(modules, names) {
  return branchesOf(modules).map((branch) => {
    const texts = [];
    const look = (node) => {
      if (node.kind === 'Ref') texts.push(shown(termText(node), names));
      inSource(node).forEach(look);
    };
    inSource(branch).filter((node) => node !== branch.else).forEach(look);
    return texts;
  });
}

// `errors` with the undefined refs among them that one branch of a rule has in the order of the source, in the places
// they have. The branch is the first that holds the error's ref from the one its variables are marked with on, or,
// where they have no mark, from the branch of the error before it, as the checker goes rule by rule.
function sorted(errors, modules, names) {
  const refs = errors.filter(({ message }) => message.startsWith(UNDEFINED));
  const rules = refs.length < 2 ? [] : refTexts(modules, names);
  let last = 0;
  const placed = refs.map((error) => {
    const text = error.message.slice(UNDEFINED.length);
    const from = error.rule < 0 ? last : error.rule;
    last = Math.max(rules.findIndex((texts, k) => k >= from && texts.includes(text)), from);
    return { error, rule: last, at: rules[last]?.indexOf(text) ?? 0 };
  });
  placed.sort((x, y) => x.rule - y.rule || x.at - y.at);
  return errors.map((error) => (error.message.startsWith(UNDEFINED) ? placed.shift().error : error));
}

/** restated(error, modules, unbound): the RegoError `error` in OPA's words; `unbound` as metadata/rewrite.js has it. */
export function restated(error, modules, unbound) {
  const names = sourceNames(modules);
  const errors = error.errors.map(({ code, message }) => ({ code, message: reworded(message, unbound, names), rule: ruleOf(message) }));
  return compileErrors(sorted(errors, modules, names));
}

const isWildcard = (term) => term.kind === 'Var' && term.name.startsWith('_$');
const isComprehension = (node) => ['ArrayCompr', 'SetCompr', 'ObjectCompr'].includes(node.kind);

// The walk that gives out the locals: `members` holds each `some … in`, `keys` the name of the key of each that names none.
class Locals {
  constructor(modules) {
    this.fresh = headLocals(modules).fresh;
    this.members = [];
    this.keys = new Map();
  }

  draw(count) {
    for (let i = 0; i < count; i += 1) this.fresh();
  }

  terms(nodes) {
    for (const node of nodes.filter(Boolean)) {
      if (isComprehension(node)) {
        this.body(node.body);
        this.terms([node.term, node.key, node.value]);
      } else this.terms(children(node));
    }
  }

  member(literal) {
    this.members.push(literal);
    if (literal.key === null) this.keys.set(literal, this.fresh());
    this.draw((literal.key === null ? 1 : givenNames(literal.key).length) + givenNames(literal.value).length);
    this.terms([literal.domain]);
  }

  every(literal) {
    this.terms([literal.domain]);
    this.draw(literal.key === null ? 1 : Number(!isWildcard(literal.key)));
    this.draw(Number(!isWildcard(literal.value)));
    this.body(literal.body);
  }

  literal(literal) {
    if (literal.kind === 'Some') this.draw(literal.vars.length);
    else if (literal.kind === 'SomeIn') this.member(literal);
    else if (literal.kind === 'Every') this.every(literal);
    else if (literal.kind === 'And' || literal.kind === 'Or') [literal.left, literal.right].forEach((side) => this.body(side));
    else if (literal.term.kind === 'Call' && literal.term.target?.name === 'assign') {
      this.terms(literal.term.args.slice(1));
      this.draw(givenNames(literal.term.args[0]).length);
    } else this.terms([literal.term]);
    this.terms((literal.with ?? []).map(({ value }) => value));
  }

  body(body) {
    for (const literal of body) this.literal(literal);
  }

  rule(rule) {
    this.draw(new Set((rule.args ?? []).flatMap(givenNames)).size);
    for (let branch = rule; branch; branch = branch.else) {
      this.terms([...(branch === rule ? rule.ref.path : []), branch.kind === 'set' ? branch.key : null, branch.value]);
      this.body(branch.body);
    }
  }
}

// The literal `x = xs[key]` of `some x in xs`.
function asRef({ key, value, domain, text }, name) {
  const last = key ?? { kind: 'Var', name, text: name };
  const ref = domain.kind === 'Ref' ? { ...domain, path: [...domain.path, last] } : { kind: 'Ref', text: domain.text, head: domain, path: [last] };
  return { kind: 'Expr', key: null, value: null, domain: null, term: equality(value, ref, text) };
}

// The names of all variables under `term`.
function variablesOf(term) {
  const names = [];
  walk([term], (node) => {
    if (node.kind === 'Var') names.push(node.name);
  });
  return names;
}

// Gives each variable of the branch `k` a name that tells the branch, an argument (one of `args`, given its name with
// the rule's own head) left as it is; `named` notes the names.
function mark(branch, k, args, named) {
  const look = (node) => {
    if (node.kind === 'Var') {
      if (named.has(node) || args.has(node.name)) return;
      named.set(node, node.name);
      node.name += markOf(k);
    } else if (node.kind === 'Call') node.args.forEach(look);
    else if (node.kind === 'Ref') [...(['data', 'input'].includes(node.head.name) ? [] : [node.head]), ...node.path].forEach(look);
    else children(node).forEach(look);
  };
  [...branch.ref.path, branch.key, branch.value, ...branch.body].filter(Boolean).forEach(look);
}

/**
 * asJudged(modules, check): runs `check` while the rules of `modules` stand as OPA's type checker sees them, every `some
 * … in` over a ref or a variable the literal it is there, and with the variables of each branch marked by its number,
 * so an error that names one tells its branch (restated); all is put back after it.
 */
export function asJudged(modules, check) {
  const locals = new Locals(modules);
  inFileOrder(modules).forEach((module) => module.rules.forEach((rule) => locals.rule(rule)));
  const changed = locals.members.filter((literal) => ['Ref', 'Var'].includes(literal.domain.kind));
  const kept = changed.map((literal) => ({ ...literal }));
  changed.forEach((literal) => Object.assign(literal, asRef(literal, locals.keys.get(literal))));
  const named = new Map();
  branchesOf(modules).forEach((branch, k) => mark(branch, k, new Set((branch.args ?? []).flatMap(variablesOf)), named));
  try {
    check();
  } finally {
    named.forEach((name, node) => Object.assign(node, { name }));
    changed.forEach((literal, i) => {
      delete literal.term;
      Object.assign(literal, kept[i]);
    });
  }
}
