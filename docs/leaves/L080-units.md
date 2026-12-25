# L080-units: units.parse, units.parse_bytes

`units.parse` keeps the case of the unit's first letter (`m` is milli, `M` mega) and writes at most ten decimals.
`units.parse_bytes` ignores case, computes at 64 bits as Go's big.Float does, and drops the fraction.

Tests: `node --test test/L080-units.js`. Their expected outcomes were taken from OPA v1.23.0.

## Notice: Open Policy Agent

The behaviour and the messages follow OPA v1.23.0 (Copyright The OPA Authors, Apache License, Version 2.0, whose text is in
NOTICE.md).
