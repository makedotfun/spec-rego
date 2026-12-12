// L058-case-reverse: lower, upper (Go's per-rune case maps), strings.reverse. Its row is in DESIGN.md "Leaves".
//
// OPA's lower and upper (topdown/builtins.go: builtinLower, builtinUpper) are Go's strings.ToLower and
// strings.ToUpper: each rune is mapped on its own by unicode.ToLower / unicode.ToUpper, the simple (one rune
// to one rune) case mapping. That is not JavaScript's whole-string mapping: a final sigma is not special
// ("ΣΣ" lowers to "σσ", never "σς"), and a rune whose full mapping is several runes keeps itself, because its
// simple mapping is itself ("ß" uppers to "ß", not "SS"; "İ" lowers to "İ", not "i" plus a combining dot).
// Mapping one code point at a time and keeping the code point when JavaScript's answer is longer than one
// code point gives exactly the simple mapping for the characters Go's and JavaScript's Unicode tables agree
// on, which DESIGN.md says the cases keep to.
//
// strings.reverse (builtinStringsReverse) reverses the string by rune, so by code point here: a combining
// mark or an emoji modifier ends up before the character it followed, as OPA answers.
//
// Each builtin takes one string operand; another type is the operand type error core/operands.js builds in
// OPA's words, and whether it stops the query is the evaluator's business (DESIGN.md "Builtin errors").

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

// The simple case mapping of one code point's text: JavaScript's mapping of it alone, or itself when that
// mapping is more than one code point (then the simple mapping is the code point itself).
function mapRune(text, upper) {
  const mapped = upper ? text.toUpperCase() : text.toLowerCase();
  return [...mapped].length === 1 ? mapped : text;
}

function mapCase(name, args, upper) {
  const text = operandOf(name, 1, args[0], 'string');
  let out = '';
  for (const rune of text) out += mapRune(rune, upper);
  return out;
}

defineBuiltin('lower', { fn: (args) => mapCase('lower', args, false) });
defineBuiltin('upper', { fn: (args) => mapCase('upper', args, true) });

defineBuiltin('strings.reverse', {
  fn: (args) => {
    const text = operandOf('strings.reverse', 1, args[0], 'string');
    return [...text].reverse().join('');
  },
});
