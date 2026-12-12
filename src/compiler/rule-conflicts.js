// L034-rule-conflicts: rule conflicts at compile time (DESIGN.md "Compile stages"), as OPA v1.23.0's
// checkRuleConflicts decides them: at each node of the rule tree, a ground rule with rules below it (or a
// function below a rule whose ref is not ground) conflicts with those rules; single-value and multi-value
// rules that can define one document, arities that differ, a complete rule beside a partial one, and a set
// beside an object of sets are conflicting rules; several defaults are their own error. A package declared
// where a ground rule stands conflicts with that rule. Every message is OPA's, letter for letter, the name
// being the last rule at the node as OPA writes its ref. The core's modules stage already refuses some
// mixed kinds in its own words, earlier than this stage: a review of that refusal answers with OPA's error
// instead, or lets the compile go on when OPA finds no conflict there.

import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { KEYWORDS } from '../core/syntax.js';
import { textOf } from '../core/text.js';
import { arrayOf, compare, compareStrings, equal, isNumber, objectOf, setOf } from '../core/value.js';

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

// The value of a ground term, or undefined when the term is not ground (a variable, a ref, a call, ...).
function groundValue(term) {
  if (term.kind === 'Scalar') return term.value;
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    const items = term.items.map(groundValue);
    if (items.includes(undefined)) return undefined;
    return term.kind === 'ArrayTerm' ? arrayOf(items) : setOf(items);
  }
  if (term.kind === 'ObjectTerm') {
    const pairs = term.entries.map(([k, v]) => [groundValue(k), groundValue(v)]);
    if (pairs.flat().includes(undefined)) return undefined;
    return objectOf(pairs);
  }
  return undefined;
}

// A ref segment as OPA writes it after the head: `.name` for a name that is no keyword, else in brackets.
function segmentText(term) {
  if (term.kind === 'Var') return `[${term.name.replace(/_\$\d+$/, '_')}]`;
  const value = groundValue(term);
  if (value !== undefined) {
    return typeof value === 'string' && NAME.test(value) && !KEYWORDS.includes(value)
      ? `.${value}`
      : `[${textOf(value)}]`;
  }
  return `[${term.text}]`;
}

// The tree key of a ground segment: a number by its text as written, any other value by its value.
function segmentKey(value) {
  return isNumber(value) ? `n:${value.text}` : `v:${textOf(value)}`;
}

// One rule read for this check: its full ref under `data`, where its ground prefix ends, OPA's kind for it
// (multi-value is a `contains` head), its arity, and where it stands.
function ruleInfo(mod, rule) {
  const contains = rule.kind === 'set' || (rule.kind === 'ref' && rule.key !== null);
  const head = [rule.ref.head.name, ...rule.ref.path];
  const segments = [
    ...mod.package.path.map((seg) => seg.value),
    rule.ref.head.name,
    ...rule.ref.path,
  ];
  const values = segments.map((seg) => (typeof seg === 'string' ? seg : groundValue(seg)));
  let ground = 0;
  while (ground < values.length && values[ground] !== undefined) ground += 1;
  const text = `data${segments.map((seg) => (typeof seg === 'string' ? `.${seg}` : segmentText(seg))).join('')}`;
  return {
    rule,
    head,
    values,
    ground,
    isGround: ground === segments.length,
    multi: contains,
    arity: rule.args === null ? 0 : rule.args.length,
    isFunction: rule.args !== null && rule.args.length > 0,
    text,
    at: `module-${rule.module}.rego:${rule.line}`,
  };
}

// The modules in file-name order (`module-10.rego` before `module-2.rego`), as the modules stage takes them.
function orderedModules(modules) {
  return modules
    .map((mod, idx) => ({ mod, name: `module-${idx}.rego` }))
    .sort((a, b) => compareStrings(a.name, b.name))
    .map((entry) => entry.mod);
}

// The rule tree of the program: a node per ground prefix, its rules and its children, package nodes included.
function buildTree(modules) {
  const root = { children: new Map(), rules: [] };
  const ensure = (values) => {
    let node = root;
    for (const value of values) {
      const key = segmentKey(value);
      if (!node.children.has(key)) node.children.set(key, { children: new Map(), rules: [] });
      node = node.children.get(key);
    }
    return node;
  };
  for (const mod of modules) {
    ensure(mod.package.path.map((seg) => seg.value));
    for (const rule of mod.rules) {
      const info = ruleInfo(mod, rule);
      ensure(info.values.slice(0, info.ground)).rules.push(info);
    }
  }
  return root;
}

// Whether ref `a` has ref `b` as a prefix, segment by segment by value.
function hasPrefix(a, b) {
  return b.length <= a.length && b.every((seg, i) => seg !== undefined && a[i] !== undefined && equal(seg, a[i]));
}

function compareRefs(a, b) {
  const n = Math.min(a.values.length, b.values.length);
  for (let i = 0; i < n; i += 1) {
    const x = a.values[i];
    const y = b.values[i];
    if (x === undefined || y === undefined) {
      const order = compareStrings(a.text, b.text);
      if (order !== 0) return order;
      continue;
    }
    const order = compare(x, y);
    if (order !== 0) return order;
  }
  return a.values.length - b.values.length;
}

