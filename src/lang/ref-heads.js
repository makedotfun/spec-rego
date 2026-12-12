// L018-ref-heads: General ref heads: `p.q[x].r := v`, `a.b contains x`, variables anywhere in a head
// (DESIGN.md "Rules and documents"). A ref rule set's whole value is an object built by merging every
// definition's (head path, value) entries with the documents of the tree nodes under it, as OPA v1.23.0 does:
//
//   - a rule's value is whole: an entry whose path runs into another entry's value, or a second value at
//     a path that already holds a different one, is `eval_conflict_error` "object keys must be unique";
//   - entries whose paths diverge merge, so `p[q].r := 1` beside `p.a.s := 2` gives `{"a": {"r": 1, "s": 2}}`;
//   - entries at one path with equal values agree; two sets at one path union (a `contains` rule's members
//     join a set rule's members, as in `p[q] contains r` beside `p.b contains "foo"`);
//   - a child document merges by its kind: a complete or set rule set's value is a whole leaf, an object
//     rule set's value splits by its keys, a rule-less child's extent splits by path, and a nested ref
//     rule set's entries merge in place.
//
// A head's dynamic terms run first, in order, each binding what it binds (`p[k] := input.o[k]` binds `k`),
// and the value (or `contains` key) is read under the env those terms leave behind.

import { treeNodeAt } from '../compiler/modules.js';
import { Env } from '../core/env.js';
import { CODES, RegoError, regoError } from '../core/errors.js';
import { evalBody, evaluate } from '../core/eval.js';
import { defineRule } from '../core/registry.js';
import { isDynamic } from '../core/rule-values.js';
import { refPathText } from '../core/text.js';
import { equal, keyOf, objectOf, setOf } from '../core/value.js';
import { nodeDocument } from '../eval/eval/rules.js';

const CONFLICT_MSG = 'object keys must be unique';

// The rule sets being computed under each context. A set asked for while its own value is still being
// computed is recursive, as OPA's re-entrant call is.
const computing = new WeakMap();

// Marks `rs` as under computation in `ctx` and returns its stack, to pop when done; re-entry is the
// recursion error, naming the cycle.
function startRuleSet(rs, ctx) {
  const stack = computing.get(ctx) ?? [];
  computing.set(ctx, stack);
  const seen = stack.indexOf(rs);
  if (seen > -1) {
    const trail = stack.slice(seen).concat([rs]).map((s) => refPathText(s.path)).join(' -> ');
    throw regoError(CODES.recursion, `rule ${refPathText(rs.path)} is recursive: ${trail}`);
  }
  stack.push(rs);
  return stack;
}

// One node of the merged document: a whole value, a set being unioned, or an object's children.
function newNode(key) {
  return { key, leaf: undefined, hasLeaf: false, set: null, children: new Map() };
}

function conflict() {
  throw regoError(CODES.evalConflict, CONFLICT_MSG);
}

// The node at `path`, creating object nodes on the way; a path through a value or a set is a conflict.
function nodeAt(root, path) {
  let node = root;
  for (let i = 0; i < path.length - 1; i += 1) {
    const id = keyOf(path[i]);
    let child = node.children.get(id);
    if (child === undefined) {
      child = newNode(path[i]);
      node.children.set(id, child);
    } else if (child.hasLeaf || child.set !== null) {
      conflict();
    }
    node = child;
  }
  const id = keyOf(path[path.length - 1]);
  let child = node.children.get(id);
  if (child === undefined) {
    child = newNode(path[path.length - 1]);
    node.children.set(id, child);
  }
  return child;
}

// A whole value at `path`: equal values agree, anything else at a held path conflicts.
function insertValue(root, path, value) {
  const node = nodeAt(root, path);
  if (node.children.size > 0 || node.set !== null) conflict();
  if (node.hasLeaf) {
    if (!equal(node.leaf, value)) conflict();
    return;
  }
  node.leaf = value;
  node.hasLeaf = true;
}

// One set member at `path`: members union; a value or an object at the path conflicts.
function insertMember(root, path, value) {
  const node = nodeAt(root, path);
  if (node.children.size > 0 || node.hasLeaf) conflict();
  node.set = node.set === null ? setOf([value]) : setOf([...node.set.values(), value]);
}

// A whole set at `path`: unions with a set already there; a value or an object conflicts.
function insertSet(root, path, value) {
  const node = nodeAt(root, path);
  if (node.children.size > 0 || node.hasLeaf) conflict();
  node.set = node.set === null ? value : setOf([...node.set.values(), ...value.values()]);
}

