# L085-cidr-merge

`net.cidr_merge` answers the fewest prefixes covering exactly the input addresses: overlaps and
adjacencies merge (interval union, then minimal CIDR cover), host bits mask off, IPv4 prefixes list
before IPv6, each family ascending. A bare IPv4 address takes its classful mask (Go `IP.DefaultMask`:
first octet <128 → /8, <192 → /16, <224 → /24 — the public examples pin the /24 case). A bare IPv6
address is `eval_builtin_error: net.cidr_merge: IPv6 invalid: needs prefix length`. IPv4-mapped IPv6
prefixes with length ≥96 normalise to IPv4. Shared parsing/formatting: `src/builtins/cidr-expand/ip.js`.

Risks not verified against OPA: the exact error text for an invalid element other than bare IPv6
(public examples pin only the code), a bare class-D/E IPv4 address (no default mask), a bare
IPv4-mapped IPv6 address (treated as bare IPv6 here), and a mapped prefix shorter than /96 (kept IPv6).
