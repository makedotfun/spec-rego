# L028-object-compr

Object comprehensions `{k: v | body}` and their key conflict.

The collections leaf reads the first key and value and hands over at the `|`; this
leaf reads the body that follows, literals up to the closing brace, and refuses an
empty body as OPA does.

Evaluation runs the body under the environment the term stands in: variables bound
around the comprehension are captured, and no binding made inside it leaks out, so
the term yields exactly one object under its own environment. Each answer of the
body contributes the entry its head key and value read as; an answer under which
either is undefined contributes none, and a body with no answer is the empty
object. Entries whose keys are equal by value must agree on the value, the first
key's spelling standing; a disagreement is `eval_conflict_error` with OPA's
message, `object keys must be unique`.
