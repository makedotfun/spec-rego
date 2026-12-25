# L084-cidr-expand

Part of claim group G06-cidr-sets, with L085. Implements `net.cidr_expand` as OPA's `topdown/cidr.go` does:

- The text is parsed with L082's `parseCIDR` (Go's `net.ParseCIDR`). A bad CIDR is the builtin error
  `net.cidr_expand: invalid CIDR address: <text>`.
- Starting from the network number, the address goes up by one (big-endian, with carry) for as long as the network
  holds it. Each address goes into a set as Go's `IP.String` text.
- `cidr-expand/netip.js` holds Go's `net.IP` helpers, which L085 shares: `To4`, `Mask`, `Equal`, `CIDRMask`,
  `IPMask.Size`, `DefaultMask`, `IP.String`, `IPNet.Contains` and `IPNet.String`. IPv4 prints dotted, an
  IPv4-mapped address included. IPv6 prints in hex, with the first longest run of two or more zero groups as `::`.
- As in OPA, the count is not capped.
