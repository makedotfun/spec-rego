# L085-cidr-merge

`net.cidr_merge(cidrs)` answers the set of CIDR strings covering exactly the addresses the operand
covers, in the fewest prefixes. The operand is an array or a set of strings; each string is a CIDR
(host bits are masked off) or a bare IP address. Duplicates and contained prefixes vanish, adjacent
prefixes join whenever their union is a prefix, and that repeats until no join is left, so a run of
subnets can collapse several levels. IPv4 and IPv6 merge apart and never join each other — `0.0.0.0/0`
and `::/0` both stand — and the answer, being a set, orders its strings as strings, not as addresses
(`10.0.0.128/25` before `10.0.0.64/26`). Empty in, empty set out.

Parsing is Go's `net.ParseCIDR` / `net.ParseIP`, reproduced in the leaf because the parent leaf
L082-cidr has not landed on the campaign head: strict dotted quads (no leading zeros), IPv6 groups of
1–4 hex digits with at most one `::` standing for at least one group, an optional trailing dotted
quad, no zone, and a decimal mask length. Output is Go's `IPNet.String()`: dotted quad, or lowercase
IPv6 with the longest run of at least two zero groups (the first on a tie) written `::`.

Judgement calls, where the examples do not reach:

- A bare IPv4 address takes Go's classful `DefaultMask` — /8 below 128.0.0.0, /16 below 192.0.0.0,
  /24 from there — which is what the examples' bare `192.0.2.112` merging to `192.0.2.0/24` shows. A
  bare IPv4-mapped IPv6 address does the same on its quad; a bare IPv6 address of any other kind is
  `eval_builtin_error`: `net.cidr_merge: IPv6 invalid: needs prefix length`, exactly, with no address
  appended.
- An IPv4-mapped CIDR with a mask of 96–128 is the IPv4 prefix of mask−96 (`::ffff:10.0.0.0/104` is
  `10.0.0.0/8`, `/96` is `0.0.0.0/0`) and merges with plain IPv4 prefixes, as the mapped examples
  require; it does not merge into an IPv6 prefix that contains the mapped range. A mapped CIDR with
  a shorter mask stays IPv6, since its masked network is no longer mapped (`::ffff:10.0.0.0/95` is
  `::fffe:0:0/95`, `/80` is `::/80`). A non-mapped address with a dotted tail (`::10.0.0.0/104`)
  stays IPv6 and prints in hex (`::a00:0/104`).
- Anything else malformed — including a bare string that is no IP at all, a dotted mask
  (`/255.255.255.0`), a zone, or a mask past the family size — is Go's `invalid CIDR address: <text>`
  under the builtin's name, `eval_builtin_error` (undefined when not strict, as builtin errors are).
  A mask with leading zeros (`/024`) is accepted, as Go's decimal mask parse accepts it.
- Element types are all checked before any address is parsed, and addresses are then parsed in the
  operand's iteration order (array order; a set's sorted order), so the first malformed address in
  that order is the one named. An operand of any other type, seen only at run time, is the operand
  type error over `{array, set}`, and a non-string element is
  `net.cidr_merge: operand 1 must be array of strings but got array containing <type>` (likewise
  `set of strings`), both `eval_type_error`; a statically wrong operand or arity is the type
  checker's `rego_type_error`, as for every builtin.
