# L028-object-compr

Object comprehensions `{k: v | body}`, in `src/lang/object-compr.js`: the `comprehension`/`object` syntax
entry and the `ObjectCompr` node evaluator.

The collections leaf reads the first key, the `:`, the value and the `|`, handing the key/value pair over; this
leaf reads the body up to `}` (an empty body is a parse error, and a comma where a body separator should be is
left for collections to read as the union operator). The body is evaluated under the environment around the
comprehension, so outer bindings are captured; variables declared in the body by `:=`, `some` or `some … in`
are fresh locals that shadow outer bindings of the same name (a `:=` right side still sees the outer
bindings). Each body binding contributes its key/value pair. The same key with the same value stands; the same
key with a different value throws `eval_conflict_error`, `object keys must be unique`, as soon as it is found.
The result is yielded once, under the outer environment unchanged: nothing bound inside leaks, and a body that
never holds gives the empty object.
