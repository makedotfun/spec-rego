// L095-annotations: attach each annotation to the statement below it, default and check
// its scope and entrypoint, and find rule target paths (OPA ast/annotations.go
// attachAnnotationsNodes, checkAnnotationScopes, statementBelow).

import { CODES, compileErrors } from '../../core/errors.js';
import { keyOf } from '../../core/value.js';

function countNewlines(text) {
  let n = 0;
  for (let i = 0; i < text.length; i += 1) if (text[i] === '\n') n += 1;
  return n;
}

function baseLineOf(module) {
  const text = module.text ?? '';
  const rules = module.rules ?? [];
  if (rules.length > 0) {
    const idx = text.indexOf(rules[0].text ?? '');
    if (idx >= 0) return rules[0].line - countNewlines(text.slice(0, idx));
  }
  const lines = text.split('\n');
  for (const c of module.comments ?? []) {
    const idx = lines.indexOf(c.text);
    if (idx >= 0) return c.line - idx;
  }
  const comments = module.comments ?? [];
  if (comments.length === 0) return 1;
  if (comments[0].line === 1) {
    const lineSet = new Set(comments.map((c) => c.line));
    let k = 1;
    while (lineSet.has(k + 1)) k += 1;
    return k + 1;
  }
  return 1;
}

export function statementRows(module) {
  const text = module.text ?? '';
  const base = baseLineOf(module);
  const rows = [{ kind: 'Package', row: base, node: module.package }];
  let cursor = 0;
  for (const imp of module.imports ?? []) {
    const idx = text.indexOf(imp.text ?? '', cursor);
    const rel = idx >= 0 ? countNewlines(text.slice(0, idx)) : 0;
    if (idx >= 0) cursor = idx + (imp.text ?? '').length;
    rows.push({ kind: 'Import', row: base + rel, node: imp });
  }
  for (const rule of module.rules ?? []) rows.push({ kind: 'Rule', row: rule.line, node: rule });
  return rows;
}

function statementBelow(rows, row) {
  let best = null;
  for (const stmt of rows) {
    if (stmt.row <= row) continue;
    if (best === null || stmt.row < best.row) best = stmt;
  }
  return best;
}

export function packagePath(module) {
  return ['data', ...module.package.path.map((seg) => seg.value)];
}

export function rulePath(module, rule) {
  const path = [...packagePath(module), rule.ref.head.name];
  for (const seg of rule.ref.path) {
    if (seg.kind !== 'Scalar') break;
    path.push(seg.value);
  }
  return path;
}

export function pathKey(path) {
  return path.map((v) => String(keyOf(v))).join('\u0000');
}

function typeName(kind) {
  if (kind === 'Package') return 'package';
  if (kind === 'Import') return 'import';
  if (kind === 'Rule') return 'rule';
  return null;
}

function parseError(message) {
  return { code: CODES.parse, message };
}

function validateScope(ann, stmt) {
  const kind = stmt === null ? null : stmt.kind;
  if (ann.scope === '') {
    if (kind === 'Rule') ann.scope = ann.entrypoint ? 'document' : 'rule';
    else if (kind === 'Package') ann.scope = 'package';
    else if (kind === 'Import') ann.scope = 'import';
  }
  if (ann.scope === 'rule' || ann.scope === 'document') {
    if (kind !== 'Rule') {
      const have = typeName(kind);
      return parseError(`annotation scope '${ann.scope}' must be applied to rule${have ? ` (have ${have})` : ''}`);
    }
  } else if (ann.scope === 'package' || ann.scope === 'subpackages') {
    if (kind !== 'Package') {
      const have = typeName(kind);
      return parseError(`annotation scope '${ann.scope}' must be applied to package${have ? ` (have ${have})` : ''}`);
    }
  } else {
    return parseError(`invalid annotation scope '${ann.scope}'. Use one of 'rule', 'document', 'package', or 'subpackages'`);
  }
  if (ann.entrypoint && ann.scope !== 'document' && ann.scope !== 'package') {
    return parseError(`annotation entrypoint applied to non-document or package scope '${ann.scope}'`);
  }
  return null;
}

/** attachAnnotations(module): set node/target/scope on module.annotations; throws parse errors. */
export function attachAnnotations(module) {
  const rows = statementRows(module);
  const errors = [];
  for (const ann of module.annotations ?? []) {
    const stmt = statementBelow(rows, ann.row);
    ann.node = stmt === null ? null : stmt.kind;
    ann.targetNode = stmt === null ? null : stmt.node;
    if (stmt === null) ann.targetPath = null;
    else if (stmt.kind === 'Rule') ann.targetPath = rulePath(module, stmt.node);
    else if (stmt.kind === 'Package') ann.targetPath = packagePath(module);
    else ann.targetPath = null;
    const err = validateScope(ann, stmt);
    if (err !== null) errors.push(err);
  }
  if (errors.length > 0) throw compileErrors(errors);
  return module.annotations ?? [];
}

/** attachRuleAnnotations(module): copy document-scope annotations and claim rule-scope ones. */
export function attachRuleAnnotations(module) {
  const annotations = module.annotations ?? [];
  if (annotations.length === 0) return;
  const rules = module.rules ?? [];
  const groups = new Map();
  annotations.forEach((a, index) => {
    if (a.scope !== 'document' && a.scope !== 'rule') return;
    if (a.targetPath === null) return;
    const k = pathKey(a.targetPath);
    if (!groups.has(k)) groups.set(k, { doc: [], rule: [] });
    const g = groups.get(k);
    if (a.scope === 'document') g.doc.push(index);
    else if (a.node === 'Rule') g.rule.push({ index, at: a.row });
  });
  for (const g of groups.values()) {
    g.rule.sort((x, y) => x.at - y.at);
    g.next = 0;
    g.pending = [];
  }
  const sortedRules = [...rules].sort((a, b) => a.line - b.line);
  for (const rule of sortedRules) {
    const k = pathKey(rulePath(module, rule));
    const g = groups.get(k);
    if (g === undefined) continue;
    while (g.next < g.rule.length && g.rule[g.next].at <= rule.line) {
      g.pending.push(g.rule[g.next].index);
      g.pending.sort((a, b) => a - b);
      g.next += 1;
    }
    const indices = [...g.doc, ...g.pending].sort((a, b) => a - b);
    rule.annotations = indices.map((i) => annotations[i]);
    if (g.pending.length > 0) g.pending.pop();
  }
  module.annotationGroups = groups;
}
