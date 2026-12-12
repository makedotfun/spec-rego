# L050-object-get-keys

`object.get(obj, keyOrPath, default)` and `object.keys(obj)`, as OPA v1.23.0's
`builtinObjectGet` and `builtinObjectKeys` (topdown/builtins.go) define them.

Both refuse a non-object first operand with an `eval_type_error` in OPA's words:
`object.get: operand 1 must be object but got <type>` and
`object.keys: operand 1 must be object but got <type>`. Whether that error stops
the query or only leaves the call undefined is the evaluator's strictness
business; the builtins always throw it.

`object.get` reads one value out of an object, or the default when there is nothing to read:

- A non-array second operand is a single key, looked up by value; a key may be
  any value (a number, an object, a set), and `1` and `1.0` are one key.
- An array second operand is always a path, never a single array key. The empty
  path gives the object itself. Each step walks one level: into an object it
  looks the step up as a key by value; into an array the step must be an integer
  number index in range; into anything else it reads nothing.
- A missing key, a step that is no array index, an index out of range, or a
  step into a scalar or a set gives the default, never an error. The default is
  returned as it stands, whatever its type.

`object.keys` gives the set of the object's keys, each key as it stands; the
empty object gives the empty set. In result JSON the set prints as its elements
in compare() order, so `{1: "n", "a": "s", true: "b"}` has keys
`[true, 1, "a"]`.

Files: `src/builtins/object-get-keys.js` (replaces the stub whole),
`test/L050-object-get-keys.js`, and this page.
