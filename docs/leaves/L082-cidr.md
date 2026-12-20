# L082-cidr

`net.cidr_is_valid`, `net.cidr_contains`, `net.cidr_intersects`; exports `parseCIDR(text)` and `parseIP(text)`
for the cidr-matches, cidr-expand and cidr-merge leaves.

The address grammar is Go's `net.ParseIP` / `net.ParseCIDR`. IPv4 is four decimal octets 0-255 with no leading
zero on a multi-digit octet and no short form. IPv6 is eight 1-4 digit hex groups, `::` at most once standing
for one or more zero groups, an embedded IPv4 address only as the last 32 bits, and no zone. A CIDR adds one
`/` and a decimal prefix length (no leading zero, sign or space), at most 32 for IPv4 and 128 for IPv6; a bare
address is not a CIDR.

Families never mix: `::/0` contains no IPv4 address and `0.0.0.0/0` contains no IPv6 one. Host bits may be set
on either side and are masked off before comparing. `cidr_contains` takes a CIDR and then a CIDR or a bare
address; `cidr_intersects` takes two CIDRs and answers whether they share an address. A malformed operand is
`eval_builtin_error` in Go's words (`invalid CIDR address: <text>`, or `invalid IP address: <text>` for the
bare second operand of `cidr_contains`), undefined without strict builtin errors; `cidr_is_valid` answers
false instead of erroring. A non-string operand is the catalogue's type error.

`parseIP` returns `{bytes}` (4 or 16 bytes) or null; `parseCIDR` returns `{ip, bits}` with `ip` the address
bytes as written and `bits` the prefix length, or null.
