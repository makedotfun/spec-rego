// L073-re2: what Go's package unicode gives its regexp parser, without its tables: the names `\p{...}` accepts
// (regexp/syntax unicodeTable, go1.27: Unicode 17.0.0), a test of each named set, and the simple case folding orbits
// behind `(?i)` (unicode.SimpleFold).
//
// The sets themselves come from this engine's own Unicode data: a named set is asked through a `u`-flagged RegExp
// (`\p{gc=Lu}`, `\p{sc=Greek}`), an orbit through the case maps of String. The names are Go's alone, so a name
// JavaScript knows and Go does not (`Latn`, `White_Space`) stays the parse error it is in Go.
//
// Follows Go's regexp/syntax and unicode packages: Copyright 2011 The Go Authors. All rights reserved. Use of this
// source code is governed by a BSD-style license, reproduced at the end of error.js.

const CATEGORIES = 'C Cc Cf Cn Co Cs L LC Ll Lm Lo Lt Lu M Mc Me Mn N Nd Nl No P Pc Pd Pe Pf Pi Po Ps S Sc Sk Sm So Z Zl Zp Zs';

// unicode.CategoryAliases: the long name, then the category
const ALIASES = [
  'Cased_Letter LC Close_Punctuation Pe Combining_Mark M Connector_Punctuation Pc Control Cc Currency_Symbol Sc',
  'Dash_Punctuation Pd Decimal_Number Nd Enclosing_Mark Me Final_Punctuation Pf Format Cf Initial_Punctuation Pi',
  'Letter L Letter_Number Nl Line_Separator Zl Lowercase_Letter Ll Mark M Math_Symbol Sm Modifier_Letter Lm',
  'Modifier_Symbol Sk Nonspacing_Mark Mn Number N Open_Punctuation Ps Other C Other_Letter Lo Other_Number No',
  'Other_Punctuation Po Other_Symbol So Paragraph_Separator Zp Private_Use Co Punctuation P Separator Z',
  'Space_Separator Zs Spacing_Mark Mc Surrogate Cs Symbol S Titlecase_Letter Lt Unassigned Cn Uppercase_Letter Lu',
  'cntrl Cc digit Nd punct P',
].join(' ');

// the keys of unicode.Scripts
const SCRIPTS = [
  'Adlam Ahom Anatolian_Hieroglyphs Arabic Armenian Avestan Balinese Bamum Bassa_Vah Batak Bengali Beria_Erfe',
  'Bhaiksuki Bopomofo Brahmi Braille Buginese Buhid Canadian_Aboriginal Carian Caucasian_Albanian Chakma Cham',
  'Cherokee Chorasmian Common Coptic Cuneiform Cypriot Cypro_Minoan Cyrillic Deseret Devanagari Dives_Akuru Dogra',
  'Duployan Egyptian_Hieroglyphs Elbasan Elymaic Ethiopic Garay Georgian Glagolitic Gothic Grantha Greek Gujarati',
  'Gunjala_Gondi Gurmukhi Gurung_Khema Han Hangul Hanifi_Rohingya Hanunoo Hatran Hebrew Hiragana Imperial_Aramaic',
  'Inherited Inscriptional_Pahlavi Inscriptional_Parthian Javanese Kaithi Kannada Katakana Kawi Kayah_Li',
  'Kharoshthi Khitan_Small_Script Khmer Khojki Khudawadi Kirat_Rai Lao Latin Lepcha Limbu Linear_A Linear_B Lisu',
  'Lycian Lydian Mahajani Makasar Malayalam Mandaic Manichaean Marchen Masaram_Gondi Medefaidrin Meetei_Mayek',
  'Mende_Kikakui Meroitic_Cursive Meroitic_Hieroglyphs Miao Modi Mongolian Mro Multani Myanmar Nabataean',
  'Nag_Mundari Nandinagari New_Tai_Lue Newa Nko Nushu Nyiakeng_Puachue_Hmong Ogham Ol_Chiki Ol_Onal Old_Hungarian',
  'Old_Italic Old_North_Arabian Old_Permic Old_Persian Old_Sogdian Old_South_Arabian Old_Turkic Old_Uyghur Oriya',
  'Osage Osmanya Pahawh_Hmong Palmyrene Pau_Cin_Hau Phags_Pa Phoenician Psalter_Pahlavi Rejang Runic Samaritan',
  'Saurashtra Sharada Shavian Siddham Sidetic SignWriting Sinhala Sogdian Sora_Sompeng Soyombo Sundanese Sunuwar',
  'Syloti_Nagri Syriac Tagalog Tagbanwa Tai_Le Tai_Tham Tai_Viet Tai_Yo Takri Tamil Tangsa Tangut Telugu Thaana',
  'Thai Tibetan Tifinagh Tirhuta Todhri Tolong_Siki Toto Tulu_Tigalari Ugaritic Vai Vithkuqi Wancho Warang_Citi',
  'Yezidi Yi Zanabazar_Square',
].join(' ');

const MAX_RUNE = 0x10ffff;
const KELVIN = 0x212a;
const LONG_S = 0x17f;
// regexp/syntax minFold and maxFold: no character outside them folds
const MAX_FOLD = 0x1e943;

/** Go's canonicalName: `_`, `-` and spaces dropped, the first letter upper case, every later one lower case. */
function canonicalName(name) {
  let out = '';
  let first = true;
  for (const ch of name) {
    if (ch === '_' || ch === '-' || ch === ' ') continue;
    if (first) out += ch >= 'a' && ch <= 'z' ? ch.toUpperCase() : ch;
    else out += ch >= 'A' && ch <= 'Z' ? ch.toLowerCase() : ch;
    first = false;
  }
  return out;
}

