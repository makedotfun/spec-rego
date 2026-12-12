# L027-set-compr

Set comprehensions `{t | body}`, in `src/lang/set-compr.js`: the `comprehension`/`set` syntax entry and the
`SetCompr` node evaluator.

The collections leaf reads the head term and the `|`; this leaf reads the body up to `}` (an empty body is a
parse error, and a comma where a body separator should be is left for collections to read as the union
operator). The body is evaluated under the environment around the comprehension, so outer bindings are captured;
variables declared in the body by `:=`, `some` or `some … in` are fresh locals that shadow outer bindings of the
same name (a `:=` right side still sees the outer bindings). The head term's value under each body binding is
collected with `setOf`, so equal values are one element. The result is yielded once, under the outer environment
unchanged: nothing bound inside leaks, and a body that never holds gives the empty set.
