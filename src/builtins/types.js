// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name. Its row is in
// DESIGN.md "Leaves".
//
// OPA's type builtins (topdown/builtins.go: builtinIsArray and its siblings, builtinTypeName) answer for every
// value: the catalogue declares the operand `any`, so none of them refuses an operand or throws. Each is_
// builtin is true exactly when the value is of its type and false otherwise -- false is a defined result, so
// `is_number(x, y)` binds y to false and a bare `is_number(x)` simply does not hold when x is not a number.
// type_name is OPA's name of the value's type (ast.ValueName), which core/value.js's typeName already gives:
// null, boolean, number, string, array, object or set. The is_ predicates are core/value.js's own, so a set
// is never an object and an array is never either, whatever JavaScript's typeof would say.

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
