// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name. Its row is in
// DESIGN.md "Leaves".
//
// OPA's type builtins (topdown/builtins.go: builtinIsArray and its siblings, builtinTypeName) answer for every
// value: the catalogue declares the operand `any`, so no operand type is refused and none of these throws. The
// value model already names a value's type exactly as OPA does (core/value.js typeName: null, boolean, number,
// string, array, object, set), so each predicate is one reading of that name and type_name returns it.

import { defineBuiltin } from '../core/registry.js';
import { typeName } from '../core/value.js';

const is = (name) => ([value]) => typeName(value) === name;

defineBuiltin('is_array', { fn: is('array') });
defineBuiltin('is_boolean', { fn: is('boolean') });
defineBuiltin('is_null', { fn: is('null') });
defineBuiltin('is_number', { fn: is('number') });
defineBuiltin('is_object', { fn: is('object') });
defineBuiltin('is_set', { fn: is('set') });
defineBuiltin('is_string', { fn: is('string') });
defineBuiltin('type_name', { fn: ([value]) => typeName(value) });
