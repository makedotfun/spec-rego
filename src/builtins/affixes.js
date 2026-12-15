// L056-affixes: startswith, endswith, strings.any_prefix_match, strings.any_suffix_match. Its row is in DESIGN.md
// "Leaves".
//
// OPA's topdown/strings.go: builtinStartsWith and builtinEndsWith take two strings (Go's strings.HasPrefix and
// strings.HasSuffix). builtinAnyPrefixMatch and builtinAnySuffixMatch (anyAffixMatch) take a string, an array or a
// set on each side and answer whether any search string has any of the affixes. The search strings (operand 1) are
// checked before the affixes (operand 2), so that their type errors come first; an array or a set must hold strings
// only, else the element error names the composite's type. An empty side matches nothing.
//
// Go compares bytes of UTF-8 and these compare UTF-16 units; for well-formed strings a prefix or a suffix is the same
// either way, since UTF-8 and UTF-16 both encode code points as self-synchronizing sequences.

import { defineBuiltin } from '../core/registry.js';
import { operandElementError, operandOf, operandTypeError } from '../core/operands.js';
import { isArray, isSet, isString } from '../core/value.js';

const hasPrefix = (s, affix) => s.startsWith(affix);
const hasSuffix = (s, affix) => s.endsWith(affix);

/** The two-string form: startswith(search, base) and endswith(search, base). */
function twoStrings(match) {
  return ([search, base], { name }) => {
    const s = operandOf(name, 1, search, 'string');
    const b = operandOf(name, 2, base, 'string');
    return match(s, b);
  };
}

/** The strings of operand `pos`: a string alone, or every member of an array or a set, each a string. */
function stringsOf(name, pos, value) {
  if (isString(value)) return [value];
  if (!isArray(value) && !isSet(value)) throw operandTypeError(name, pos, value, 'string', 'set', 'array');
  const out = [];
  for (const member of value) {
    if (!isString(member)) throw operandElementError(name, pos, value, member, 'string');
    out.push(member);
  }
  return out;
}

/** The any-of form: strings.any_prefix_match(search, base) and strings.any_suffix_match(search, base). */
function anyAffix(match) {
  return ([search, base], { name }) => {
    const strs = stringsOf(name, 1, search);
    const affixes = stringsOf(name, 2, base);
    return strs.some((s) => affixes.some((affix) => match(s, affix)));
  };
}

defineBuiltin('startswith', { fn: twoStrings(hasPrefix) });
defineBuiltin('endswith', { fn: twoStrings(hasSuffix) });
defineBuiltin('strings.any_prefix_match', { fn: anyAffix(hasPrefix) });
defineBuiltin('strings.any_suffix_match', { fn: anyAffix(hasSuffix) });
