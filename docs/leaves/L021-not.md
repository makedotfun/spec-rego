# L021-not

Negation: `not expr` holds exactly when the inner expression yields no env
(undefined or false under every binding it can make), and binds nothing.
Errors from the inner expression propagate, as in OPA v1.23.0.
