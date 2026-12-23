// L073-re2: the character-class tables of Go's regexp/syntax (Perl classes, POSIX classes, and the
// Unicode category and script names \p{...} accepts), resolved to range lists or to a JavaScript
// Unicode property escape the VM tests single code points against. Go's tables are its Unicode
// version's; the property escapes are the host engine's, so a code point assigned after Go's
// version can differ. Names Go does not know resolve to null, which the parser reports as Go does.

// Perl classes: \d \s \w (negated forms flip the sign in the parser). Note \s has no \v.
export const PERL_CLASSES = {
  d: [[0x30, 0x39]],
  s: [[0x09, 0x0a], [0x0c, 0x0d], [0x20, 0x20]],
  w: [[0x30, 0x39], [0x41, 0x5a], [0x5f, 0x5f], [0x61, 0x7a]],
};

// POSIX classes [[:name:]] and [[:^name:]], keyed by the whole bracket text as Go keys them.
// Note [:space:] does include \v, unlike \s.
export const POSIX_CLASSES = {
  '[:alnum:]': [[0x30, 0x39], [0x41, 0x5a], [0x61, 0x7a]],
  '[:alpha:]': [[0x41, 0x5a], [0x61, 0x7a]],
  '[:ascii:]': [[0x00, 0x7f]],
  '[:blank:]': [[0x09, 0x09], [0x20, 0x20]],
  '[:cntrl:]': [[0x00, 0x1f], [0x7f, 0x7f]],
  '[:digit:]': [[0x30, 0x39]],
  '[:graph:]': [[0x21, 0x7e]],
  '[:lower:]': [[0x61, 0x7a]],
  '[:print:]': [[0x20, 0x7e]],
  '[:punct:]': [[0x21, 0x2f], [0x3a, 0x40], [0x5b, 0x60], [0x7b, 0x7e]],
  '[:space:]': [[0x09, 0x0d], [0x20, 0x20]],
  '[:upper:]': [[0x41, 0x5a]],
  '[:word:]': [[0x30, 0x39], [0x41, 0x5a], [0x5f, 0x5f], [0x61, 0x7a]],
  '[:xdigit:]': [[0x30, 0x39], [0x41, 0x46], [0x61, 0x66]],
};
for (const key of Object.keys(POSIX_CLASSES)) {
  POSIX_CLASSES[`[:^${key.slice(2)}`] = POSIX_CLASSES[key];
}

// Go's canonicalName: the first letter uppercased, the rest lowercased, and '_', '-' and ' '
// dropped, so \p{old-italic}, \p{OLD ITALIC} and \p{Old_Italic} are one name.
export function canonicalName(name) {
  let out = '';
  let first = true;
  for (const ch of name) {
    if (ch === '_' || ch === '-' || ch === ' ') continue;
    if (first) {
      out += ch >= 'a' && ch <= 'z' ? ch.toUpperCase() : ch;
      first = false;
    } else {
      out += ch >= 'A' && ch <= 'Z' ? ch.toLowerCase() : ch;
    }
  }
  return out;
}

const CATEGORIES = ('C Cc Cf Cn Co Cs L LC Ll Lm Lo Lt Lu M Mc Me Mn N Nd Nl No P Pc Pd Pe Pf Pi Po Ps '
  + 'S Sc Sk Sm So Z Zl Zp Zs').split(' ');

// unicode.CategoryAliases: the long names, mapped to their category.
const CATEGORY_ALIASES = {
  Cased_Letter: 'LC', Close_Punctuation: 'Pe', Connector_Punctuation: 'Pc', Control: 'Cc',
  Currency_Symbol: 'Sc', Dash_Punctuation: 'Pd', Decimal_Number: 'Nd', Enclosing_Mark: 'Me',
  Final_Punctuation: 'Pf', Format: 'Cf', Initial_Punctuation: 'Pi', Letter: 'L',
  Letter_Number: 'Nl', Line_Separator: 'Zl', Lowercase_Letter: 'Ll', Mark: 'M',
  Math_Symbol: 'Sm', Modifier_Letter: 'Lm', Modifier_Symbol: 'Sk', Nonspacing_Mark: 'Mn',
  Number: 'N', Open_Punctuation: 'Ps', Other: 'C', Other_Letter: 'Lo', Other_Number: 'No',
  Other_Punctuation: 'Po', Other_Symbol: 'So', Paragraph_Separator: 'Zp', Private_Use: 'Co',
  Punctuation: 'P', Separator: 'Z', Space_Separator: 'Zs', Spacing_Mark: 'Mc', Surrogate: 'Cs',
  Symbol: 'S', Titlecase_Letter: 'Lt', Unassigned: 'Cn', Uppercase_Letter: 'Lu',
};