// The rules below `node` that `keep` takes, one per ref prefix, in OPA's ref order.
function flattenBelow(node, keep) {
  const found = [];
  const visit = (child) => {
    for (const info of child.rules) {
      if (!keep(info)) continue;
      if (found.some((other) => hasPrefix(info.values, other.values))) continue;
      for (let i = found.length - 1; i >= 0; i -= 1) {
        if (hasPrefix(found[i].values, info.values)) found.splice(i, 1);
      }
      found.push(info);
    }
    for (const next of child.children.values()) visit(next);
  };
  for (const child of node.children.values()) visit(child);
  return found.sort(compareRefs);
}

// Whether two refs can name one document: no position where both are ground and differ.
function refsOverlap(a, b) {
  const n = Math.min(a.values.length, b.values.length);
  for (let i = 0; i < n; i += 1) {
    if (a.values[i] !== undefined && b.values[i] !== undefined && !equal(a.values[i], b.values[i])) return false;
  }
  return true;
}

// The rules below the node that a rule at the node conflicts with, or null.
function belowConflicts(node, rules) {
  if (node.children.size === 0) return null;
  if (rules.some((info) => info.isGround)) {
    const below = flattenBelow(node, () => true);
    if (below.length > 0) return below;
  }
  if (rules.some((info) => !info.isGround)) {
    const below = flattenBelow(node, (info) => info.isFunction);
    if (below.length > 0) return below;
  }
  return null;
}

// The conflict error of one tree node, or null: OPA's switch, in its order.
function nodeError(node) {
  const rules = node.rules;
  if (rules.length === 0) return null;
  const name = rules[rules.length - 1].text;
  const conflicts = belowConflicts(node, rules);
  if (conflicts !== null) {
    const lines = conflicts.map((info) => `  rule ${info.text} at ${info.at}`).join('\n');
    return { code: CODES.type, message: `rule ${name} conflicts with:\n${lines}` };
  }
  const kinds = new Set(rules.map((info) => info.multi));
  const arities = new Set(rules.map((info) => info.arity));
  const complete = rules.filter((info) => !info.multi && info.isGround).length;
  const partial = rules.length - complete;
  const mixedOverlap = rules.some((a, i) => rules.slice(i + 1).some(
    (b) => a.multi !== b.multi && refsOverlap(a, b),
  ));
  const setBesideObject = rules.some((info) => info.multi && info.isGround)
    && rules.some((info) => info.multi && !info.isGround);
  if ((kinds.size > 1 && mixedOverlap) || arities.size > 1 || (complete >= 1 && partial >= 1) || setBesideObject) {
    return { code: CODES.type, message: `conflicting rules ${name} found` };
  }
  const defaults = rules.filter((info) => info.rule.default);
  if (defaults.length > 1) {
    const places = defaults.map((info) => info.at).join(', ');
    return { code: CODES.type, message: `multiple default rules ${name} found at ${places}` };
  }
  return null;
}

// A package path as OPA writes it in `package pkg.q.r conflicts with ...`.
function packageText(path) {
  return path.map((seg, i) => {
    if (i === 0) return seg;
    return NAME.test(seg) ? `.${seg}` : `[${textOf(seg)}]`;
  }).join('');
}

// The packages declared where a ground rule stands, each against that rule.
function packageErrors(modules) {
  const errors = [];
  for (const mod of modules) {
    for (const rule of mod.rules) {
      const info = ruleInfo(mod, rule);
      if (!info.isGround) continue;
      for (const other of modules) {
        if (other === mod) continue;
        const otherPkg = other.package.path.map((seg) => seg.value);
        const same = otherPkg.length === info.values.length
          && otherPkg.every((seg, i) => seg === info.values[i]);
        if (!same) continue;
        const headText = info.head.map((seg, i) => (i === 0 ? seg : segmentText(seg))).join('');
        errors.push({
          code: CODES.type,
          message: `package ${packageText(otherPkg)} conflicts with rule ${headText} defined at ${info.at}`,
        });
      }
    }
  }
  return errors;
}

/** Every rule-conflict error of the program, in OPA's order: the tree first, then the packages. */
function conflictErrors(program) {
  const modules = orderedModules(program.modules);
  const errors = [];
  const visit = (node) => {
    const error = nodeError(node);
    if (error !== null) errors.push(error);
    for (const child of node.children.values()) visit(child);
  };
  visit(buildTree(modules));
  return [...errors, ...packageErrors(modules)];
}

/** checkRuleConflicts(program): the `conflicts` stage: the conflicting rules reported. */
export function checkRuleConflicts(program) {
  const errors = conflictErrors(program);
  if (errors.length > 0) throw compileErrors(errors);
}

defineStage('conflicts', checkRuleConflicts);

// The modules stage refuses some mixed kinds before this stage runs, in its own words. When OPA's answer
// differs, OPA's stands; when OPA finds no conflict, the compile goes on.
onStageError((name, error, program) => {
  if (name !== 'modules' || typeof error?.message !== 'string') return false;
  if (!error.message.startsWith('conflicting rules ')) return false;
  const errors = conflictErrors(program);
  if (errors.length === 0) return true;
  if (errors[0].message === error.message) return false;
  throw compileErrors(errors);
});
