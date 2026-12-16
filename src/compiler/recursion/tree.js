// OPA's GetRulesDynamic over this program's rule tree, and the rule refs it compares against a source ref.

import { compare, isNumber, keyOf } from '../../core/value.js';
import { groundValue, isGroundTerm, refTerms } from './terms.js';

const writtenKey = (v) => (isNumber(v) ? `n:${v.text}` : keyOf(v));

function childOf(node, term) {
  if (!isGroundTerm(term)) return undefined;
  const got = groundValue(term);
  if (!got.ok) return undefined;
  return node.children.get(writtenKey(got.value));
}

function addNodeRules(node, byRaw, out) {
  if (node.rules === null || node.rules === undefined) return;
  for (const raw of [...(node.rules.rules ?? []), ...(node.rules.defaults ?? [])]) {
    const model = byRaw.get(raw);
    if (model !== undefined) out.push(model);
  }
}

function collectSubtree(node, byRaw, out) {
  addNodeRules(node, byRaw, out);
  for (const child of node.children.values()) collectSubtree(child, byRaw, out);
}

function constEqual(a, b) {
  if (!isGroundTerm(a) || !isGroundTerm(b)) return false;
  const ga = groundValue(a);
  const gb = groundValue(b);
  return ga.ok && gb.ok && compare(ga.value, gb.value) === 0;
}

function refsMayIntersect(ruleModel, refTerms, from) {
  const ruleTerms = refTermsOfModel(ruleModel);
  for (let i = from; i < ruleTerms.length && i < refTerms.length; i += 1) {
    const a = ruleTerms[i];
    const b = refTerms[i];
    if (isGroundTerm(a) && isGroundTerm(b) && !constEqual(a, b)) return false;
  }
  return true;
}

export const refTermsOfModel = (model) => refTerms(model.ref);

function addIntersecting(node, refTerms, from, byRaw, out) {
  if (node.rules === null || node.rules === undefined) return;
  for (const raw of [...(node.rules.rules ?? []), ...(node.rules.defaults ?? [])]) {
    const model = byRaw.get(raw);
    if (model !== undefined && refsMayIntersect(model, refTerms, from)) out.push(model);
  }
}

function walkDynamic(terms, node, at, refTerms, byRaw, out) {
  if (at >= terms.length) {
    collectSubtree(node, byRaw, out);
    return;
  }
  const term = terms[at];
  if (isGroundTerm(term)) {
    const child = childOf(node, term);
    if (child === undefined) return;
    addIntersecting(child, refTerms, at + 1, byRaw, out);
    walkDynamic(terms, child, at + 1, refTerms, byRaw, out);
    return;
  }
  for (const child of node.children.values()) {
    addIntersecting(child, refTerms, at + 1, byRaw, out);
    walkDynamic(terms, child, at + 1, refTerms, byRaw, out);
  }
}

function collectUnique(out, seen, result) {
  for (const model of out) {
    if (seen.has(model)) continue;
    seen.add(model);
    result.push(model);
  }
}

/** The rule models a normalized ref may select, as OPA's GetRulesDynamicWithOpts does (no hidden filtering). */
export function rulesDynamic(tree, refTerms, byRaw) {
  if (tree === null || tree === undefined || refTerms.length === 0) return [];
  const head = refTerms[0];
  if (!(head.kind === 'Var' && head.name === 'data')) return [];
  const out = [];
  walkDynamic(refTerms, tree, 1, refTerms, byRaw, out);
  const result = [];
  collectUnique(out, new Set(), result);
  return result;
}
