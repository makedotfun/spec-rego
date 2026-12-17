// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name. Its row is in
// DESIGN.md "Leaves".
//
// OPA's type builtins (topdown/builtins.go: builtinIsArray and its siblings, builtinTypeName) take any value
// (the catalogue declares the operand `any`) and never fail on one: each is_* answers whether the value is of
// that one type, and type_name answers OPA's name of the value's type (ast.ValueName). core/value.js already
// carries both readings of a value -- the is* predicates and typeName() -- so each builtin here is one of them
// applied to the single argument. The seven types are disjoint, so exactly one is_* holds of any value, and
// type_name names that same type: "null", "boolean", "number", "string", "array", "object" or "set" (a set is
// "set", never "object", and an empty array, object or set is still of its type). An undefined operand never
// reaches here: the evaluation core leaves the call undefined, as it does for every builtin.

import { defineBuiltin } from '../core/registry.js';
import { isArray, isBoolean, isNumber, isObject, isSet, isString, typeName } from '../core/value.js';

defineBuiltin('is_array', { fn: ([v]) => isArray(v) });
defineBuiltin('is_boolean', { fn: ([v]) => isBoolean(v) });
defineBuiltin('is_null', { fn: ([v]) => v === null });
defineBuiltin('is_number', { fn: ([v]) => isNumber(v) });
defineBuiltin('is_object', { fn: ([v]) => isObject(v) });
defineBuiltin('is_set', { fn: ([v]) => isSet(v) });
defineBuiltin('is_string', { fn: ([v]) => isString(v) });
defineBuiltin('type_name', { fn: ([v]) => typeName(v) });
