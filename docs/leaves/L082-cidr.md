# L082-cidr

`net.cidr_is_valid`, `net.cidr_contains` and `net.cidr_intersects`, with
Go's `net.ParseCIDR` / `net.ParseIP` parsing as OPA v1.23.0 gets it, and
the `parseCIDR` / `parseIP` exports the leaves below build on.

## Parsing

- IPv4 is four decimal octets, 0-255, no leading zero unless the octet is
  exactly `0`. IPv6 is eight groups of 1-4 hex digits, one `::` at most and
  only for at least one all-zero group, or a trailing dotted IPv4 for the
  last 32 bits (`::ffff:192.0.2.1`). A zone (`fe80::1%eth0`) never parses.
- A CIDR is `<address>/<ones>`: ones is decimal digits, leading zeros
  allowed (`/08` is /8, as Go's dtoi reads it), 0-32 for a dotted IPv4
  address and 0-128 for an IPv6 one, IPv4-mapped forms included. Host bits
  may be set; the prefix is the masked network address.

## Exported shapes

- `parseIP(text)` is `{bytes}` or `null`: 4 numbers for a dotted IPv4
  address, 16 for an IPv6 one. An IPv4-mapped address keeps its 16 bytes.
- `parseCIDR(text)` is `{ip, bits}` or `null`: `ip` an address as above but
  masked to the prefix, `bits` the prefix length. One normalisation, Go's
  own: an IPv4-mapped prefix of 96 bits or more is the IPv4 prefix it
  denotes in `IPNet.Contains` and `IPNet.String`, so `::ffff:10.0.0.0/104`
  is `{ip: 10.0.0.0, bits: 8}` and `::ffff:0.0.0.0/96` is `0.0.0.0/0`. A
  mapped prefix shorter than /96 masks the `ffff` away and stays a 16-byte
  prefix. A prefix's family is therefore its byte length, and `bits` is
  within that family.
- Both return `null` for a non-string as for malformed text.

## Containment

Go's `IPNet.Contains`, whose one surprise is that a bare IPv4-mapped
address counts as IPv4: `10.0.0.0/8` contains `::ffff:10.1.2.3`, but `::/0`
contains neither `1.2.3.4` nor `::ffff:1.2.3.4`, and `0.0.0.0/0` does not
contain `::1`. Across families nothing contains or intersects anything.
Within a family, a prefix contains a prefix when it is no longer and their
first bits agree; two prefixes intersect when their first `min(bits)` bits
agree.

## The builtins

- `net.cidr_is_valid` is `false` for a non-string as for a malformed
  string, never an error.
- `net.cidr_contains` and `net.cidr_intersects` take two strings; both
  operand types are checked before either is parsed. `cidr_contains` parses
  its first operand as a CIDR only and its second as an IP first, then as a
  CIDR. `cidr_intersects` parses both as CIDRs only.
- Errors are `eval_builtin_error` with the builtin's name in front: Go's
  `invalid CIDR address: <text>` for a malformed CIDR (a bare address
  included, wherever a CIDR is required), and OPA's `not a valid textual
  representation of an IP address or CIDR: <text>` for `cidr_contains`'
  second operand when it is neither.
