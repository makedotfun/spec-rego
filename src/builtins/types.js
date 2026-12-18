// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name.
// Its row is in DESIGN.md "Leaves".
//
// OPA's type builtins (topdown/builtins.go: builtinIsArray and its kin, builtinTypeName) answer
// for every value: the catalogue declares each operand `any`, so no operand type is refused and
// none of these throws on a Rego value. A predicate is a plain boolean: false is a defined
// answer, so `is_number("x", y)` binds y to false rather than leaving the expression undefined,
// while `is_number("x")` as a whole expression does not hold, as any false value does not.
// type_name is OPA's ast.ValueName of the value: one of "null", "boolean", "number", "string",
// "array", "object" and "set" -- a set is never an object and an object is never a set, and a
// number keeps that name whatever its spelling (1, 1.0 and 1e2 alike).
//
// core/value.js already carries exactly these readings of a value (its is* predicates and
// typeName, the same names DESIGN.md "Values" gives), so each builtin here is one of them
// registered under its catalogue name.

import { defineBuiltin } from '../core/registry.js';
import {
  isArray,
  isBoolean,
  isNumber,
  isObject,
  isSet,
  isString,
  typeName,
} from '../core/value.js';

defineBuiltin('is_array', { fn: ([v]) => isArray(v) });
defineBuiltin('is_boolean', { fn: ([v]) => isBoolean(v) });
defineBuiltin('is_null', { fn: ([v]) => v === null });
defineBuiltin('is_number', { fn: ([v]) => isNumber(v) });
defineBuiltin('is_object', { fn: ([v]) => isObject(v) });
defineBuiltin('is_set', { fn: ([v]) => isSet(v) });
defineBuiltin('is_string', { fn: ([v]) => isString(v) });
defineBuiltin('type_name', { fn: ([v]) => typeName(v) });
