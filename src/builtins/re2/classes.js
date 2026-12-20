// L073-re2: character classes and case folding, Go's regexp rules (DESIGN.md "Leaves").
//
// A class is {negated, ranges, preds}: the union of its code-point ranges and its predicate elements
// (a Perl class, a POSIX class, a Unicode class), negated as a whole when the pattern wrote [^...].
// Folding (flag i) is applied to the positive union and only then negated, so [^a] under (?i) refuses
// "A" as Go's does. Go folds by Unicode simple fold orbits; here an orbit is approximated from the
// one-code-point lower/upper maps plus the orbits those maps cannot reach (the Kelvin sign with k,
// the long s with s, the final sigma, the micro sign, the angstrom sign). A full case mapping that
// changes length (the dotted capital I, the sharp s to "SS") never folds, as in Go.
//
// Perl classes are ASCII-only in Go: \d is [0-9], \s is [\t\n\f\r ] (no vertical tab), \w is
// [0-9A-Za-z_]. POSIX classes are ASCII too. Unicode classes are Go's unicode.Categories and
// unicode.Scripts names; membership is asked of JavaScript's \p{...} for the one validated name
// (DESIGN.md notes the two Unicode versions may differ and cases keep to characters both agree on).
// That is the only use of JavaScript's RegExp here: the pattern itself is never handed to it.

import { ERR, syntaxError } from './errors.js';

const FOLD_GROUPS = [
  [0x6b, 0x4b, 0x212a], [0x73, 0x53, 0x17f], [0x3c3, 0x3a3, 0x3c2],
  [0xb5, 0x39c, 0x3bc], [0xe5, 0xc5, 0x212b], [0xdf, 0x1e9e],
];

/** The single code point `s` maps to, or -1 when the mapping is not one code point. */
function singleCp(s) {
  const cps = [...s];
  return cps.length === 1 ? cps[0].codePointAt(0) : -1;
}

/** Every code point in cp's fold orbit, as far as the maps above reach: cp itself first. */
export function foldVariants(cp) {
  const ch = String.fromCodePoint(cp);
  const out = new Set([cp]);
  for (const mapped of [singleCp(ch.toLowerCase()), singleCp(ch.toUpperCase())]) {
    if (mapped >= 0) out.add(mapped);
  }
  for (const group of FOLD_GROUPS) {
    if (group.some((member) => out.has(member))) for (const member of group) out.add(member);
  }
  return [...out];
}

/** A test for one literal code point, folding when `fold` (flag i) holds. */
export function literalTest(cp, fold) {
  if (!fold) return (candidate) => candidate === cp;
  const variants = new Set(foldVariants(cp));
  return (candidate) => foldVariants(candidate).some((variant) => variants.has(variant));
}

const PERL = Object.freeze({
  d: [[0x30, 0x39]],
  s: [[0x9, 0xa], [0xc, 0xd], [0x20, 0x20]],
  w: [[0x30, 0x39], [0x41, 0x5a], [0x5f, 0x5f], [0x61, 0x7a]],
});

const POSIX = Object.freeze({
  alnum: [[0x30, 0x39], [0x41, 0x5a], [0x61, 0x7a]],
  alpha: [[0x41, 0x5a], [0x61, 0x7a]],
  ascii: [[0x0, 0x7f]],
  blank: [[0x9, 0x9], [0x20, 0x20]],
  cntrl: [[0x0, 0x1f], [0x7f, 0x7f]],
  digit: [[0x30, 0x39]],
  graph: [[0x21, 0x7e]],
  lower: [[0x61, 0x7a]],
  print: [[0x20, 0x7e]],
  punct: [[0x21, 0x2f], [0x3a, 0x40], [0x5b, 0x60], [0x7b, 0x7e]],
  space: [[0x9, 0xd], [0x20, 0x20]],
  upper: [[0x41, 0x5a]],
  word: [[0x30, 0x39], [0x41, 0x5a], [0x5f, 0x5f], [0x61, 0x7a]],
  xdigit: [[0x30, 0x39], [0x41, 0x46], [0x61, 0x66]],
});

const CATEGORIES = new Set(
  'C Cc Cf Cn Co Cs L Ll Lm Lo Lt Lu M Mc Me Mn N Nd Nl No P Pc Pd Pe Pf Pi Po Ps S Sc Sk Sm So Z Zl Zp Zs'.split(' '),
);

