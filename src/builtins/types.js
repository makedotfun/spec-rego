// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name. Its row is in
// DESIGN.md "Leaves".
//
// OPA's type builtins (topdown/builtins.go: builtinIsArray and its siblings, builtinTypeName) each read the
// value's type and answer a boolean, or the type's name. The catalogue declares every operand `any`: no
// operand type is refused and no call fails, so these never throw. core/value.js already names every type
// (typeName, OPA's ast.ValueName) and tests each one, so each builtin here is one reading of that table.
// A false answer is a defined false: an expression `is_array(x)` alone does not hold, while the output
// argument form `is_array(x, y)` binds y to false, as the evaluator's builtin-table path handles both.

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
