// L095-annotations: the `annotations` stage: each METADATA block is read, parsed as YAML,
// attached to its package, import or rule, checked for scope and entrypoint placement, and
// collected into the annotation set. The stage also attaches metadata values to
// rego.metadata.rule/chain calls inside rules, as OPA parses annotations with
// ProcessAnnotation and rewrites those calls before evaluation.

import { defineStage } from '../core/registry.js';
import { attachAnnotations, attachRuleAnnotations } from './annotations/attach.js';
import { moduleAnnotations } from './annotations/blocks.js';
import { buildAnnotationSet, rewriteMetadataCalls } from './annotations/set.js';

/** parseAnnotations(program): the `annotations` stage over the parsed modules. */
export function parseAnnotations(program) {
  const modules = program.modules ?? [];
  for (let i = 0; i < modules.length; i += 1) {
    const mod = modules[i];
    mod.annotations = moduleAnnotations(mod, i);
    attachAnnotations(mod);
    attachRuleAnnotations(mod);
  }
  const set = buildAnnotationSet(modules);
  rewriteMetadataCalls(set, modules);
  for (const mod of modules) {
    for (const ann of mod.annotations ?? []) delete ann.targetNode;
  }
}

defineStage('annotations', parseAnnotations);