function toValue(node) {
  if (node.hasLeaf) return node.leaf;
  if (node.set !== null) return node.set;
  return objectOf([...node.children.values()].map((child) => [child.key, toValue(child)]));
}

// Every [path values, env] of a head's terms under `env`: dynamic terms first, in order.
function* headPathValues(terms, env) {
  const order = [...terms.filter(isDynamic), ...terms.filter((term) => !isDynamic(term))];
  yield* walkHead(terms, order, 0, env, new Map());
}

function* walkHead(terms, order, i, env, known) {
  if (i === order.length) {
    yield [terms.map((term) => known.get(term)), env];
    return;
  }
  for (const [value, e] of evaluate(order[i], env)) {
    known.set(order[i], value);
    yield* walkHead(terms, order, i + 1, e, known);
  }
}

// A rule's head path past its node's ground prefix: the head name and the leading ground segments name the
// node the rule set sits at, so only the rest reaches the merged document (`p.q[r].s` at `data.test.p.q`
// contributes the path `[r, s]`).
function remainingPath(rule) {
  let n = 0;
  for (const seg of rule.ref.path) {
    if (seg.kind !== 'Scalar') break;
    n += 1;
  }
  return rule.ref.path.slice(n);
}

// Every [path, value, isSet] one definition gives: its body's answers, its head's values, its value or key.
function* ruleAnswers(rule, ctx, depth = 0) {
  let held = false;
  for (const env of evalBody(rule.body, Env.of(ctx))) {
    held = true;
    for (const [path, e] of headPathValues(remainingPath(rule), env)) {
      if (rule.key !== null) {
        for (const [k] of evaluate(rule.key, e)) yield [path, k, true];
      } else if (rule.value === null) {
        yield [path, true, false];
      } else {
        for (const [v] of evaluate(rule.value, e)) yield [path, v, false];
      }
    }
  }
  if (!held && rule.else !== null && depth === 0) yield* ruleAnswers(rule.else, ctx, depth + 1);
}

// One definition's entries into the merge; a builtin's failure sets the error aside and drops the rule.
function collectRule(root, prefix, rule, ctx) {
  try {
    for (const [path, value, isSet] of ruleAnswers(rule, ctx)) {
      const full = [...prefix, ...path];
      if (isSet) insertMember(root, full, value);
      else insertValue(root, full, value);
    }
  } catch (err) {
    const builtin = err instanceof RegoError && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);
    if (builtin) {
      ctx.builtinErrors.push(err);
      if (ctx.strict) throw err;
      return;
    }
    throw err;
  }
}

// A tree child's entries into the merge, by the kind of rule set it holds (or none: its extent splits by path).
function collectChild(root, prefix, node, ctx) {
  const rs = node.rules;
  if (rs === null) {
    for (const child of node.children.values()) collectChild(root, [...prefix, child.key], child, ctx);
    return;
  }
  if (rs.kind === 'function') return;
  if (rs.kind === 'ref') {
    const stack = startRuleSet(rs, ctx);
    try {
      collectRuleSet(root, prefix, rs, ctx);
    } finally {
      stack.pop();
    }
    return;
  }
  const doc = nodeDocument(node, ctx);
  if (doc === undefined) return;
  if (rs.kind === 'set') {
    insertSet(root, prefix, doc);
    return;
  }
  if (rs.kind === 'object') {
    for (const [k, v] of doc.entries()) insertValue(root, [...prefix, k], v);
    return;
  }
  insertValue(root, prefix, doc);
}

// A ref rule set's own definitions plus the documents of the tree nodes under it, at `prefix`.
function collectRuleSet(root, prefix, rs, ctx) {
  for (const rule of rs.rules) collectRule(root, prefix, rule, ctx);
  const treeNode = treeNodeAt(ctx.program.tree, rs.path);
  if (treeNode === undefined) return;
  for (const child of treeNode.children.values()) collectChild(root, [...prefix, child.key], child, ctx);
}

function evalRefHeads(rs, ctx) {
  const stack = startRuleSet(rs, ctx);
  try {
    const root = newNode(null);
    collectRuleSet(root, [], rs, ctx);
    if (root.children.size === 0) return undefined;
    return toValue(root);
  } finally {
    stack.pop();
  }
}

defineRule('ref', { value: evalRefHeads });
