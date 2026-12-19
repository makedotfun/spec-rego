// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name. Its row is in
// DESIGN.md "Leaves".
//
// OPA's type builtins (topdown/builtins.go: builtinIsArray and its siblings, builtinTypeName) take any value and
// never fail: each is_* answers whether the value is of that one type, false for every other type, and type_name
// answers OPA's name of the value's type (ast.ValueName), which core/value.js's typeName() already is: "null",
// "boolean", "number", "string", "array", "object" or "set". A set is not an object and an object is not a set,
// though both are composite; a number is a number whatever its text (`1`, `1.0`, `1e3` alike). An undefined
// operand never reaches these functions: the call itself is undefined, as for every builtin. A false answer is a
// value like any other: bound through an output argument it stands, and as a bare expression it does not hold,
// which is the evaluator's business, not these functions'.

import { defineBuiltin } from '../core/registry.js';
import { isArray, isBoolean, isNumber, isObject, isSet, isString, typeName } from '../core/value.js';

defineBuiltin('is_array', { fn: ([value]) => isArray(value) });
defineBuiltin('is_boolean', { fn: ([value]) => isBoolean(value) });
defineBuiltin('is_null', { fn: ([value]) => value === null });
defineBuiltin('is_number', { fn: ([value]) => isNumber(value) });
defineBuiltin('is_object', { fn: ([value]) => isObject(value) });
defineBuiltin('is_set', { fn: ([value]) => isSet(value) });
defineBuiltin('is_string', { fn: ([value]) => isString(value) });
defineBuiltin('type_name', { fn: ([value]) => typeName(value) });
