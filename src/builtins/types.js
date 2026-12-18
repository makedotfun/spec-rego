// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name.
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
