// L020-base-virtual: Virtual over base documents: base data and rules under one path, merged (DESIGN.md "Rules and
// documents").
//
// A ref into `data` goes down the tree of rules and the base document together. Where it ends above every rule its
// value is both, merged at every depth. Where a variable stands for the next key, it ranges over the base document's
// keys first and then over those only the rules have, and each key leads on into both. From the first rule on, and
// from the first key no rule lies under, the ref is the evaluation core's, asked for with the keys found so far.
//
// The rules may not define what the data already holds: base-virtual/conflicts.js checks that before a query runs.

import { beforeEvaluation } from '../core/env.js';
import { intercept } from '../core/eval.js';
import { defineHook } from '../core/registry.js';
import { checkDataConflicts } from './base-virtual/conflicts.js';
import { mergedWith } from './base-virtual/documents.js';
import { evalDataRef } from './base-virtual/refs.js';

defineHook('merge', mergedWith);
intercept('node', 'Ref', evalDataRef);
beforeEvaluation(checkDataConflicts);
