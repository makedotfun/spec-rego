// L058-case-reverse: lower, upper (Go's per-rune case maps), strings.reverse. Its row is in DESIGN.md "Leaves".
//
// OPA's lower and upper are Go's strings.ToLower and strings.ToUpper: each rune is mapped on its own by
// unicode.ToLower / unicode.ToUpper, the Unicode simple case mapping, which is always one rune to one rune and
// never looks at its neighbours. That is not JavaScript's whole-string toLowerCase / toUpperCase, which apply the
// full mappings: ß would become "SS", İ (U+0130) would become i + U+0307, the ﬀ ligature "FF" and ᾀ (U+1F80)
// "ἈΙ", and a word-final Σ would become ς. In Go every one of those runes has no simple mapping in that direction
// and stands as it is, and Σ lowers to σ wherever it sits. So each rune is mapped alone here, and a JavaScript
// mapping that expands to more than one code point is read as "no simple mapping": the rune is kept. (Every
// unconditional full mapping that expands is exactly a rune with no simple mapping that way; a one-code-point
// full mapping is the simple one.) The mappings that do apply are Go's, quirks included: the Kelvin sign K lowers
// to k, the long s ſ uppers to S, µ uppers to Μ, ı uppers to I while İ does not lower at all, ẞ lowers to ß, ǅ
// lowers to ǆ and uppers to Ǆ, ᾈ lowers to ᾀ but does not upper, and Cherokee Ꭰ and ꭰ swap.
//
// strings.reverse is OPA's []rune reversal: the string is read as runes (code points, not grapheme clusters, so a
// combining mark or a variation selector moves on its own, as the examples' keycap shows) and written back in the
// opposite order. Reading a Go string as runes replaces each byte that is not valid UTF-8 with U+FFFD; a lone
// surrogate in a JavaScript string is that case here, and lower and upper replace it the same way, as Go's
// strings.Map does. A properly encoded U+FFFD is an ordinary rune and is kept.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const REPLACEMENT = '\uFFFD';

/** The runes of `text`, one string each: a surrogate pair is one rune, a lone surrogate is U+FFFD. */
function runesOf(text) {
  const runes = [];
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        runes.push(text.slice(i, i + 2));
        i++;
      } else {
        runes.push(REPLACEMENT);
      }
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      runes.push(REPLACEMENT);
    } else {
      runes.push(text[i]);
    }
  }
  return runes;
}

/** Whether `text` is exactly one rune (one code point, a surrogate pair counting as one). */
function isOneRune(text) {
  return text.length === 1 || (text.length === 2 && text.codePointAt(0) > 0xffff);
}

/** Go's strings.ToLower (`upper` false) or strings.ToUpper (`upper` true) of `text`, rune by rune. */
function mapCase(text, upper) {
  return runesOf(text)
    .map((rune) => {
      const mapped = upper ? rune.toUpperCase() : rune.toLowerCase();
      return isOneRune(mapped) ? mapped : rune;
    })
    .join('');
}

defineBuiltin('lower', { fn: ([a]) => mapCase(operandOf('lower', 1, a, 'string'), false) });
defineBuiltin('upper', { fn: ([a]) => mapCase(operandOf('upper', 1, a, 'string'), true) });
defineBuiltin('strings.reverse', {
  fn: ([a]) => runesOf(operandOf('strings.reverse', 1, a, 'string')).reverse().join(''),
});
