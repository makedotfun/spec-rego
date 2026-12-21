# L082-cidr

Implemented `net.cidr_is_valid`, `net.cidr_contains` and `net.cidr_intersects` in `src/builtins/cidr.js`, with
`parseCIDR` / `parseIP` exported for the leaves below. Addresses are read the way Go's `net.ParseCIDR` /
`net.ParseIP` read them (netip rules, zones refused, leading zeros in a mask allowed, in an octet refused);
containment is Go's `(*net.IPNet).Contains` with OPA's prefix comparison for two plain IPv6 networks, so
IPv4-mapped forms behave as OPA's do. Operand type errors keep OPA's position 1 for either operand, and
`net.cidr_is_valid` answers false for a non-string.

- Public examples: L082 improved from 0/52 to **52/52 passed**; the whole examples suite went from 1594 to
  **1646 passed** (526 failed, all on unlanded leaves), with no other leaf's count changed.
- **1063 extra cases passed, 0 failed** against OPA v1.23.0 (`opa eval --strict-builtin-errors`): every pairing
  of 19 networks with 30 networks/addresses for contains, 19x19 intersects, validity and error cases for
  malformed texts (leading zeros, zones, bad masks, mapped forms), and wrong-type operands, comparing the
  value or the error code and whole message.
- Repository tests: 303/312 passed, the same 9 pre-existing failures as the stub tree; the 5 new
  `test/L082-cidr.js` tests pass.
- Hidden cases remain unverified. The main risk is a Go parsing corner the oracle sweep did not reach.
