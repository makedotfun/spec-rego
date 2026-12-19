// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name.
//
// OPA's type builtins (topdown/builtins.go: builtinIsArray and friends, builtinTypeName) never fail on a
// value: each predicate answers whether the operand is of its type, and type_name answers ast.ValueName,
// which core/value.js's typeName() already is. The catalogue declares every operand `any`, so no operand
// type is refused and none of these throws.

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
