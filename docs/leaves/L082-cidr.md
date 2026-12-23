# L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects

The three builtins are OPA v1.23.0's (`v1/topdown/cidr.go`) over Go's `net.ParseCIDR` and
`net.ParseIP`, which read an address as `netip.ParseAddr` does and refuse a zone. An IPv4 address
is four decimal fields with no leading zero, each at most 255. An IPv6 address is hex groups of
at most four digits, one `::` standing for at least one group of zeros, and an embedded IPv4
address only in place of the final two groups. A CIDR adds `/` and a decimal prefix length
(leading zeros allowed) no greater than 32 for IPv4 or 128 for IPv6, an IPv4-mapped IPv6 address
counting as IPv6; its network is the address masked to that length.

`net.cidr_is_valid(s)` answers whether `s` is such a CIDR, and `false` for a non-string too. The
other two check their operands as strings in OPA's order — the first parsed before the second is
checked, a type error naming operand 1 for either — and a bad CIDR is `eval_builtin_error` with
Go's message, `invalid CIDR address: <text>`.

`net.cidr_contains(a, b)` needs `a` to be a CIDR; `b` is read as an IP address first and as a
CIDR only when it is not one, and neither is
`not a valid textual representation of an IP address or CIDR: <text>`. Containment is Go's
`(*net.IPNet).Contains`, IPv4-mapped addresses included: a mapped address or network is read
through its last four bytes, so `::/0` contains no IPv4 network and `0.0.0.0/0` no IPv6 one, while
`::ffff:1.2.3.0/120` contains `1.2.3.9`. When both networks are plain IPv6, OPA compares prefixes
instead, so `::/80` contains itself although its last address is IPv4-mapped; otherwise a network
contains a CIDR when it contains both its first and its last address. `net.cidr_intersects(a, b)`
is either network containing the other's network address, host bits masked away first, so
`10.1.2.3/24` intersects `10.1.0.0/16` but does not contain it.

Exports for the leaves below: `parseCIDR(text)` is `{ip, bits}`, `ip` the masked network address
as an array of bytes (four for IPv4, sixteen for IPv6) and `bits` the prefix length, or `null`;
`parseIP(text)` is `{bytes}`, the address's sixteen bytes with an IPv4 address in IPv4-mapped
form as Go answers, or `null`.

Tests: `test/L082-cidr.js` (expected outcomes are OPA v1.23.0's).