// unicode.Scripts: the long script names. There is no Unknown table in Go, so \p{Unknown} is an
// error there and here.
export const SCRIPTS = (
  'Adlam Ahom Anatolian_Hieroglyphs Arabic Armenian Avestan Balinese Bamum Bassa_Vah Batak Bengali '
  + 'Bhaiksuki Bopomofo Brahmi Braille Buginese Buhid Canadian_Aboriginal Carian Caucasian_Albanian '
  + 'Chakma Cham Cherokee Chorasmian Common Coptic Cuneiform Cypriot Cypro_Minoan Cyrillic Deseret '
  + 'Devanagari Dives_Akuru Dogra Duployan Egyptian_Hieroglyphs Elbasan Elymaic Ethiopic Georgian '
  + 'Glagolitic Gothic Grantha Greek Gujarati Gunjala_Gondi Gurmukhi Han Hangul Hanifi_Rohingya '
  + 'Hanunoo Hatran Hebrew Hiragana Imperial_Aramaic Inherited Inscriptional_Pahlavi '
  + 'Inscriptional_Parthian Javanese Kaithi Kannada Katakana Kawi Kayah_Li Kharoshthi '
  + 'Khitan_Small_Script Khmer Khojki Khudawadi Lao Latin Lepcha Limbu Linear_A Linear_B Lisu '
  + 'Lycian Lydian Mahajani Makasar Malayalam Mandaic Manichaean Marchen Masaram_Gondi '
  + 'Medefaidrin Meetei_Mayek Mende_Kikakui Meroitic_Cursive Meroitic_Hieroglyphs Miao Modi '
  + 'Mongolian Mro Multani Myanmar Nabataean Nag_Mundari Nandinagari New_Tai_Lue Newa Nko Nushu '
  + 'Ogham Ol_Chiki Old_Hungarian Old_Italic Old_North_Arabian Old_Permic Old_Persian Old_Sogdian '
  + 'Old_South_Arabian Old_Turkic Old_Uyghur Oriya Osage Osmanya Pahaw_Hmong Palmyrene '
  + 'Pau_Cin_Hau Phags_Pa Phoenician Psalter_Pahlavi Rejang Runic Samaritan Saurashtra Sharada '
  + 'Shavian Siddham SignWriting Sinhala Sogdian Sora_Sompeng Soyombo Sundanese Syloti_Nagri '
  + 'Syriac Tagalog Tagbanwa Tai_Le Tai_Tham Tai_Viet Takri Tamil Tangsa Telugu Thaana Thai '
  + 'Tibetan Tifinagh Tirhuta Ugaritic Vai Vithkuqi Wancho Warang_Citi Yezidi Yi Zanabazar_Square'
).split(' ');

const byCanonical = (names, value) => new Map(names.map((n) => [canonicalName(n), value(n)]));
const categoryOf = byCanonical(CATEGORIES, (n) => n);
const aliasOf = new Map(
  Object.entries(CATEGORY_ALIASES).map(([n, code]) => [canonicalName(n), code]),
);
const scriptOf = byCanonical(SCRIPTS, (n) => n);
// The one script whose long name JS does not take; its ISO code stands in.
const SCRIPT_JS = { Pahaw_Hmong: 'Hmng' };

/**
 * What a \p name means: {prop} a JS property escape body ('Lu', 'Script=Greek'), {ranges} a range
 * list (Any, ASCII; ASCII also carries foldExtra, the ſ and K Go's fold table adds under (?i)),
 * {prop, negated} for Assigned, or null when Go knows no such name.
 */
export function resolveUnicodeName(name) {
  const canon = canonicalName(name);
  if (canon === 'Any') return { ranges: [[0, 0x10ffff]] };
  if (canon === 'Ascii') return { ranges: [[0, 0x7f]], foldExtra: [[0x17f, 0x17f], [0x212a, 0x212a]] };
  if (canon === 'Assigned') return { prop: 'Cn', negated: true };
  if (canon === 'Lc') return { prop: 'LC' };
  const category = categoryOf.get(canon) ?? aliasOf.get(canon);
  if (category !== undefined) return { prop: category };
  const script = scriptOf.get(canon);
  if (script !== undefined) return { prop: `Script=${SCRIPT_JS[script] ?? script}` };
  return null;
}
