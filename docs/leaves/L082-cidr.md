# L082-cidr

`net.cidr_is_valid`, `net.cidr_contains`, `net.cidr_intersects`; exports `parseCIDR(text)` and `parseIP(text)`
for the cidr-matches, cidr-expand and cidr-merge leaves.

The address grammar is Go's `net.ParseIP` / `net.ParseCIDR` (netip's `ParseAddr`, zone refused). IPv4 is four
decimal octets 0-255 with no leading zero on a multi-digit octet and no short form. IPv6 is eight 1-4 digit
hex groups, `::` at most once standing for one or more zero groups, an embedded IPv4 address only as the last
32 bits, and no zone. A CIDR adds one `/` and a decimal prefix length (leading zeros allowed, no sign or
space), at most 32 for IPv4 and 128 for IPv6 -- including IPv4-mapped IPv6, so `::ffff:10.0.0.0/120` is
valid; a bare address is not a CIDR.

The questions follow OPA's code over Go's `net.IPNet`, quirks included. A network is the masked address and
mask `ParseCIDR` returns (four bytes for IPv4, sixteen for IPv6); one whose masked address is still
IPv4-mapped (prefix at least 96) behaves in `Contains` as the IPv4 network of its last 32 bits, while
`::ffff:10.0.0.0/24` masks the `ffff` away and is the plain IPv6 network `::/24`. `Contains` turns a mapped
address into four bytes, so a plain IPv6 network contains neither an IPv4 nor a mapped address or network
(`::/96` does not contain `::ffff:10.0.0.0/120`), and an IPv4 or mapped network contains no plain IPv6 one.
`cidr_contains` tries the second operand as a bare address first, then as a CIDR: two plain IPv6 networks
compare by prefix, anything else by whether the first contains the second network's first and last
addresses. `cidr_intersects` asks whether either network `Contains` the other's network address. Host bits
may be set on either side and are masked off.

A malformed CIDR operand is `eval_builtin_error` in Go's words (`invalid CIDR address: <text>`); a second
operand of `cidr_contains` that is neither address nor CIDR is `not a valid textual representation of an IP
address or CIDR: <text>`, undefined without strict builtin errors. OPA checks the second operand's type as
operand 1, and its type error says so. `cidr_is_valid` never errors: a non-string, like a malformed string,
answers false.

`parseIP` returns `{bytes}` (4 or 16 bytes) or null; `parseCIDR` returns `{ip, bits}` with `ip` the address
bytes as written and `bits` the prefix length, or null.
