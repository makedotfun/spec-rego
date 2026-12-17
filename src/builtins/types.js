// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name. Its row is in
// DESIGN.md "Leaves".
//
// The predicates answer for a value of every type, never an error: each is whether the value's type (OPA's
// ast.ValueName, src/core/value.js typeName) is the named one, and type_name answers that name itself.

import { defineBuiltin } from '../core/registry.js';
import { typeName } from '../core/value.js';

for (const name of ['array', 'boolean', 'null', 'number', 'object', 'set', 'string']) {
  defineBuiltin(`is_${name}`, { fn: ([value]) => typeName(value) === name });
}
defineBuiltin('type_name', { fn: ([value]) => typeName(value) });
