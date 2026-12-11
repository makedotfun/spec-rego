# L017-else

`else` chains on complete rules and functions (DESIGN.md "Rules and documents").

`src/lang/else.js` registers the `else` rule entry. A definition whose body gives it no value — the body
never holds, its head value is undefined, or (a function's output argument) the value is one the call
cannot take — falls to its `else` branch, and a branch that gives no value falls to the next, so the first
branch that answers stands. Each branch's body runs under the env the definition started from (a function's
arguments already matched there), and a branch with no value written answers `true`. The `values` entry
serves the evaluation core's definition walk for functions; `entries` answers the same walk with the
branch that gave each value, so a conflict error names the branch's own line. A function call carrying an
output argument is answered here when its rule set has a chain: the output refuses the values it cannot
take, and a refused value is no value at all — no conflict, and the chain falls through to the branch whose
value the output takes.

A complete rule set with a chain is computed through the chain by this leaf's `complete` entry (reached
from the rule cache in `src/core/env.js`): the one value its definitions give with their chains included,
OPA's early exit when every definition and branch agrees on one ground value, the conflict error naming
each value's branch, and the default when no definition gives any. A builtin error inside a branch is set
aside as undefined (strict: it stops the query), as in any rule body.
