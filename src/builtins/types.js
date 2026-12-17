// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string and type_name.
// Every one of these takes `any` in the catalogue, so no operand is ever refused: OPA's type builtins
// (topdown/builtins.go, builtinTypeName and the is_* family) answer for every value, a set included,
// which is not an object and not an array. core/value.js's typeName is OPA's ast.ValueName, the one
// spelling of a value's type in this program, so each predicate is that name compared with its own,
// and type_name returns the name itself.

import { defineBuiltin } from '../core/registry.js';
import { typeName } from '../core/value.js';

const isType = (name) => ({ fn: ([value]) => typeName(value) === name });

defineBuiltin('is_array', isType('array'));
defineBuiltin('is_boolean', isType('boolean'));
defineBuiltin('is_null', isType('null'));
defineBuiltin('is_number', isType('number'));
defineBuiltin('is_object', isType('object'));
defineBuiltin('is_set', isType('set'));
defineBuiltin('is_string', isType('string'));
defineBuiltin('type_name', { fn: ([value]) => typeName(value) });
