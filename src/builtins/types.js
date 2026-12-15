// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name. Its row is in
// DESIGN.md "Leaves".
//
// OPA's type builtins (topdown/builtins.go: builtinIsArray and friends, builtinTypeName) answer by the value's
// type alone: the is_* family is true exactly for its own type and false for every other value, and type_name
// is ast.ValueName. The catalogue declares every operand `any`, so no operand is refused and none of these
// throws. core/value.js's typeName() is that same naming, so each builtin here is one reading of it.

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
