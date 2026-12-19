// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string and type_name. Its row
// is in DESIGN.md "Leaves".
//
// OPA's type builtins (topdown/builtins.go: builtinIsArray and its kin, builtinTypeName) answer for every
// value: each is_* is whether the value is of that type, and type_name is the type's name. The catalogue
// declares every operand `any`, so none of them refuses an operand and none of them throws.

import { defineBuiltin } from '../core/registry.js';
import {
  isArray, isBoolean, isNumber, isObject, isSet, isString, typeName,
} from '../core/value.js';

defineBuiltin('is_array', { fn: ([value]) => isArray(value) });
defineBuiltin('is_boolean', { fn: ([value]) => isBoolean(value) });
defineBuiltin('is_null', { fn: ([value]) => value === null });
defineBuiltin('is_number', { fn: ([value]) => isNumber(value) });
defineBuiltin('is_object', { fn: ([value]) => isObject(value) });
defineBuiltin('is_set', { fn: ([value]) => isSet(value) });
defineBuiltin('is_string', { fn: ([value]) => isString(value) });
defineBuiltin('type_name', { fn: ([value]) => typeName(value) });
