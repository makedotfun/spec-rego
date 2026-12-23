# L082-cidr

net.cidr_is_valid, net.cidr_contains and net.cidr_intersects, following OPA
v1.23.0 over Go's net.ParseCIDR and ParseIP (netip parsing: no leading zeros
in dotted decimal, "::" standing for at least one group, no zones, a decimal
prefix length within 32 or 128). Containment keeps Go's IPNet.Contains family
conversions — IPv4-mapped addresses collapse to four bytes, so a plain IPv6
network contains no mapped address — with OPA's prefix comparison when both
networks are plain IPv6. Exports parseCIDR(text) as {ip, bits} and
parseIP(text) as {bytes}, each null when the text names no such thing; ip and
bytes are Uint8Arrays of four or sixteen bytes as the text's family.