/** A test of one code point against a property expression of this engine, false throughout when it has no such set. */
function propertyTest(expression) {
  let re;
  try {
    re = new RegExp(`^\\p{${expression}}$`, 'u');
  } catch {
    return () => false;
  }
  return (cp) => re.test(String.fromCodePoint(cp));
}

let names;

/** Canonical name -> the property expression of every category, alias and script, in Go's order of lookup. */
function nameTable() {
  if (names) return names;
  names = new Map();
  const put = (name, expression) => {
    const key = canonicalName(name);
    if (!names.has(key)) names.set(key, expression);
  };
  for (const c of CATEGORIES.split(' ')) put(c, `gc=${c}`);
  for (const s of SCRIPTS.split(' ')) put(s, `sc=${s}`);
  const aliases = ALIASES.split(' ');
  for (let i = 0; i < aliases.length; i += 2) put(aliases[i], `gc=${aliases[i + 1]}`);
  return names;
}

const tests = new Map();
// the sets Go keeps a fold table for (unicode.FoldCategory, unicode.FoldScript): the others, LC among them, are not
// widened under `(?i)`
const FOLDED = new Set(['gc=L', 'gc=Ll', 'gc=Lt', 'gc=Lu', 'gc=M', 'gc=Mn', 'sc=Common', 'sc=Greek', 'sc=Inherited']);

/**
 * Go's unicodeTable(name): {test, negated, folds} for a name `\p{...}` knows, or undefined. `test(cp)` is whether the
 * code point is in the named table; `negated` is set for `Assigned`, which Go answers as the inverse of Cn; `folds`
 * is whether `(?i)` widens the set by the characters that fold into it.
 */
export function unicodeSet(name) {
  const key = canonicalName(name);
  if (key === 'Any') return { test: () => true, negated: false, folds: false };
  if (key === 'Ascii') return { test: (cp) => cp <= 0x7f, negated: false, folds: true };
  const expression = key === 'Assigned' ? 'gc=Cn' : nameTable().get(key);
  if (expression === undefined) return undefined;
  if (!tests.has(expression)) tests.set(expression, propertyTest(expression));
  return { test: tests.get(expression), negated: key === 'Assigned', folds: FOLDED.has(expression) };
}

const isUpper = (cp) => cp >= 0x41 && cp <= 0x5a;
const isLower = (cp) => cp >= 0x61 && cp <= 0x7a;

/** The orbit of an ASCII character: both cases of a letter, and the Kelvin sign with k, the long s with s. */
function asciiOrbit(cp) {
  if (!isUpper(cp) && !isLower(cp)) return [cp];
  const upper = cp & ~0x20;
  const orbit = [upper, upper | 0x20];
  if (upper === 0x4b) orbit.push(KELVIN);
  if (upper === 0x53) orbit.push(LONG_S);
  return orbit;
}

// pairs Unicode's CaseFolding joins that no case map of a single character shows
const EXTRA_PAIRS = [[0x390, 0x1fd3], [0x3b0, 0x1fe3], [0xfb05, 0xfb06]];
// characters with a case map to another character and an orbit of their own (the dotted I, the dotless i)
const ALONE = new Set([0x130, 0x131]);

/** The other case of `cp` under `map` when that is one character outside ASCII, else undefined. */
function image(cp, text, map) {
  const mapped = map(text);
  if (mapped === text) return undefined;
  const to = mapped.codePointAt(0);
  if (to < 0x80 || mapped.length !== (to > 0xffff ? 2 : 1)) return undefined;
  return to;
}

let orbits;

/** Code point -> its orbit (ascending), for every character above ASCII that folds to another. */
function orbitTable() {
  if (orbits) return orbits;
  const parent = new Map();
  const find = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root);
    return root;
  };
  const join = (a, b) => parent.set(find(b), find(a));
  for (let cp = 0x80; cp <= MAX_FOLD; cp += 1) {
    if ((cp >= 0xd800 && cp <= 0xdfff) || ALONE.has(cp) || cp === KELVIN || cp === LONG_S) continue;
    const text = String.fromCodePoint(cp);
    for (const to of [image(cp, text, (s) => s.toLowerCase()), image(cp, text, (s) => s.toUpperCase())]) {
      if (to !== undefined && !ALONE.has(to)) join(cp, to);
    }
  }
  for (const [a, b] of EXTRA_PAIRS) join(a, b);
  const byRoot = new Map();
  for (const cp of [...parent.keys()].sort((a, b) => a - b)) {
    const root = find(cp);
    if (!byRoot.has(root)) byRoot.set(root, []);
    byRoot.get(root).push(cp);
  }
  orbits = new Map();
  for (const members of byRoot.values()) for (const cp of members) orbits.set(cp, members);
  return orbits;
}

/** Every character that folds with `cp` (unicode.SimpleFold's orbit), `cp` among them. */
export function orbitOf(cp) {
  if (cp < 0x80) return asciiOrbit(cp);
  if (cp === KELVIN) return asciiOrbit(0x4b);
  if (cp === LONG_S) return asciiOrbit(0x53);
  if (cp > MAX_FOLD) return [cp];
  return orbitTable().get(cp) ?? [cp];
}

export { MAX_FOLD, MAX_RUNE };
