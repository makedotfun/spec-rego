# L050-object-get-keys: `object.get`, `object.keys`

Implemented in `src/builtins/object-get-keys.js`, registered in the catalogue as
`object.get(object, any, any) => any` and `object.keys(object) => set[any]`. Both are values-only builtins
(`{fn}`); the first operand must be an object (`RegoObject`, any value as a key).

## `object.get(object, key, default)`

- If `key` is not an array, it is a single key of any type (string, number, boolean, null, object, set, ... —
  numbers by value, so `1`, `1.0` and `1e0` are the same key). The result is `object[key]` when present, otherwise
  `default`. A present `null` is a hit and is returned, not the default.
- If `key` is an array, it is a path, never a single key (so an array that is itself a key of the object cannot be
  addressed as a single key; it can still appear as an element of a path). The empty path `[]` returns the object
  itself. Otherwise each element is one lookup step, in path order:
  - into an object: the value at that key (any value, including arrays and objects as keys);
  - into an array: the element at that index, only when the step is an in-range integer index;
  - into a set: the step itself, when the set contains it;
  - into anything else (a scalar, or a mismatched step such as a string into an array): no value.
- Any miss — the key absent, or any path step missing, out of range or into a non-traversable value — returns
  `default`. `object.get` on a present lookup never returns undefined because of a miss; it is undefined only when
  one of its arguments is undefined, which the evaluator handles before the builtin runs.

## `object.keys(object)`

Returns the set of the object's keys (`RegoSet` via `setOf`), whatever their types, in OPA's value order when the
set is iterated or printed. `object.keys({})` is the empty set (`set()`).

## Errors

A non-object first operand is an `eval_type_error` thrown by the builtin (via `src/core/operands.js`
`operandOf`), in OPA's words:

- `object.get: operand 1 must be object but got <type>`
- `object.keys: operand 1 must be object but got <type>`

where `<type>` is `typeName` of the operand (`string`, `number`, `boolean`, `null`, `array` or `set`). As with
every builtin, the builtin always throws; the evaluator decides what the error does: with `strict: false` the
call is undefined (and a rule built on it undefined), with `strict: true` the first such error is the query's
answer. A wrong-typed `key`/`default` for `object.get` is not an error: `key` is `any` and `default` is `any`.

Examples: `test/builtins/object-get-keys.test.js`; the OPA cases in
`examples/L050-object-get-keys.json` (ex1–ex17 for `object.get`, ex18–ex24 for `object.keys`, including the
strict `eval_type_error` cases ex17 and ex24).
