// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name. Its row is in
// DESIGN.md "Leaves".
//
// OPA's type builtins (topdown/builtins.go: builtinIsArray and kin, builtinTypeName) read the type of their one
// operand and nothing else: each is_* answers whether the operand is of that type, and type_name answers OPA's
// name of the type (ast.ValueName: null, boolean, number, string, array, object or set). The catalogue declares
// every operand `any`: no operand type is refused and none of these fails, so they never throw — a mismatched
// is_* is simply false, under strict builtin errors too. core/value.js's typeName() is that naming, so each
// builtin here is one reading of it.

import { defineBuiltin } from '../core/registry.js';
import { typeName } from '../core/value.js';

const isType = (name) => ([value]) => typeName(value) === name;

defineBuiltin('is_array', { fn: isType('array') });
defineBuiltin('is_boolean', { fn: isType('boolean') });
defineBuiltin('is_null', { fn: isType('null') });
defineBuiltin('is_number', { fn: isType('number') });
defineBuiltin('is_object', { fn: isType('object') });
defineBuiltin('is_set', { fn: isType('set') });
defineBuiltin('is_string', { fn: isType('string') });
defineBuiltin('type_name', { fn: ([value]) => typeName(value) });
