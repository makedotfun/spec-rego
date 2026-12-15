# L084-cidr-expand

`net.cidr_expand(cidr)` answers the set of address strings for every address in the prefix, network
and broadcast included: `192.168.1.1/30` answers `192.168.1.0` through `192.168.1.3` (host bits
written in the address are masked off first), a `/31` or `/127` answers two strings, and a `/32` or
`/128` answers the one address. The answer is a set, as the catalogue's `(string) => set[string]`
says, so it iterates in string order rather than address order — `192.168.1.8/29` lists
`192.168.1.10` before `192.168.1.8`. There is no cap on the prefix size, as in OPA: a wide prefix
answers all of its addresses, however many that is.

Parsing is Go's `net.ParseCIDR`, reproduced in the leaf because the parent leaf L082-cidr has not
landed on the campaign head: strict dotted quads (no leading zeros), IPv6 groups of 1–4 hex digits
with at most one `::` standing for at least one group, an optional trailing dotted quad, no zone,
and a decimal mask length. Output is Go's `IP.String()`: dotted quad, or lowercase IPv6 with the
longest run of at least two zero groups (the first on a tie) written `::`; a lone zero group is
never compressed.

Judgement calls, where the examples do not reach:

- An IPv4-mapped IPv6 CIDR with a mask of 96–128 is the IPv4 prefix of mask−96
  (`::ffff:192.168.1.1/126` expands `192.168.1.0`–`192.168.1.3`, `/128` the single dotted address),
  matching Go's mapped printing and the mapped examples of the sibling merge leaf. A mapped CIDR
  with a shorter mask stays IPv6, since its masked network is no longer mapped; such a prefix is
  far too wide to expand in practice, but it parses. A non-mapped address with a dotted tail
  (`::192.168.1.0/126`) stays IPv6 and prints in hex (`::c0a8:100` onwards).
- The mask is decimal digits only: leading zeros are accepted (`/030` is `/30`, as Go's decimal
  mask parse accepts them), while a sign (`/+30`, `/-1`), spaces, a dotted mask
  (`/255.255.255.0`), a second slash, or a length past the family size (32 for a dotted quad, 128
  for IPv6, mapped included) is malformed.
- Anything else malformed — including a bare address with no mask, the empty string, a leading-zero
  quad, or a zone (`fe80::1%eth0/128`) — is Go's `invalid CIDR address: <text>` under the builtin's
  name, `eval_builtin_error` (undefined when not strict, as builtin errors are), with the operand
  text reproduced exactly.
- A non-string operand seen only at run time is the operand type error
  `net.cidr_expand: operand 1 must be string but got <type>`, `eval_type_error`; a statically wrong
  operand or arity is the type checker's `rego_type_error`, as for every builtin.
