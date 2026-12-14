# L017-else

`else` chains on complete rules and functions.

A definition answers with the first branch of its chain that gives a value:
the head itself, or an `else` branch when every branch before it gave
nothing — whether because its body never held, or because its head term was
undefined under every environment its body gave (`p := input.x if { true }
else := 1` is `1` with no input). A branch giving `false`, `0`, `null` or
`""` has answered, and the chain stops there. A `default` stands behind the
whole chain: it answers only when every branch of every definition is
undefined. `else` on a partial set or object rule, on a rule with no body,
or on a `default` rule is a parse error, as the parser already reads it.

For a function call, a value the caller refuses counts as not given. That is
what a bound output argument does: `f(x) := 1 if { x == 1 } else := 2` makes
`data.test.f(1, 2)` true, answered by the `else` branch, while
`data.test.f(1) = 2` is undefined. The same refusal lets a later definition,
or the function's default, answer a bound output the head cannot take, and
no conflict is raised over values the output refuses. An output pattern
(`data.test.f(9, [3, y])`) accepts the values it can match.

Definitions and branches that disagree on an accepted value are OPA's
`eval_conflict_error`, listing the first value found and then each
definition's first differing value, at most ten with an ellipsis for more,
each named by the line of the branch that gave it. When every definition
and branch gives the same plain constant, the first answer found settles
the rule and the rest is not evaluated, as OPA's early exit does.

The leaf registers the `else` rule entry (`values` and `entries`) for the
core's chain reader, answers complete rule sets with chains through a
wrapped context cache, and answers calls of functions with chains itself,
since the output argument's refusal has to reach into the chain. Branch
lines, which the parser does not record, are placed from the module text
after the compile stages.