const SCRIPT_NAMES = [
  'Adlam Ahom Anatolian_Hieroglyphs Arabic Armenian Avestan Balinese Bamum Bassa_Vah Batak Bengali',
  'Bhaiksuki Bopomofo Brahmi Braille Buginese Buhid Canadian_Aboriginal Carian Caucasian_Albanian',
  'Chakma Cham Cherokee Chorasmian Common Coptic Cuneiform Cypriot Cypro_Minoan Cyrillic Deseret',
  'Devanagari Dives_Akuru Dogra Duployan Egyptian_Hieroglyphs Elbasan Elymaic Ethiopic Georgian',
  'Glagolitic Gothic Grantha Greek Gujarati Gunjala_Gondi Gurmukhi Han Hangul Hanifi_Rohingya',
  'Hanunoo Hatran Hebrew Hiragana Imperial_Aramaic Inherited Inscriptional_Pahlavi',
  'Inscriptional_Parthian Javanese Kaithi Kannada Katakana Kawi Kayah_Li Kharoshthi Khmer Khojki',
  'Khudawadi Lao Latin Lepcha Limbu Linear_A Linear_B Lisu Lycian Lydian Mahajani Makasar Malayalam',
  'Mandaic Manichaean Marchen Masaram_Gondi Medefaidrin Meetei_Mayek Mende_Kikakui',
  'Meroitic_Cursive Meroitic_Hieroglyphs Miao Modi Mongolian Mro Multani Myanmar Nabataean',
  'Nag_Mundari Nandinagari New_Tai_Lue Newa Nko Nushu Ogham Ol_Chiki Old_Hungarian Old_Italic',
  'Old_North_Arabian Old_Permic Old_Persian Old_Sogdian Old_South_Arabian Old_Turkic Old_Uyghur',
  'Oriya Osage Osmanya Pahaw_Hmong Palmyrene Pau_Cin_Hau Phags_Pa Phoenician Psalter_Pahlavi',
  'Rejang Runic Samaritan Saurashtra Sharada Shavian Siddham SignWriting Sinhala Sogdian',
  'Sora_Sompeng Soyombo Sundanese Syloti_Nagri Syriac Tagalog Tagbanwa Tai_Le Tai_Tham Tai_Viet',
  'Takri Tamil Telugu Thaana Thai Tibetan Tifinagh Tirhuta Ugaritic Vai Vithkuqi Wancho',
  'Warang_Citi Yi Zanabazar_Square Tangsa Toto',
].join(' ').split(' ');

const SCRIPTS = new Set(SCRIPT_NAMES);
// Go's script name where JavaScript's \p{Script=...} knows the script by another name.
const SCRIPT_ALIAS = Object.freeze({ Pahaw_Hmong: 'Hmng' });

const unicodeCache = new Map();

function unicodePredicate(name) {
  let pred = unicodeCache.get(name);
  if (pred === undefined) {
    const source = CATEGORIES.has(name) ? `\\p{${name}}` : `\\p{Script=${SCRIPT_ALIAS[name] ?? name}}`;
    const re = new RegExp(source, 'u');
    pred = (cp) => re.test(String.fromCodePoint(cp));
    unicodeCache.set(name, pred);
  }
  return pred;
}

/** An empty class under construction: ranges and predicates are added, then classTest reads it. */
export function newClass(negated) {
  return { negated, ranges: [], preds: [] };
}

function rangesTest(ranges) {
  return (cp) => ranges.some(([lo, hi]) => cp >= lo && cp <= hi);
}

/** Adds a Perl class element (\d, \D, \s, \S, \w, \W) to `cls`. */
export function addPerl(cls, letter) {
  const ranges = PERL[letter.toLowerCase()];
  if (letter === letter.toLowerCase()) cls.ranges.push(...ranges);
  else cls.preds.push((cp) => !rangesTest(ranges)(cp));
}

/** Whether `name` is a POSIX class Go knows. */
export const isPosixName = (name) => Object.hasOwn(POSIX, name);

/** Adds a POSIX class element ([:alpha:], [:^alpha:]) to `cls`. */
export function addPosix(cls, name, negated) {
  const ranges = POSIX[name];
  if (!negated) cls.ranges.push(...ranges);
  else cls.preds.push((cp) => !rangesTest(ranges)(cp));
}

/**
 * Adds a Unicode class element (\pL, \p{Greek}, \P{^Lu} and kin) to `cls`. `written` is the escape
 * as written, for Go's error when the name is not a category or script Go knows.
 */
export function addUnicode(cls, rawName, negated, written) {
  let name = rawName;
  let flip = negated;
  if (name.startsWith('^')) {
    name = name.slice(1);
    flip = !flip;
  }
  if (!CATEGORIES.has(name) && !SCRIPTS.has(name)) throw syntaxError(ERR.charRange, written);
  const pred = unicodePredicate(name);
  cls.preds.push(flip ? (cp) => !pred(cp) : pred);
}

/** A class holding only a Perl or Unicode escape, as an atom outside [...] needs it. */
export function escapeClass(build) {
  const cls = newClass(false);
  build(cls);
  return cls;
}

/** The test of a finished class, folding its positive union first when `fold` (flag i) holds. */
export function classTest(cls, fold) {
  const positive = (cp) => cls.ranges.some(([lo, hi]) => cp >= lo && cp <= hi)
    || cls.preds.some((pred) => pred(cp));
  const folded = fold
    ? (cp) => foldVariants(cp).some((variant) => positive(variant))
    : positive;
  return cls.negated ? (cp) => !folded(cp) : folded;
}
