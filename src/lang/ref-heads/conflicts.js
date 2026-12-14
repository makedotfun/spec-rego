// The compile-time conflicts a general ref head takes part in (L018-ref-heads):
// rule kinds mixed on one path, a complete, set or function rule with rules
// under it (or a function under a partial rule), and recursion through a ref
// head, which OPA judges by the head's pattern rather than the rule set's path.
// Messages name a rule by its full head, a dynamic segment that is no variable
// as the local OPA rewrites it to.

import { writtenKey } from '../../compiler/modules.js';
import { CODES, regoError } from '../../core/errors.js';
import { refText } from '../../core/rule-values.js';
import { compareStrings } from '../../core/value.js';

/** The modules in file-name order, the order definitions are read in. */
export function orderedModules(modules) {
  return modules
    .map((mod, index) => ({ mod, name: `module-${index}.rego` }))
    .sort((a, b) => compareStrings(a.name, b.name))
    .map(({ mod }) => mod);
}

const isContains = (rule) => rule.key !== null && (rule.kind === 'set' || rule.kind === 'ref');

function opaKind(rule) {
  if (rule.args !== null) return 'function';
  if (isContains(rule)) return 'set';
  return rule.kind === 'object' || rule.kind === 'ref' ? 'object' : 'complete';
}

function groundSegments(rule) {
  const out = [rule.ref.head.name];
  for (const seg of rule.ref.path) {
    if (seg.kind !== 'Scalar') break;
    out.push(seg.value);
  }
  return out;
}

function segmentLabel(seg, locals) {
  if (seg.kind === 'Var') return `[${seg.name}]`;
  if (seg.kind === 'Scalar') return refText([seg.value]).slice('data'.length);
  const label = `[__local${locals.count}__]`;
  locals.count += 1;
  return label;
}

/** The text of a rule's head as OPA names it: `data.test.p[q].r`. */
function headLabel(pkgPath, rule) {
  const ground = [...pkgPath, ...groundSegments(rule)];
  const rest = rule.ref.path.slice(ground.length - pkgPath.length - 1);
  const locals = { count: 0 };
  return refText(ground) + rest.map((seg) => segmentLabel(seg, locals)).join('');
}

/** The label of a rule whose rule set stands at tree node `node`. */
export function nodeRuleLabel(node, rule) {
  const ground = groundSegments(rule).length;
  return headLabel(node.path.slice(0, node.path.length - ground), rule);
}

/** Every rule of the program in definition order, with the facts conflicts are judged by. */
export function ruleInfos(program) {
  const infos = [];
  for (const mod of orderedModules(program.modules)) {
    const pkgPath = mod.package.path.map((seg) => seg.value);
    for (const rule of mod.rules) {
      const groundPath = [...pkgPath, ...groundSegments(rule)];
      infos.push({
        rule,
        kind: opaKind(rule),
        groundPath,
        pathKey: groundPath.map(writtenKey).join('/'),
        label: headLabel(pkgPath, rule),
        pattern: [...pkgPath.map((value) => ({ kind: 'Scalar', value })),
          { kind: 'Scalar', value: rule.ref.head.name }, ...rule.ref.path],
      });
    }
  }
  return infos;
}

export const hasRefRule = (infos) => infos.some(({ rule }) => rule.kind === 'ref');

function kindConflicts(infos) {
  const found = [];
  const established = new Map();
  infos.forEach((info, order) => {
    const first = established.get(info.pathKey);
    if (first === undefined) established.set(info.pathKey, info);
    else if (first.kind !== info.kind) {
      found.push({ order, ref: first.rule.kind === 'ref' || info.rule.kind === 'ref',
        error: regoError(CODES.type, `conflicting rules ${info.label} found`) });
    }
  });
  return found;
}

const isPrefix = (short, long) => short.length < long.length
  && short.every((seg, i) => writtenKey(seg) === writtenKey(long[i]));

function ancestorConflicts(infos) {
  const found = [];
  infos.forEach((info, order) => {
    const ancestor = infos.find((other) => isPrefix(other.groundPath, info.groundPath)
      && (info.kind === 'function' || other.kind === 'complete' || other.kind === 'function'
        || (other.kind === 'set' && other.pattern.length === other.groundPath.length)));
    if (ancestor !== undefined) {
      const { rule } = info;
      found.push({ order, ref: ancestor.rule.kind === 'ref' || rule.kind === 'ref',
        error: regoError(CODES.type,
          `rule ${ancestor.label} conflicts with:\n  rule ${info.label} at module-${rule.module}.rego:${rule.line}`) });
    }
  });
  return found;
}

