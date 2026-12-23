# L082-cidr

`net.cidr_is_valid`, `net.cidr_contains` and `net.cidr_intersects` in `src/builtins/cidr.js`, as OPA
v1.23.0's `v1/topdown/cidr.go` behaves over Go's `net.ParseCIDR` and `net.ParseIP`.

- Grammar (Go's, via `netip.ParseAddr` and `dtoi`): dotted IPv4 with no leading-zero octet
  (`010.1.2.3` is refused), IPv6 groups of one to four hex digits with at most one `::` and an embedded
  dotted IPv4 only as the last 32 bits, no zone (`fe80::1%eth0` is refused by both parsers). A CIDR's
  prefix length is decimal digits only — leading zeros are taken (`10.0.0.0/08` is /8), a sign or a
  space is not — at most 32 for IPv4, 128 for IPv6. Host bits may be set and are masked away.
- Families never mix, with one joining: an IPv4-mapped IPv6 address (`::ffff:1.2.3.4`) is the IPv4
  address, and a mapped prefix of /96 or longer is the IPv4 prefix of bits − 96, so
  `::ffff:10.0.0.0/104` is `10.0.0.0/8`. A mapped prefix shorter than /96 is an ordinary IPv6 prefix
  (`::ffff:1.2.3.0/80` is `::/80`). Otherwise `::/0` contains no IPv4 address or network and
  `0.0.0.0/0` no IPv6 one; a cross-family test is `false`, never an error.
- `net.cidr_contains`: the first operand must be a CIDR; the second is tried as a bare IP first, then
  as a CIDR. A network contains itself and its whole masked range, endpoints included (`::/80`
  contains `::/80`).
- `net.cidr_intersects`: both operands must be CIDRs, host bits masked before the overlap test.
- Errors are always thrown (loose, the call is undefined; strict, the error is reported):
  a bad first operand, or either side of `net.cidr_intersects`, is `eval_builtin_error`
  `<name>: invalid CIDR address: <text>`; a second operand of `net.cidr_contains` that is neither IP
  nor CIDR is `net.cidr_contains: not a valid textual representation of an IP address or CIDR: <text>`.
  `net.cidr_is_valid` answers `false` for a non-string operand too. The other two refuse a non-string
  with `eval_type_error`, and OPA names operand 1 for both sides, so a non-string second operand is
  still `<name>: operand 1 must be string but got <type>`. The first operand is parsed whole before
  the second is looked at.

Exports for L083-cidr-matches, L084-cidr-expand and L085-cidr-merge: `parseIP(text)` is `{bytes}` or
`null`, `parseCIDR(text)` is `{ip, bits}` or `null`. The byte array is the address (for `parseCIDR`,
the masked network address) in 4 bytes for IPv4, mapped forms included, and 16 bytes for IPv6;
`bits` is the prefix length in that family (a mapped /104 reports 8). The array length is the family:
compare only equal lengths.
