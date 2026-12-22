# L082-cidr

`net.cidr_is_valid(cidr)` is whether the string is a CIDR in Go's `net.ParseCIDR` form: an address, a slash
and a decimal prefix length, with the address masked to the prefix as the network. A bare address, a dotted
mask, a zone and a leading zero in a dotted octet are all invalid; a leading zero in the prefix length stands.
A non-string is simply `false`.

`net.cidr_contains(cidr, cidr_or_ip)` is whether the network contains the second operand, read as a bare
address first and as a CIDR second, and `net.cidr_intersects(cidr, cidr)` whether the two networks overlap.
Both follow Go's `(*net.IPNet).Contains` family rule: an IPv4 or IPv4-mapped address is compared in four
bytes, so it never matches a sixteen-byte network, while two plain IPv6 networks compare by prefix, which
keeps `::/80` containing itself. Errors are OPA's: `invalid CIDR address: …` for a bad network operand, and
`not a valid textual representation of an IP address or CIDR: …` for a second operand of `net.cidr_contains`
that is neither.

The exports keep the textual family for the leaves below: `parseIP(text)` answers `{bytes}` with four bytes
for dotted text and sixteen for colon text, and `parseCIDR(text)` answers `{ip, bits}`, the masked network
address in the same widths and the prefix length; either is `null` when the text does not parse.
