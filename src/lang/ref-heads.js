// L018-ref-heads: General ref heads: `p.q[x].r := v`, `a.b contains x`,
// variables anywhere in a head (DESIGN.md "Leaves").
//
// A ref rule set stands at its head's ground prefix and contributes a partial
// object document: each definition inserts its value, or its set element,
// at the path its head segments take under each body answer, and the extent
// of the rules below it is inserted after them (ref-heads/doc.js for the
// merging, ref-heads/evaluate.js for the demand-driven reading that keeps a
// direct lookup from seeing a sibling branch's conflict). An object rule on
// the same path is the same partial object, so the two kinds share a rule
// set; the compile checks that refuse the mixture, name a conflict by the
// rule set's path, or judge recursion by the path alone are answered here
// with OPA's own verdict (ref-heads/conflicts.js).

import { checkCalls } from '../compiler/modules/calls.js';
import { runChecks } from '../compiler/modules/checks.js';
import { treeNodeAt } from '../compiler/modules.js';
import { checkRefs } from '../compiler/modules/refs.js';
import { afterStages, onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { intercept } from '../core/eval.js';
import { defineRule } from '../core/registry.js';
import { spelling } from '../core/respell.js';
import {
  hasRefRule, orderedModules, recursionError, ruleConflicts, ruleInfos,
} from './ref-heads/conflicts.js';
import { ensureRefCache } from './ref-heads/cache.js';
import { plainOf } from './ref-heads/doc.js';
import { docAtNode } from './ref-heads/evaluate.js';
import { evalRef } from './ref-heads/walk.js';

function refValue(rs, ctx) {
  ensureRefCache(ctx);
  if (ctx.cache.has(rs)) return ctx.cache.get(rs);
  const doc = docAtNode(treeNodeAt(ctx.program.tree, rs.path), undefined, null, ctx, false);
  return plainOf(doc);
}

function refLookup(rs, key, ctx) {
  const doc = docAtNode(treeNodeAt(ctx.program.tree, rs.path), undefined, [key], ctx, false);
  return doc === undefined ? undefined : plainOf(doc).get(key);
}

defineRule('ref', { value: refValue, lookup: refLookup });
intercept('node', 'Ref', evalRef);

// A contains element term may bind a head segment (`p[q] contains input.o[q]`),
// as a value term may; the safety check is told so by reading the element
// term as one more literal of the body, in the respelled copy it judges.
spelling((program) => {
  for (const mod of program.modules) {
    for (const rule of mod.rules) {
      if (rule.kind === 'ref' && rule.key !== null) {
        const term = { kind: 'ArrayTerm', items: [rule.key], text: rule.key.text };
        rule.body = [...rule.body, { kind: 'Expr', term, negated: false, with: [], text: term.text }];
      }
    }
  }
});

// An object rule and a ref rule on one path are one partial object in OPA;
// the rule set is read as the ref kind from here on.
function normalizeMixed(tree) {
  const visit = (node) => {
    const rs = node.rules;
    if (rs !== null && rs.rules.some((rule) => rule.kind === 'ref')
      && rs.rules.some((rule) => rule.kind === 'object')) {
      rs.kind = 'ref';
      rs.kinds = new Set(['ref']);
    }
    node.children.forEach(visit);
  };
  visit(tree);
}

// The check families after the recursion family, which a refusal there cut short.
function laterChecks(program) {
  const ordered = orderedModules(program.modules);
  const kinds = [];
  checkCalls(ordered, program.tree, program.query, kinds, 'kinds');
  if (kinds.length > 0) throw compileErrors(kinds);
  const refs = [];
  checkRefs(ordered, program.tree, program.query, refs);
  if (refs.length > 0) throw compileErrors(refs);
}

// The modules stage refused a program OPA accepts, or named its refusal by
// the rule set's path: OPA's conflicts stand first, then its recursion, and
// a refusal neither explains is the stage's own.
onStageError((stage, error, program) => {
  if (stage !== 'modules' || program.tree === null) return false;
  if (!hasRefRule(ruleInfos(program))) return false;
  if (error?.code === CODES.compile) return false;
  const conflicts = ruleConflicts(program);
  if (conflicts.length > 0) throw conflicts[0].error;
  if (error?.code === CODES.recursion) {
    const cycle = recursionError(program, false);
    if (cycle !== null) throw cycle;
    laterChecks(program);
    return true;
  }
  if (error?.code === CODES.type && error.message.startsWith('conflicting rules ')) {
    normalizeMixed(program.tree);
    try {
      runChecks(orderedModules(program.modules), program.tree, program.query);
    } catch (refusal) {
      if (refusal?.code !== CODES.recursion) throw refusal;
      const cycle = recursionError(program, false);
      if (cycle !== null) throw cycle;
      laterChecks(program);
    }
    return true;
  }
  return false;
});

// What the modules stage cannot see: a ref head mixed with the other partial
// kind on one path, a rule under a complete, set or function rule, a function
// under a ref head, and a recursion cycle longer than it follows.
afterStages((program) => {
  if (!hasRefRule(ruleInfos(program))) return;
  const conflict = ruleConflicts(program).find((entry) => entry.ref);
  if (conflict !== undefined) throw conflict.error;
  const cycle = recursionError(program, true);
  if (cycle !== null) throw cycle;
});