/** Every kind or ancestor conflict of the program, in the order of the rule that offends. */
export function ruleConflicts(program) {
  const infos = ruleInfos(program);
  return [...kindConflicts(infos), ...ancestorConflicts(infos)].sort((a, b) => a.order - b.order);
}

function termChildren(term, out) {
  if (term === null || typeof term !== 'object') return;
  out.push(term);
  if (term.kind === 'Ref') {
    termChildren(term.head, out);
    term.path.forEach((seg) => termChildren(seg, out));
  } else if (term.kind === 'Call') {
    term.args.forEach((arg) => termChildren(arg, out));
  } else if (term.items) term.items.forEach((item) => termChildren(item, out));
  else if (term.entries) term.entries.flat().forEach((part) => termChildren(part, out));
  else if (term.parts) term.parts.forEach((part) => termChildren(part, out));
  else if (term.body) term.body.forEach((lit) => literalTerms(lit, out));
  if (term.kind === 'ObjectCompr' || term.kind === 'ArrayCompr' || term.kind === 'SetCompr') {
    termChildren(term.term, out);
    termChildren(term.key, out);
    termChildren(term.value, out);
  }
}

function literalTerms(lit, out) {
  if (lit.term) termChildren(lit.term, out);
  if (lit.domain) termChildren(lit.domain, out);
  if (lit.key) termChildren(lit.key, out);
  if (lit.value) termChildren(lit.value, out);
  if (lit.body) lit.body.forEach((inner) => literalTerms(inner, out));
  if (lit.left) lit.left.forEach((inner) => literalTerms(inner, out));
  if (lit.right) lit.right.forEach((inner) => literalTerms(inner, out));
  for (const mod of lit.with ?? []) termChildren(mod.value, out);
}

function ruleTerms(rule) {
  const out = [];
  rule.ref.path.forEach((seg) => termChildren(seg, out));
  if (rule.key) termChildren(rule.key, out);
  if (rule.value) termChildren(rule.value, out);
  (rule.args ?? []).forEach((arg) => termChildren(arg, out));
  rule.body.forEach((lit) => literalTerms(lit, out));
  return out;
}

const compatible = (a, b) => a.kind !== 'Scalar' || b.kind !== 'Scalar'
  || writtenKey(a.value) === writtenKey(b.value);

function readsRule(readPath, info) {
  const n = Math.min(readPath.length, info.pattern.length);
  for (let i = 0; i < n; i += 1) if (!compatible(readPath[i], info.pattern[i])) return false;
  return true;
}

function edgesOf(info, infos) {
  const targets = new Set();
  for (const term of ruleTerms(info.rule)) {
    if (term.kind === 'Ref' && term.head.kind === 'Var' && term.head.name === 'data') {
      infos.forEach((other, i) => {
        if (other.kind !== 'function' && readsRule(term.path, other)) targets.add(i);
      });
    } else if (term.kind === 'Call' && term.target?.kind === 'function') {
      infos.forEach((other, i) => {
        if (other.kind === 'function' && other.pathKey === term.target.path.map(writtenKey).join('/')) {
          targets.add(i);
        }
      });
    }
  }
  return [...targets].sort((a, b) => a - b);
}

function cycleFrom(start, edges) {
  const path = [start];
  const onPath = new Set([start]);
  const frames = [{ node: start, next: 0 }];
  while (frames.length > 0) {
    const frame = frames[frames.length - 1];
    if (frame.next >= edges[frame.node].length) {
      frames.pop();
      path.pop();
      onPath.delete(frame.node);
      continue;
    }
    const to = edges[frame.node][frame.next];
    frame.next += 1;
    if (to === start) return [...path, start];
    if (onPath.has(to)) continue;
    path.push(to);
    onPath.add(to);
    frames.push({ node: to, next: 0 });
  }
  return null;
}

/**
 * The first recursion cycle of the program as OPA reports it, or null. With
 * `refOnly`, only a cycle through a ref head counts.
 */
export function recursionError(program, refOnly) {
  const infos = ruleInfos(program);
  const edges = infos.map((info) => edgesOf(info, infos));
  for (let start = 0; start < infos.length; start += 1) {
    const cycle = cycleFrom(start, edges);
    if (cycle === null) continue;
    if (refOnly && !cycle.some((i) => infos[i].rule.kind === 'ref')) continue;
    const labels = cycle.map((i) => infos[i].label).join(' -> ');
    return regoError(CODES.recursion, `rule ${infos[start].label} is recursive: ${labels}`);
  }
  return null;
}
