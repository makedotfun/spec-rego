// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name.
import { defineBuiltin } from '../core/registry.js';
import { typeName } from '../core/value.js';

for (const t of ['array', 'boolean', 'null', 'number', 'object', 'set', 'string']) {
  defineBuiltin(`is_${t}`, { fn: ([v]) => typeName(v) === t });
}
defineBuiltin('type_name', { fn: ([v]) => typeName(v) });
