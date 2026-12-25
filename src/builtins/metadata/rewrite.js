// L096-metadata: the metadata calls of a rule put in place as OPA v1.23.0's compiler puts them
// (rewriteRegoMetadataCalls, run before it checks the program): a call is no call at evaluation. OPA first moves every
// call out of a term into a literal of its own, with one operand more for its result, and then turns each literal
// that calls a metadata builtin into `<first operand> = <value>`, any other operand left out:
// - a call with no operand is the value itself, wherever it stands, and a literal that is one is the value (its `not`
//   and its `with` modifiers are dropped);
// - a literal `rego.metadata.rule(x)` binds x, and `rego.metadata.rule(1)` is a `match error` to the type checker;
// - a call with an operand inside a term never gives its result: the literal `<operand> = <value>` goes before the one it
//   stands in, and a variable nothing binds takes the call's place, for the safety check to refuse.
// As in OPA the value is one variable of the branch, bound at the top of its body (`<variable> = <value>`) to a term of
// the program (an object, an array, their scalars), so the type checker knows its exact type. The variable is named
// as OPA writes the call, which an error about a ref names (`undefined ref: rego.metadata.rule().title`). Inside an
// `every` body, whose own literals OPA's type checker does not judge by it, a call that heads a ref is a node of the
// value that has no type.

import { children, rewriteChildren } from '../../core/ast-walk.js';
import { patternNames } from '../../core/ast.js';
import { defineNode } from '../../core/registry.js';
import { textOf } from '../../core/text.js';
import { isArray, isObject } from '../../core/value.js';

export const CHAIN = 'rego.metadata.chain';
export const RULE = 'rego.metadata.rule';

const HELD = 'MetadataValue';
defineNode(HELD, (node, env) => [[node.value, env]]);
const NOTHING = 'MetadataResult';
defineNode(NOTHING, () => []);

/** The name of the metadata builtin `node` calls, or null. */
export function metadataCall(node) {
  if (node?.kind !== 'Call' || node.target?.kind !== 'builtin') return null;
  return node.target.name === CHAIN || node.target.name === RULE ? node.target.name : null;
}

/** The value `value` (of objects, arrays and scalars) as a term of the program. */
export function termOf(value) {
  const text = textOf(value);
  if (isArray(value)) return { kind: 'ArrayTerm', text, items: value.map(termOf) };
  if (isObject(value)) return { kind: 'ObjectTerm', text, entries: value.entries().map(([k, v]) => [termOf(k), termOf(v)]) };
  return { kind: 'Scalar', text, value };
}

const variable = (name) => ({ kind: 'Var', name, text: name });

/** The call `left = right`, of the text `text`. */
export const equality = (left, right, text) => ({
  kind: 'Call', text, fn: { kind: 'Ref', text: 'eq', head: variable('eq'), path: [] }, args: [left, right], target: { kind: 'builtin', name: 'eq' }, infix: '=',
});
const literalOf = (term) => ({ kind: 'Expr', text: term.text, term, negated: false, with: [] });

const isEquality = (term) => term?.kind === 'Call' && ['eq', 'assign'].includes(term.target?.name) && term.args.length === 2;
const COMPREHENSIONS = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);
const COLLECTIONS = new Set(['ArrayTerm', 'SetTerm', 'ObjectTerm']);

// The name OPA's safety check names a literal with an unbound result by: the variable the literal gives it to, or
// null (`expression is unsafe`).
function unsafeName(literal) {
  const given = literal.kind === 'SomeIn' ? literal.value : isEquality(literal.term) ? literal.term.args[0] : null;
  return given === null ? null : (givenNames(given)[0] ?? null);
}

/** The source names of the variables the pattern `term` gives values to. */
export function givenNames(term) {
  const names = new Set(patternNames(term));
  const found = [];
  const look = (node) => {
    if (node.kind === 'Var' && names.has(node.name)) found.push(node.text);
    rewriteChildren(node, look);
    return node;
  };
  look(term);
  return found;
}

// Whether a literal compares a call that has an operand with a term of no variable: that term is where the call gives
// its result, which OPA leaves out.
const givesNothing = (term) => isEquality(term) && metadataCall(term.args[1]) !== null && term.args[1].args.length > 0 && givenNames(term.args[0]).length === 0;

/**
 * The calls of one branch of a rule put in place; `values[name]()` is the value a call of `name` stands for, `unbound`
 * the program's variables that nothing binds, each with the name an error shows for it, or null.
 */
export class Settler {
  constructor(values, unbound) {
    this.values = values;
    this.heads = new Map();
    this.unbound = unbound;
  }

  // The variable that stands for the value of `name`.
  valueOf(name) {
    const text = `${name}()`;
    if (!this.heads.has(text)) this.heads.set(text, literalOf(equality(variable(text), { ...termOf(this.values[name]()), text }, `${text} = ${text}`)));
    return variable(text);
  }

