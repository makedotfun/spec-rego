# L083-cidr-matches

`net.cidr_contains_matches(cidrs, cidrs_or_ips)` answers the set of `[key, key]` pairs naming
the elements of the second operand contained in elements of the first. Each operand is a string,
an array, a set, or an object, and its key is respectively the string itself, the array index,
the set element, or the object key. A collection element is an address string or a non-empty
array whose first element is the address string (a tuple; a set element's key keeps it whole).
No containment is the empty set, never undefined.

The first operand's addresses must be CIDRs; the second's are read as CIDRs first and as bare
IP addresses second. A subnet is contained when both networks share a family, the first prefix
is no longer than the second, and it covers the second's network address; host bits written in
either address are masked off. A bare address follows Go's `IPNet.Contains`, which reads an
IPv4-mapped address as IPv4, so the families never contain each other. Parsing is Go's
`net.ParseCIDR` / `net.ParseIP` (strict dotted quads, no IPv6 zone, a mask of 0–32 for IPv4 or
IPv4-mapped addresses and 0–128 otherwise), reproduced in the leaf because the parent leaf
L082-cidr has not landed on the campaign head.

Judgement calls, where the examples do not reach:

- Every element of both operands is parsed before any matching, the first operand first, so a
  malformed address errors even against an empty other operand.
- An element that is neither a string nor a non-empty array with a string first element is
  `eval_builtin_error`: `net.cidr_contains_matches: operand <pos>: element must be string or
  non-empty array`. A malformed address is Go's `invalid CIDR address: <text>` under the
  builtin's name, likewise `eval_builtin_error` (undefined when not strict, as builtin errors
  are).
- An operand of any other type, seen only at run time, is the operand type error over
  `{string, array, object, set}`; a statically wrong operand or arity is the type checker's
  `rego_type_error`, as for every builtin.
