// The types stage (L035-type-check): every rule body and the query type-checked, with rule
// and function result types inferred from the rules themselves. Errors are collected across
// all rules and reported in OPA's order: module errors by source position (a node's start:
// a call's function, an infix call's left operand, a ref's head), the query's in the order
// they are found. Rules are checked before the query, as OPA compiles the modules first.

import { CODES } from '../../core/errors.js';
import { refPathText } from '../../core/text.js';
import { isNumber, keyOf } from '../../core/value.js';
import { tvarOf, typeOf } from './infer.js';
import { groundValue } from './types.js';
import { patternVars, reorderBody } from './reorder.js';
import { ANY, BOOLEAN, STRING, unionOf } from './types.js';
import { commitJournal, journalMark, rollback, unify } from './unify.js';
import { instantiate } from './decl.js';
import { localIndices, someInDomainTypes, someInSuffix } from './check-helpers.js';

function segKey(v) {
  return isNumber(v) ? `n:${v.text}` : keyOf(v);
}

function childOf(node, key) {
  return node?.children.get(segKey(key));
}

function nodeAt(tree, path) {
  return path.reduce(childOf, tree);
}

import { assignSeq, sortedModules } from './seq.js';
export function makeContext(program) {
  const cx = {
    tree: program.tree,
    ordered: sortedModules(program),
    errors: [],
    appendSeq: 0,
    ruleResults: new Map(),
    busy: new Set(),
    childOf,
    nodeAt,
    refPathText,
    typeOf(term, env) {
      return typeOf(term, env, cx);
    },
    record(node, message) {
      // Inside an every body OPA's checker runs check-only: unification failures (match
      // errors, invalid arguments) are not reported, while undefined refs and functions
      // used as references still are.
      if (cx.checkOnly && (message === 'match error' || message.endsWith(': invalid argument(s)'))) return;
      cx.errors.push({ seq: node?._seq ?? 0, idx: cx.appendSeq++, code: CODES.type, message });
    },
    outerNames(env) {
      return [...env.keys()];
    },
    checkBody(body, env, produced) {
      checkBody(body, env, produced, cx);
    },
    ruleSetType(node) {
      return ruleSetType(node, cx);
    },
    functionType(node) {
      return functionType(node, cx);
    },
    extentType(node) {
      return extentType(node, cx);
    },
  };
  cx.packagePaths = new Set();
  for (const mod of program.modules) {
    const path = mod.package.path.map((s) => s.value);
    for (let i = 1; i <= path.length; i++) cx.packagePaths.add(path.slice(0, i).map(segKey).join('/'));
  }
  Object.assign(cx, localIndices(program, cx.ordered));
  assignSeq(program, cx);
  return cx;
}

// The segment OPA's rewrite of a some-in appends to its domain ref: the key pattern's
// text, or the value variable's local name.

function checkLiteral(lit, env, produced, cx) {
  for (const m of lit.with ?? []) typeOf(m.value, env, cx);
  switch (lit.kind) {
    case 'Expr':
      // A call that is the expression itself may carry an output argument; a nested
      // call may not, and a statement equal binds where a nested one only checks.
      if (lit.term.kind === 'Call') lit.term._stmt = true;
      typeOf(lit.term, env, cx);
      break;
    case 'Some':
      for (const v of lit.vars) tvarOf(env, v.name);
      break;
    case 'SomeIn': {
      const suffix = someInSuffix(lit, cx);
      const before = cx.errors.length;
      if (lit.domain.kind === 'Ref') cx.refSuffix = { term: lit.domain, suffix };
      const dom = typeOf(lit.domain, env, cx);
      cx.refSuffix = null;
      const { elem, keyT } = someInDomainTypes(lit, dom, suffix, cx.errors.length > before, cx);
      const mark = journalMark();
      let ok = unify(typeOf(lit.value, env, cx), elem);
      if (ok && lit.key) ok = unify(typeOf(lit.key, env, cx), keyT);
      if (!ok) {
        rollback(mark);
        cx.record(lit, 'match error');
      }
      break;
    }
    case 'Every': {
      typeOf(lit.domain, env, cx);
      // OPA checks an every body check-only, its key and value variables any-typed: no
      // unification inside it binds or fails, and the domain's own type is unchecked.
      const child = new Map(env);
      for (const v of [...patternVars(lit.value), ...(lit.key ? patternVars(lit.key) : [])]) child.set(v, ANY);
      const innerProduced = [...produced, ...patternVars(lit.value), ...(lit.key ? patternVars(lit.key) : [])];
      const mark = journalMark();
      const wasCheckOnly = cx.checkOnly;
      cx.checkOnly = true;
      checkBody(lit.body, child, innerProduced, cx);
      cx.checkOnly = wasCheckOnly;
      rollback(mark);
      break;
    }
    case 'And':
      checkBody(lit.left, env, produced, cx);
      checkBody(lit.right, env, produced, cx);
      break;
    case 'Or': {
      for (const side of [lit.left, lit.right]) {
        const mark = journalMark();
        checkBody(side, new Map(env), produced, cx);
        rollback(mark);
      }
      break;
    }
    default:
      break;
  }
}

