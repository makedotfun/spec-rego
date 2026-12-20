// L019-virtual-docs: Virtual documents: a ref that stops above rules (a package as an
// object), variables in refs over the rule tree, dynamic dispatch. Its row is in
// DESIGN.md "Leaves".
//
// The extent of a rule-tree node is an object of every child's document: a complete,
// partial-set or partial-object rule set contributes its value, a function contributes
// nothing, and a node holding no rules contributes the extent of its own children.
// Undefined children are left out. The evaluation core's lookup already walks refs
// this way (eval/eval/rules.js extentOf, eval/eval/lookup.js); this leaf registers
// that extent as the `extent` hook the design names.

import { defineHook } from '../core/registry.js';
import { extentOf } from './eval/rules.js';

defineHook('extent', extentOf);
