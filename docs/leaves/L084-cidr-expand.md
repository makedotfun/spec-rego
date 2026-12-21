# L084-cidr-expand

`net.cidr_expand` lists every address in a CIDR prefix, network and broadcast included, ascending,
formatted as Go's `net.IP.String`. Parsing follows Go's `net.ParseCIDR` (leading zeros in IPv4 octets
refused, zones refused, prefix a plain decimal within the address length); a refused text is
`eval_builtin_error: net.cidr_expand: invalid CIDR address: <text>`. Shared parsing/formatting for the
G06-cidr-sets group lives in `src/builtins/cidr-expand/ip.js`.

Risks not verified against OPA: IPv4-mapped IPv6 prefixes (e.g. `::ffff:192.168.1.0/126`) expand as
IPv6 here and each address prints as the dotted quad (Go's `IP.String` on a mapped address); whether
OPA answers the same is untested. Very large prefixes are expanded in full, as OPA does; no cap.
