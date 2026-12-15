// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name. Its row is in
// DESIGN.md "Leaves".
//
// OPA v1.23.0's type builtins (topdown/builtins.go: builtinIsArray and its siblings, builtinTypeName) each read
// the one argument's type and answer about it: an is_* builtin is true exactly when the value is of that type, and
// type_name is the type's name, one of "null", "boolean", "number", "string", "array", "object" and "set"
// (ast.ValueName). The catalogue declares every one of them `(any) => …`, so no argument type is refused and none
// of them ever throws: a value of the wrong type is simply false (or its own name), never a builtin error, strict
// or not. An undefined argument never reaches here; the evaluator leaves the call undefined, as OPA does.
//
// core/value.js already spells the seven types exactly as OPA does — null, the two booleans, RegoNumber, strings,
// arrays, RegoObject and RegoSet, so an empty set (`set()`) and an empty object (`{}`) stay apart — and its
// predicates and typeName() are those readings, so each builtin below is one of them applied to the argument.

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
