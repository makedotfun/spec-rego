# L082-cidr: CIDR builtins

`net.cidr_is_valid`, `net.cidr_contains` and `net.cidr_intersects`, as OPA v1.23.0's wrappers over Go's
`net.ParseCIDR` and `net.ParseIP`. Parsing is Go's exactly: dotted quads reject leading zeros and parts over
255; IPv6 groups are 1–4 hex digits with at most one `::`, an optional trailing dotted quad, and no zone. A
CIDR mask is a decimal length, 0–32 for an IPv4 or IPv4-mapped (`::ffff:a.b.c.d`) address — whose network is
the 4-byte one — and 0–128 otherwise. Host bits in the written address are masked off, so
`net.cidr_intersects("10.1.2.3/24", …)` sees `10.1.2.0/24`.

`net.cidr_contains(a, b)` requires `a` to be a CIDR; `b` is read as a CIDR first and, failing that, as a bare
IP address. A subnet is contained when both networks share a family, `a`'s prefix is no longer than `b`'s, and
`a` contains `b`'s network address; a bare address follows Go's `IPNet.Contains` (an IPv4-mapped address reads
as IPv4, so the families never contain each other). `net.cidr_intersects(a, b)` requires both operands to be
CIDRs — a bare address is an error — and different families never intersect. A malformed CIDR raises
`eval_builtin_error` with Go's message `invalid CIDR address: <text>` under the builtin's name (undefined in
non-strict evaluation, as builtin errors are). `net.cidr_is_valid` is `ParseCIDR` succeeding and never errors
on a string. The module also exports `parseIP` (`{bytes}` or null) and `parseCIDR` (`{ip, bits, total, host}`
or null) for the sibling CIDR leaves.
