# G01 pipeline

`rego()` parses modules and queries, compiles the rule tree, reads JSON without rounding numbers, evaluates lazy environments and returns canonical result text. It captures each expression in a private environment binding and exposes only query variable names. A single non-iterating expression captures false; conjunctions and iterated references filter false.

The lexer retains token offsets, line/column positions, newline flags and comments. The parser produces module/rule, expression, reference, call and collection ASTs. Rule trees use filename ordering and number keys as written. Calls resolve through the catalogue or function rule tree; unresolved calls raise InternalError pending L035.

Evaluation registers only Scalar, Var, Ref, Call, Expr and Var matching. Builtin errors are collected; strict mode raises the first after evaluation. Other leaf implementations and registrations are untouched. Empty package documents work before virtual document hooks land.

`resultSet` sorts rows and object keys by code point and writes exact RegoNumber text. `jsonOf` serializes sets in value order and converts non-string object keys to JSON text.

Run leaf tests with `node --test test/L00X-*.js`; run individual test counts with `node --test --test-isolation=none` on each unit file. L005 uses an isolated registry fixture, so keep it separate from API tests when disabling isolation. `node test/L001-api-oracle.js` runs the case runner and compares every case with the pinned OPA through `opaRecordText`.

No network, dependencies or I/O are used by production code.

## Decisions

- Unresolved calls throw `InternalError('unresolved call target')`; the
  type-check leaf owns OPA's undefined-function error.
- Seed extent/merge hooks are registered stubs. Empty packages and
  base-only documents bypass those hooks. Documents containing rules still
  reach the owning rule/document stub.
- The parser builds syntax nodes for collections, comprehensions,
  membership, declarations, negation and logic while their evaluators remain
  stubs. It registers no entries owned by those leaves.
- Input cannot express sets in JSON; set lookup and serialization are
  covered with internal value fixtures.
- The environment provides Node 24.22.1. `node --test test/` fails directory
  resolution here; use `node --test test/*.js`.
- Oracle probes established that base array indices accept numeric `1.0`
  and strings `"1.0"` and `"1."`; input arrays reject string indices. All
  three discovered mismatches were fixed and retained as regression cases.
- No open question currently blocks G01. Later-leaf evaluation remains
  intentionally unavailable.
