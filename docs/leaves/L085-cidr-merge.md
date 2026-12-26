# L085-cidr-merge

Part of claim group G06-cidr-sets, with L084. Implements `net.cidr_merge` as OPA's `topdown/cidr.go` and
`internal/cidr/merge` (ported from Cilium, Apache-2.0) do.

- **Operand.** An array (in order) or a set (sorted). Anything else is `operand must be an array`.
- **Elements.** A non-string element is `element must be string`.
  - A bare IPv4 address is a network of the address itself with its class A/B/C mask, left unmasked, so
    `130.1.2.3` alone gives `130.1.2.3/16`.
  - A bare IPv6 address is `IPv6 invalid: needs prefix length`.
  - Anything else is parsed as a CIDR. A bad one is `invalid CIDR address: <text>`.
- **Merging.** Each network becomes a first..last range. The ranges are sorted by last address, then by first. Going
  from the end, a range whose start is at or before the address just past the previous range's end is merged into
  the previous range.
- **Result.** A range left unmerged keeps its network as given. A merged range becomes Cilium's `RangeToCIDRs`, the
  networks that cover it exactly. The result is the set of Go's `IPNet.String` texts.
- **Go's quirk.** Go's `big.Int.Bytes()` drops leading zero bytes, so a spanning IPv6 network can come out shorter
  than 16 bytes. Go then panics with an index out of range (for example on `["1:2::/32", "1:3::/32"]`). That case is
  reported here as `eval_internal_error` with Go's runtime message.
