// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name. Its row is in
// DESIGN.md "Leaves".
//
// OPA's v1/topdown/type.go and v1/topdown/type_name.go: each `is_*` answers whether operand 1 is a value of that
// type and never fails; type_name answers OPA's type name of operand 1 (ast.ValueName). Open Policy Agent is
// copyright The OPA Authors, Apache License 2.0 (NOTICE.md).

import { defineBuiltin } from '../core/registry.js';
import { typeName } from '../core/value.js';

const IS = {
  is_array: 'array',
  is_boolean: 'boolean',
  is_null: 'null',
  is_number: 'number',
  is_object: 'object',
  is_set: 'set',
  is_string: 'string',
};

for (const [name, kind] of Object.entries(IS)) {
  defineBuiltin(name, { fn: ([value]) => typeName(value) === kind });
}

defineBuiltin('type_name', { fn: ([value]) => typeName(value) });
