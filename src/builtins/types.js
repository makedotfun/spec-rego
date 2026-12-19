// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name. Its row is in
// DESIGN.md "Leaves".
//
// OPA's type builtins (topdown/builtins.go: builtinIsArray and friends, builtinTypeName) answer for every
// defined value and never refuse one: is_<type>(x) is whether x's type is that type, and type_name(x) is the
// type's name in OPA's words (ast.ValueName): null, boolean, number, string, array, object or set. A set is
// not an array and an object is not a set, however alike they print. An undefined argument makes the call
// undefined and never reaches the builtin, as with every builtin.

import { defineBuiltin } from '../core/registry.js';
import { typeName } from '../core/value.js';

const is = (name) => ({ fn: ([value]) => typeName(value) === name });

defineBuiltin('is_array', is('array'));
defineBuiltin('is_boolean', is('boolean'));
defineBuiltin('is_null', is('null'));
defineBuiltin('is_number', is('number'));
defineBuiltin('is_object', is('object'));
defineBuiltin('is_set', is('set'));
defineBuiltin('is_string', is('string'));
defineBuiltin('type_name', { fn: ([value]) => typeName(value) });
