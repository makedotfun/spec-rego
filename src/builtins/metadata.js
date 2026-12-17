// L096-metadata: rego.metadata.rule and rego.metadata.chain. Their row is in
// DESIGN.md "Leaves".
//
// OPA's v1/topdown/parse.go registers both as builtins that fail with "the <name>
// function must only be called within the scope of a rule": inside rules the compiler
// (L095-annotations) already replaced every call with the rule's metadata value. A call
// that reaches evaluation therefore comes from the query, which cannot define rules.

import { builtinError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

function outOfScope(name) {
  return () => {
    throw builtinError(name, `the ${name} function must only be called within the scope of a rule`);
  };
}

defineBuiltin('rego.metadata.rule', { fn: outOfScope('rego.metadata.rule') });
defineBuiltin('rego.metadata.chain', { fn: outOfScope('rego.metadata.chain') });