export function checkBody(body, env, produced, cx) {
  for (const lit of reorderBody(body, produced, cx)) {
    if (lit.negated) {
      const mark = journalMark();
      checkLiteral(lit, env, produced, cx);
      rollback(mark);
    } else {
      checkLiteral(lit, env, produced, cx);
    }
  }
}

function groundPrefixLen(ref) {
  let n = 0;
  while (n < ref.path.length && ref.path[n].kind === 'Scalar') n++;
  return n;
}

// One rule checked: its argument pattern types, then its body in safety order, then its
// head. Answers {argTypes, keyT, valT, segTypes} for the rule set's type.
export function checkRule(rule, cx) {
  if (cx.ruleResults.has(rule)) return cx.ruleResults.get(rule);
  if (cx.busy.has(rule)) return null;
  cx.busy.add(rule);
  // A rule reached through a ref inside an every body (or any check-only scope) is still
  // checked in full: its errors count and its type bindings stand. Without this, the
  // enclosing scope would suppress its errors, cache the silenced result, and roll back
  // its type bindings.
  const wasCheckOnly = cx.checkOnly;
  cx.checkOnly = false;
  const jmark = journalMark();
  const env = new Map();
  const argTypes = (rule.args ?? []).map((a) => typeOf(a, env, cx));
  const produced = (rule.args ?? []).flatMap((a) => patternVars(a));
  checkBody(rule.body, env, produced, cx);
  const segTypes = rule.ref.path.map((s) => typeOf(s, env, cx));
  const keyT = rule.key ? typeOf(rule.key, env, cx) : null;
  const valT = rule.value ? typeOf(rule.value, env, cx) : BOOLEAN;
  const result = { argTypes, keyT, valT, segTypes };
  cx.ruleResults.set(rule, result);
  commitJournal(jmark);
  cx.checkOnly = wasCheckOnly;
  cx.busy.delete(rule);
  return result;
}

function eachRule(node) {
  const out = [];
  const visit = (rule) => {
    out.push(rule);
    if (rule.else) visit(rule.else);
  };
  for (const rule of node.rules.rules) visit(rule);
  if (node.rules.default) out.push(node.rules.default);
  return out;
}

function ruleSetType(node, cx) {
  const rs = node.rules;
  const results = eachRule(node).map((rule) => checkRule(rule, cx));
  let type;
  if (rs.kind === 'set') {
    type = { t: 'set', of: unionOf(results.map((r) => r?.keyT ?? ANY)) };
  } else if (rs.kind === 'object') {
    type = {
      t: 'object', entries: null, dyn: true, optStatic: false,
      keyOfT: unionOf(results.map((r) => r?.keyT ?? ANY)),
      valOf: unionOf(results.map((r) => r?.valT ?? ANY)),
    };
  } else if (rs.kind === 'ref') {
    type = unionOf(results.map((r) => (r === null ? ANY : refRuleType(r, node))));
  } else if (rs.kind === 'function') {
    // A function is not a value: an extent object holding one directly (`data.test`
    // with a function `f`) does not unify with a collection type, so `count(data.test)`
    // is an invalid argument while `count(data)` still answers.
    type = { t: 'function' };
  } else {
    type = unionOf(results.map((r) => r?.valT ?? ANY));
  }
  return instantiate(type);
}

// A ref-headed rule's type: the value (or set of keys) nested under its head segments past
// the ground prefix the tree node holds: a ground segment a static field, another segment
// a dynamic key of its type.
function refRuleType(result, node) {
  const rule = node.rules.rules[0];
  const prefix = groundPrefixLen(rule.ref);
  let type = result.keyT !== null && rule.key !== null && rule.value === null
    ? { t: 'set', of: result.keyT }
    : result.valT;
  for (let i = rule.ref.path.length - 1; i >= prefix; i--) {
    const seg = rule.ref.path[i];
    const ground = groundValue(seg);
    if (ground !== undefined) {
      type = {
        t: 'object',
        entries: new Map([[keyOf(ground), { key: ground, type }]]),
        dyn: true, optStatic: true, keyOfT: ANY, valOf: ANY,
      };
    } else {
      type = {
        t: 'object', entries: null, dyn: true, optStatic: false,
        keyOfT: result.segTypes[i], valOf: type,
      };
    }
  }
  return type;
}

function functionType(node, cx) {
  const results = eachRule(node).map((rule) => checkRule(rule, cx));
  const arity = node.rules.rules[0]?.args?.length ?? node.rules.default?.args?.length ?? 0;
  const args = [];
  for (let i = 0; i < arity; i++) args.push(unionOf(results.map((r) => r?.argTypes[i] ?? ANY)));
  const result = unionOf(results.map((r) => r?.valT ?? ANY));
  return { args: args.map(instantiate), result: instantiate(result) };
}

// The type of a rule tree node with no rules: an object of its children's types, with a
// dynamic part for the base document's keys (strings at a package, anything below one).
function extentType(node, cx) {
  const entries = new Map();
  for (const child of node.children.values()) {
    const type = child.rules ? ruleSetType(child, cx) : extentType(child, cx);
    entries.set(keyOf(child.key), { key: child.key, type });
  }
  return {
    t: 'object', entries, dyn: true, optStatic: true,
    keyOfT: STRING, valOf: ANY,
    extent: true, extentPkg: cx.packagePaths.has(node.path.map(segKey).join('/')),
  };
}

