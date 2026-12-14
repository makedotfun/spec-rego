// L034-rule-conflicts: Compile-time rule conflict checks (DESIGN.md "Compile stages").
// Checks multiple defaults, mixed rule kinds / differing function arities on one path,
// package-vs-rule conflicts, and ancestor-vs-descendant rule conflicts in OPA v1.23.0's order.

import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { refPathText } from '../core/text.js';
import { compareStrings, isNumber, keyOf } from '../core/value.js';

const LATER_ERRORS = new Set([CODES.type, CODES.unsafeVar, CODES.recursion]);

const segKey = (v) => (isNumber(v) ? `n:${v.text}` : keyOf(v));
const nodeAt = (tree, path) => path.reduce((n, seg) => n?.children.get(segKey(seg)), tree);
const pkgDotted = (segs) => segs.map((s) => (typeof s.value === 'string' ? s.value : String(s.value))).join('.');

function modulesInOrder(modules) {
  return modules
    .map((mod, idx) => ({ mod, idx, name: `module-${idx}.rego` }))
    .sort((a, b) => compareStrings(a.name, b.name));
}

function ruleListInOrder(rs) {
  const all = [...rs.defaults, ...rs.rules];
  return all.sort((a, b) => {
    const cmp = compareStrings(`module-${a.module}.rego`, `module-${b.module}.rego`);
    return cmp !== 0 ? cmp : (a.line ?? 0) - (b.line ?? 0);
  });
}

function objVarSuffix(rule) {
  if (rule.kind !== 'object') return '';
  const seg = rule.ref?.path?.find((s) => s.kind === 'Var');
  return seg ? `[${seg.name}]` : '';
}

function ruleDisplayPath(rs, rule) {
  return `${refPathText(rs.path)}${objVarSuffix(rule)}`;
}

function checkMultipleDefaults(ordered, tree, errors) {
  const seen = new Set();
  for (const { mod } of ordered) {
    const pkg = mod.package.path.map((s) => s.value);
    for (const rule of mod.rules) {
      if (!rule.default) continue;
      const ground = [];
      for (const seg of rule.ref.path) {
        if (seg.kind !== 'Scalar') break;
        ground.push(seg.value);
      }
      const node = nodeAt(tree, [...pkg, rule.ref.head.name, ...ground]);
      if (!node?.rules || seen.has(node)) continue;
      seen.add(node);
      if (node.rules.defaults.length > 1) {
        const defs = [...node.rules.defaults].sort((a, b) => {
          const cmp = compareStrings(`module-${a.module}.rego`, `module-${b.module}.rego`);
          return cmp !== 0 ? cmp : (a.line ?? 0) - (b.line ?? 0);
        });
        const locs = defs.map((d) => `module-${d.module}.rego:${d.line}`).join(', ');
        errors.push({ code: CODES.type, message: `multiple default rules ${refPathText(node.rules.path)} found at ${locs}` });
      }
    }
  }
}

function effectiveKind(rule) {
  if (rule.default) return rule.args !== null ? 'function' : 'complete';
  return rule.kind;
}

function checkSamePathKinds(rs, errors) {
  const all = ruleListInOrder(rs);
  if (all.length <= 1) return false;
  const firstKind = effectiveKind(all[0]);
  const firstArity = all[0].args !== null ? all[0].args.length : null;
  for (let i = 1; i < all.length; i++) {
    const cur = all[i];
    const k = effectiveKind(cur);
    const arity = cur.args !== null ? cur.args.length : null;
    if (k !== firstKind || (k === 'function' && arity !== firstArity)) {
      errors.push({ code: CODES.type, message: `conflicting rules ${ruleDisplayPath(rs, cur)} found` });
      return true;
    }
  }
  return false;
}

function collectDescendants(node, onlyFunctions, out) {
  for (const child of node.children.values()) {
    if (child.rules !== null) {
      const rs = child.rules;
      if (!onlyFunctions || rs.kinds.has('function')) {
        for (const r of ruleListInOrder(rs)) {
          if (!onlyFunctions || effectiveKind(r) === 'function') {
            out.push({ path: refPathText(rs.path), rule: r });
          }
        }
      }
    }
    collectDescendants(child, onlyFunctions, out);
  }
}

function checkDescendants(node, errors) {
  const rs = node.rules;
  if (!rs) return;
  const list = ruleListInOrder(rs);
  const lead = list[0];
  if (!lead) return;
  const onlyFunctions = effectiveKind(lead) === 'object';
  const hits = [];
  collectDescendants(node, onlyFunctions, hits);
  if (hits.length === 0) return;
  hits.sort((a, b) => {
    const cmp = compareStrings(`module-${a.rule.module}.rego`, `module-${b.rule.module}.rego`);
    return cmp !== 0 ? cmp : (a.rule.line ?? 0) - (b.rule.line ?? 0);
  });
  const lines = hits.map((h) => `  rule ${h.path} at module-${h.rule.module}.rego:${h.rule.line}`).join('\n');
  errors.push({ code: CODES.type, message: `rule ${ruleDisplayPath(rs, lead)} conflicts with:\n${lines}` });
}

function collectOrderedNodes(ordered, tree) {
  const nodes = [];
  const seen = new Set();
  const addNode = (node, pkgMod) => {
    if (!node) return;
    if (!seen.has(node)) {
      seen.add(node);
      nodes.push({ node, pkgMods: pkgMod ? [pkgMod] : [] });
    } else if (pkgMod) {
      const entry = nodes.find((x) => x.node === node);
      if (entry) entry.pkgMods.push(pkgMod);
    }
  };
  for (const { mod } of ordered) {
    const pkgVals = mod.package.path.map((s) => s.value);
    addNode(nodeAt(tree, pkgVals), mod);
    for (const rule of mod.rules) {
      const ground = [];
      for (const seg of rule.ref.path) {
        if (seg.kind !== 'Scalar') break;
        ground.push(seg.value);
      }
      addNode(nodeAt(tree, [...pkgVals, rule.ref.head.name, ...ground]), null);
    }
  }
  return nodes;
}

/** checkRuleConflicts(program): the `conflicts` compile stage. */
export function checkRuleConflicts(program) {
  if (!program?.tree) return;
  const ordered = modulesInOrder(program.modules ?? []);
  const errors = [];
  checkMultipleDefaults(ordered, program.tree, errors);
  if (errors.length > 0) throw compileErrors(errors);

  for (const { node, pkgMods } of collectOrderedNodes(ordered, program.tree)) {
    const rs = node.rules;
    if (!rs) continue;
    const all = ruleListInOrder(rs);
    const lead = all[0];
    if (pkgMods.length > 0 && lead && effectiveKind(lead) !== 'object') {
      const pkgText = pkgDotted(pkgMods[0].package.path);
      errors.push({
        code: CODES.type,
        message: `package ${pkgText} conflicts with rule ${lead.ref.head.name} defined at module-${lead.module}.rego:${lead.line}`,
      });
    }
    checkSamePathKinds(rs, errors);
    checkDescendants(node, errors);
    if (errors.length > 0) throw compileErrors(errors);
  }
}

defineStage('conflicts', checkRuleConflicts);

onStageError((stage, error, program) => {
  if (stage === 'modules' && program?.tree && LATER_ERRORS.has(error?.code)) {
    checkRuleConflicts(program);
  }
  return false;
});
