// The conflicting-rules and function-error candidates of a program, with source-order keys: a
// conflict at its first rule's head, an undefined function or wrong arity at its call site.

import { compareKeys } from './kinds.js';
import { orderedModules } from './locals.js';

export function pathKey(ref) {
  const segs = [];
  if (ref.head.kind === 'Var' && ref.head.name !== 'data' && ref.head.name !== 'input') segs.push(ref.head.name);
  for (const seg of ref.path) {
    if (seg.kind !== 'Scalar' || typeof seg.value !== 'string') return null;
    segs.push(seg.value);
  }
  return segs.join('.');
}

function ruleKind(rule) {
  if (rule.args) return 'function';
  const hasKey = rule.key !== null && rule.key !== undefined;
  const hasValue = rule.value !== null && rule.value !== undefined;
  if (hasKey && hasValue) return 'partial-object';
  if (hasKey) return 'contains';
  return 'complete';
}

// The conflicting-rules candidate: the first rule (in file order) whose path another rule conflicts
// with, at that rule's head. The modules stage's own error stands for it.
export function conflictsCandidate(program) {
  const byPath = new Map();
  orderedModules(program.modules).forEach((mod, modIndex) => {
    const pkg = pathKey(mod.package);
    mod.rules.forEach((rule, ruleIndex) => {
      if (rule.default) return;
      const name = pathKey(rule.ref);
      if (pkg === null || name === null) return;
      const key = `${pkg}.${name}`;
      if (!byPath.has(key)) byPath.set(key, []);
      byPath.get(key).push({ rule, modIndex, ruleIndex, kind: ruleKind(rule), arity: rule.args?.length });
    });
  });
  let best = null;
  for (const entries of byPath.values()) {
    if (entries.length < 2) continue;
    const kinds = new Set(entries.map((e) => e.kind));
    const arities = new Set(entries.filter((e) => e.kind === 'function').map((e) => e.arity));
    if (kinds.size < 2 && arities.size < 2) continue;
    const first = entries[0];
    const candidate = { stage: 'conflicts', bad: `conflicting rules data.${[...byPath.entries()].find(([, v]) => v === entries)[0]} found`, key: [first.modIndex, first.ruleIndex, -1] };
    if (best === null || compareKeys(candidate.key, best.key) < 0) best = candidate;
  }
  return best;
}

// The undefined-function and arity candidates: calls no rule defines, at their call sites.
export function functionsCandidates(program, part) {
  const defined = new Map();
  for (const mod of program.modules) {
    const pkg = pathKey(mod.package);
    for (const rule of mod.rules) {
      if (!rule.args) continue;
      const name = pathKey(rule.ref);
      if (pkg !== null && name !== null) defined.set(`${pkg}.${name}`, rule.args.length);
    }
  }
  const candidates = [];
  const scanTerms = (terms, pkg, keyPrefix) => {
    let ord = 0;
    let comprOrd = 0;
    const visitTerm = (term, prefix) => {
      if (term === null || term === undefined) return;
      if (term.kind === 'Call') {
        const myOrd = ord;
        ord += 1;
        if (nodeTargetBad(term, pkg, defined)) {
          candidates.push({ stage: nodeTargetBad(term, pkg, defined), bad: null, key: [...prefix, myOrd] });
        }
        for (const arg of term.args) visitTerm(arg, prefix);
        return;
      }
      if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr' || term.kind === 'ObjectCompr') {
        const myOrd = comprOrd;
        comprOrd += 1;
        const heads = term.kind === 'ObjectCompr' ? [term.key, term.value] : [term.term];
        for (const head of heads) visitTerm(head, [...prefix, myOrd, -1]);
        scanBody(term.body, pkg, [...prefix, myOrd]);
        return;
      }
      for (const child of termChildren(term)) visitTerm(child, prefix);
    };
    for (const term of terms) visitTerm(term, keyPrefix);
  };
  const scanBody = (body, pkg, keyPrefix) => {
    body.forEach((literal, i) => {
      const terms = [...(literal.with ?? []).map((modifier) => modifier.value)];
      if (literal.kind === 'Expr') terms.push(literal.term);
      else if (literal.kind === 'SomeIn' || literal.kind === 'Every') terms.push(literal.domain, literal.key, literal.value);
      scanTerms(terms, pkg, [...keyPrefix, i]);
      if (literal.kind === 'Every') scanBody(literal.body, pkg, [...keyPrefix, i, 0]);
      else if (literal.kind === 'And' || literal.kind === 'Or') {
        scanBody(literal.left, pkg, [...keyPrefix, i, 0]);
        scanBody(literal.right, pkg, [...keyPrefix, i, 1]);
      }
    });
  };
  if (part === 'query') {
    scanBody(program.query, '', []);
    return candidates;
  }
  orderedModules(program.modules).forEach((mod, modIndex) => {
    const pkg = pathKey(mod.package);
    mod.rules.forEach((rule, ruleIndex) => {
      for (let link = rule; link !== null; link = link.else) {
        scanTerms([...(link.args ?? []), ...link.ref.path, link.key, link.value], pkg, [modIndex, ruleIndex, -1]);
        scanBody(link.body, pkg, [modIndex, ruleIndex]);
      }
    });
  });
  return candidates;
}

function termChildren(term) {
  switch (term.kind) {
    case 'Ref':
      return [term.head, ...term.path];
    case 'ArrayTerm':
    case 'SetTerm':
      return term.items;
    case 'ObjectTerm':
      return term.entries.flat();
    case 'Template':
      return term.parts.filter((part) => typeof part !== 'string');
    default:
      return [];
  }
}

// 'functions' for a call no rule defines, 'types' for a defined function called with the wrong
// number of arguments (the type checker's error, after safety), null for a sound call.
function nodeTargetBad(node, pkg, defined) {
  if (node.target?.kind === 'builtin') return null;
  const key = node.target?.kind === 'function'
    ? node.target.path.join('.')
    : (node.fn.head.kind === 'Var' && node.fn.head.name !== 'data' && node.fn.head.name !== 'input'
      ? (pkg ? `${pkg}.${node.fn.head.name}` : node.fn.head.name)
      : pathKey(node.fn));
  if (key === null || key === undefined) return null;
  const arity = defined.get(key);
  if (arity === undefined) return 'functions';
  return node.args.length !== arity && node.args.length !== arity + 1 ? 'types' : null;
}