  // The term `node` of a literal, its calls put in place; `place` is {before: the literals to go before this one,
  // literal, held: whether it stands in an `every` body, value: whether it is part of a rule head's value, whose
  // results OPA does not ask for}.
  term(node, place) {
    const name = metadataCall(node);
    if (COMPREHENSIONS.has(node.kind)) return this.comprehension(node);
    if (place.held && node.kind === 'Ref' && metadataCall(node.head) !== null && node.head.args.length === 0) {
      node.head = { kind: HELD, text: `${metadataCall(node.head)}()`, value: this.values[metadataCall(node.head)]() };
    }
    const inner = place.value && !COLLECTIONS.has(node.kind) ? { ...place, value: false } : place;
    rewriteChildren(node, (child) => this.term(child, inner));
    if (name === null) return node;
    if (node.args.length === 0) return this.valueOf(name);
    place.before.push(literalOf(equality(node.args[0], this.valueOf(name), node.text)));
    if (place.value) return { kind: NOTHING, text: node.text };
    const result = variable(`${name}(${this.unbound.size})`);
    this.unbound.set(result.name, place.literal === null ? null : unsafeName(place.literal));
    return result;
  }

  // A comprehension: what its element is made of is found in its own body.
  comprehension(node) {
    const place = { before: [], literal: null, held: false };
    const body = this.body(node.body, false);
    for (const part of ['term', 'key', 'value']) if (node[part] !== undefined) node[part] = this.term(node[part], place);
    node.body = [...body, ...place.before];
    return node;
  }

  // A literal that is a call, as a whole or for its result (`{"title": t} = rego.metadata.rule(1)`).
  call(literal, name, place) {
    const node = literal.term;
    rewriteChildren(node, (child) => this.term(child, place));
    const term = node.args.length === 0 ? this.valueOf(name) : equality(node.args[0], this.valueOf(name), node.text);
    Object.assign(literal, { term, negated: false, with: [] });
  }

  literal(literal, held) {
    const place = { before: [], literal, held };
    if (givesNothing(literal.term)) [, literal.term] = literal.term.args;
    const name = literal.kind === 'Expr' ? metadataCall(literal.term) : null;
    if (name !== null) {
      this.call(literal, name, place);
      return [...place.before, literal];
    }
    for (const side of ['body', 'left', 'right']) {
      if (Array.isArray(literal[side])) literal[side] = this.body(literal[side], held || literal.kind === 'Every');
    }
    const { body, left, right } = literal;
    rewriteChildren(Object.assign(literal, { body: null, left: null, right: null }), (child) => this.term(child, place));
    for (const [side, kept] of Object.entries({ body, left, right })) {
      if (kept === undefined) delete literal[side];
      else literal[side] = kept;
    }
    return [...place.before, literal];
  }

  body(body, held) {
    return body.flatMap((literal) => this.literal(literal, held));
  }

  /** The branch `branch` of a rule, its head's calls and its body's put in place. */
  branch(branch) {
    const place = { before: [], literal: null, held: false };
    const body = this.body(branch.body, false);
    rewriteChildren(branch.ref, (child) => this.term(child, place));
    for (const part of ['key', 'value']) if (branch[part]) branch[part] = this.term(branch[part], { ...place, value: part === 'value' || branch.kind === 'set' });
    branch.body = [...this.heads.values(), ...body, ...place.before];
  }
}

/** Whether a metadata call stands anywhere under `node`. */
export function holdsCall(node) {
  let found = false;
  const look = (child) => {
    if (!found && metadataCall(child) !== null) found = true;
    if (!found) rewriteChildren(child, look);
    return child;
  };
  rewriteChildren(node, look);
  return found;
}

// The calls a local named `rego` hides: an argument of the function, a variable declared
// by `:=` or `some` in the body the call stands in or a body around it (a rule's head sees its body's), the key or the
// value of an `every` around it. The call's name is then a ref into that local, which is no function: OPA v1.23.0
// refuses it (`undefined function rego.metadata.rule`). A variable that only `=` binds hides nothing.
const NAME = 'rego';

const named = (terms) => terms.some((term) => term && givenNames(term).includes(NAME));

function declaresIt(literal) {
  if (literal.kind === 'Some') return named(literal.vars);
  if (literal.kind === 'SomeIn') return named([literal.key, literal.value]);
  return literal.kind === 'Expr' && literal.term.kind === 'Call' && literal.term.target?.name === 'assign' && named([literal.term.args[0]]);
}

const inBody = (body, hidden) => body.flatMap((literal) => callsIn(literal, hidden || body.some(declaresIt)));

// The names of the hidden calls at and under `node`, in the order they stand.
function callsIn(node, hidden) {
  const own = hidden && metadataCall(node) !== null ? [metadataCall(node)] : [];
  if (node.kind === 'Every') return [...callsIn(node.domain, hidden), ...inBody(node.body, hidden || named([node.key, node.value]))];
  if (COMPREHENSIONS.has(node.kind)) {
    const inner = hidden || node.body.some(declaresIt);
    return [node.term, node.key, node.value].filter(Boolean).flatMap((part) => callsIn(part, inner)).concat(inBody(node.body, inner));
  }
  return own.concat(children(node).flatMap((child) => callsIn(child, hidden)));
}

/** hiddenCalls(rule): the names of the metadata calls of `rule`, its `else` chain included, that a local hides. */
export function hiddenCalls(rule) {
  const found = [];
  for (let branch = rule; branch; branch = branch.else) {
    const hidden = named(rule.args ?? []) || branch.body.some(declaresIt);
    const head = branch === rule ? [...rule.ref.path, branch.key, branch.value] : [branch.value];
    found.push(...head.filter(Boolean).flatMap((part) => callsIn(part, hidden)), ...inBody(branch.body, hidden));
  }
  return found;
}
