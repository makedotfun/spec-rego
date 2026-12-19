// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name. Its row is in
// DESIGN.md "Leaves".
//
// Each is_* builtin (topdown/builtins.go) answers whether its operand is of that type and never throws: the
// catalogue declares every operand `any`. type_name answers OPA's name of the operand's type (ast.ValueName),
// which is core/value.js's typeName.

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
