// L054 w2: is_array, is_boolean, is_null, is_number, is_object,
// is_set, is_string, type_name.
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, isSet } from '../core/value.js';

// Every Rego value has exactly one of the seven OPA type names.
// Null, booleans and strings are plain JavaScript values; arrays,
// objects and sets are recognised by the core predicates; anything
// left over is a number (a RegoNumber), the only remaining type.
function typeNameOf(value) {
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'boolean') {
    return 'boolean';
  }
  if (typeof value === 'string') {
    return 'string';
  }
  if (isArray(value)) {
    return 'array';
  }
  if (isObject(value)) {
    return 'object';
  }
  if (isSet(value)) {
    return 'set';
  }
  return 'number';
}

function isType(name) {
  return ([value]) => typeNameOf(value) === name;
}

defineBuiltin('is_array', { fn: isType('array') });

defineBuiltin('is_boolean', { fn: isType('boolean') });

defineBuiltin('is_null', { fn: isType('null') });

defineBuiltin('is_number', { fn: isType('number') });

defineBuiltin('is_object', { fn: isType('object') });

defineBuiltin('is_set', { fn: isType('set') });

defineBuiltin('is_string', { fn: isType('string') });

defineBuiltin('type_name', {
  fn: ([value]) => typeNameOf(value),
});
