// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name.
// OPA's type predicates (topdown/type.go) and type_name (topdown/type_name.go) accept any value
// and never error: each predicate returns true iff the value has that Rego type, and type_name
// returns ast.ValueName(v) (null, boolean, number, string, array, object or set).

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
