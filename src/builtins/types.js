// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name. Its row is in
// DESIGN.md "Leaves".
//
// OPA's type builtins (topdown/builtins.go: builtinIsArray and its siblings, builtinTypeName) answer for every
// value: an is_* builtin is whether the operand's type is the named one, false rather than undefined or an error
// for any other type, and type_name is the type's name. The catalogue declares every operand `any`, so no operand
// is refused. core/value.js's typeName() is that name (ast.ValueName), so each builtin here is one reading of it.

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
