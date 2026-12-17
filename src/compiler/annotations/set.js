// L095-annotations: the annotation set (OPA ast/annotations.go BuildAnnotationSet, Chain,
// getPrimaryRuleAnnotations) and attaching metadata values to rego.metadata.* calls.

import { CODES, compileErrors } from '../../core/errors.js';
import { arrayOf, objectOf } from '../../core/value.js';
import { packagePath, pathKey, rulePath } from './attach.js';
import { rewriteRuleMetadata } from './rewrite.js';
import { annotationTerm } from './values.js';

function locText(ann) {
  return `module-${ann.moduleIndex}.rego:${ann.row}`;
}

function redeclared(ann, existing) {
  return {
    code: CODES.type,
    message: `${ann.scope} annotation redeclared: ${locText(existing)}`,
  };
}

export function buildAnnotationSet(modules) {
  const order = modules
    .map((mod, idx) => ({ mod, idx, name: `module-${idx}.rego` }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const set = {
    modules,
    byRule: new Map(),
    byPackage: new Map(),
    byPath: new Map(),
    errors: [],
  };
  for (const { mod } of order) {
    for (const ann of mod.annotations ?? []) {
      if (ann.scope === 'rule' && ann.node === 'Rule') {
        if (!set.byRule.has(ann.targetNode)) set.byRule.set(ann.targetNode, []);
        set.byRule.get(ann.targetNode).push(ann);
      } else if (ann.scope === 'package' && ann.node === 'Package') {
        const key = pathKey(packagePath(mod));
        const existing = set.byPackage.get(key);
        if (existing !== undefined) set.errors.push(redeclared(ann, existing));
        else set.byPackage.set(key, ann);
      } else if (ann.scope === 'document' && ann.node === 'Rule') {
        const key = pathKey(ann.targetPath);
        const existing = set.byPath.get(key);
        if (existing !== undefined) set.errors.push(redeclared(ann, existing.ann));
        else set.byPath.set(key, { kind: 'document', ann });
      } else if (ann.scope === 'subpackages' && ann.node === 'Package') {
        const key = pathKey(packagePath(mod));
        const existing = set.byPath.get(key);
        if (existing !== undefined) set.errors.push(redeclared(ann, existing.ann));
        else set.byPath.set(key, { kind: 'subpackages', ann });
      }
    }
  }
  if (set.errors.length > 0) throw compileErrors(set.errors);
  return set;
}

function resultEntry(path, ann) {
  const body = path.slice(1);
  if (ann === undefined || ann === null) return objectOf([['path', arrayOf(body)]]);
  return objectOf([['path', arrayOf(body)], ['annotations', annotationTerm(ann)]]);
}

function ruleAnnotationsOf(set, rule) {
  return set.byRule.get(rule) ?? [];
}

function subpackageAncestors(set, pkgPath) {
  const out = [];
  for (let n = 1; n <= pkgPath.length; n += 1) {
    const entry = set.byPath.get(pathKey(pkgPath.slice(0, n)));
    if (entry !== undefined && entry.kind === 'subpackages') out.push(entry.ann);
  }
  return out;
}

export function metadataChain(set, module, rule) {
  const entries = [];
  const ruleAnnots = ruleAnnotationsOf(set, rule);
  if (ruleAnnots.length > 0) {
    const sorted = [...ruleAnnots].sort((a, b) => b.row - a.row);
    for (const ann of sorted) entries.push(resultEntry(rulePath(module, rule), ann));
  } else {
    entries.push(resultEntry(rulePath(module, rule), null));
  }
  const docEntry = set.byPath.get(pathKey(rulePath(module, rule)));
  if (docEntry !== undefined && docEntry.kind === 'document') {
    entries.push(resultEntry(rulePath(module, rule), docEntry.ann));
  }
  const pkg = packagePath(module);
  const pkgAnn = set.byPackage.get(pathKey(pkg));
  if (pkgAnn !== undefined) entries.push(resultEntry(pkg, pkgAnn));
  const ancestors = subpackageAncestors(set, pkg);
  for (let i = ancestors.length - 1; i >= 0; i -= 1) {
    const ann = ancestors[i];
    entries.push(resultEntry(ann.targetPath, ann));
  }
  return arrayOf(entries);
}

export function metadataRule(set, module, rule) {
  const annots = ruleAnnotationsOf(set, rule);
  if (annots.length === 0) return objectOf([]);
  let best = annots[0];
  for (const ann of annots) if (ann.row < best.row) best = ann;
  return annotationTerm(best);
}

/** rewriteMetadataCalls(set, modules): inline metadata values into each rule's calls. */
export function rewriteMetadataCalls(set, modules) {
  for (const mod of modules) {
    for (const rule of mod.rules ?? []) {
      const attach = (name) => (name === 'rego.metadata.rule'
        ? metadataRule(set, mod, rule)
        : metadataChain(set, mod, rule));
      rewriteRuleMetadata(rule, attach);
    }
  }
}
