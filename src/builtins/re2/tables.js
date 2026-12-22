// The character groups Go's regexp/syntax knows: the Perl escapes (\d \s \w), the POSIX classes ([:alpha:]) and
// the Unicode categories and scripts of \p{...}, by Go's names (unicode.Categories, unicode.Scripts, "Any").
// Each group is {test(cp), neg}: a membership test and whether the group is the complement. Membership of a
// Unicode group comes from the host's property escapes, the same Unicode data; Go's `C` has no unassigned code
// points, so it is Cc, Cf, Co and Cs.

const rangeTest = (ranges) => (cp) => ranges.some(([lo, hi]) => cp >= lo && cp <= hi);

// Go's perl_groups.go: ranges by the lowercase letter of the escape, the capital being the complement.
const PERL = new Map([
  ['d', [[0x30, 0x39]]],
  ['s', [[0x9, 0xa], [0xc, 0xd], [0x20, 0x20]]],
  ['w', [[0x30, 0x39], [0x41, 0x5a], [0x5f, 0x5f], [0x61, 0x7a]]],
]);

const POSIX = new Map([
  ['alnum', [[0x30, 0x39], [0x41, 0x5a], [0x61, 0x7a]]],
  ['alpha', [[0x41, 0x5a], [0x61, 0x7a]]],
  ['ascii', [[0x0, 0x7f]]],
  ['blank', [[0x9, 0x9], [0x20, 0x20]]],
  ['cntrl', [[0x0, 0x1f], [0x7f, 0x7f]]],
  ['digit', [[0x30, 0x39]]],
  ['graph', [[0x21, 0x7e]]],
  ['lower', [[0x61, 0x7a]]],
  ['print', [[0x20, 0x7e]]],
  ['punct', [[0x21, 0x2f], [0x3a, 0x40], [0x5b, 0x60], [0x7b, 0x7e]]],
  ['space', [[0x9, 0xd], [0x20, 0x20]]],
  ['upper', [[0x41, 0x5a]]],
  ['word', [[0x30, 0x39], [0x41, 0x5a], [0x5f, 0x5f], [0x61, 0x7a]]],
  ['xdigit', [[0x30, 0x39], [0x41, 0x46], [0x61, 0x66]]],
]);

/** The Perl group of the two-character escape `key` (`\d`, `\W`), or null. */
export function perlGroup(key) {
  if (key.length !== 2 || key[0] !== '\\' || !PERL.has(key[1].toLowerCase())) return null;
  return { test: rangeTest(PERL.get(key[1].toLowerCase())), neg: key[1] !== key[1].toLowerCase() };
}

/** The POSIX group named `[:name:]` or `[:^name:]`, or null. */
export function posixGroup(name) {
  const m = /^\[:(\^?)([a-z]+):\]$/.exec(name);
  if (m === null || !POSIX.has(m[2])) return null;
  return { test: rangeTest(POSIX.get(m[2])), neg: m[1] === '^' };
}

const CATEGORIES = [
  'Cc', 'Cf', 'Co', 'Cs', 'L', 'Ll', 'Lm', 'Lo', 'Lt', 'Lu', 'M', 'Mc', 'Me', 'Mn', 'N', 'Nd', 'Nl', 'No', 'P', 'Pc',
  'Pd', 'Pe', 'Pf', 'Pi', 'Po', 'Ps', 'S', 'Sc', 'Sk', 'Sm', 'So', 'Z', 'Zl', 'Zp', 'Zs',
];

const SCRIPTS = [
  'Adlam', 'Ahom', 'Anatolian_Hieroglyphs', 'Arabic', 'Armenian', 'Avestan', 'Balinese', 'Bamum', 'Bassa_Vah',
  'Batak', 'Bengali', 'Bhaiksuki', 'Bopomofo', 'Brahmi', 'Braille', 'Buginese', 'Buhid', 'Canadian_Aboriginal',
  'Carian', 'Caucasian_Albanian', 'Chakma', 'Cham', 'Cherokee', 'Chorasmian', 'Common', 'Coptic', 'Cuneiform',
  'Cypriot', 'Cypro_Minoan', 'Cyrillic', 'Deseret', 'Devanagari', 'Dives_Akuru', 'Dogra', 'Duployan',
  'Egyptian_Hieroglyphs', 'Elbasan', 'Elymaic', 'Ethiopic', 'Georgian', 'Glagolitic', 'Gothic', 'Grantha', 'Greek',
  'Gujarati', 'Gunjala_Gondi', 'Gurmukhi', 'Han', 'Hangul', 'Hanifi_Rohingya', 'Hanunoo', 'Hatran', 'Hebrew',
  'Hiragana', 'Imperial_Aramaic', 'Inherited', 'Inscriptional_Pahlavi', 'Inscriptional_Parthian', 'Javanese',
  'Kaithi', 'Kannada', 'Katakana', 'Kawi', 'Kayah_Li', 'Kharoshthi', 'Khitan_Small_Script', 'Khmer', 'Khojki',
  'Khudawadi', 'Lao', 'Latin', 'Lepcha', 'Limbu', 'Linear_A', 'Linear_B', 'Lisu', 'Lycian', 'Lydian', 'Mahajani',
  'Makasar', 'Malayalam', 'Mandaic', 'Manichaean', 'Marchen', 'Masaram_Gondi', 'Medefaidrin', 'Meetei_Mayek',
  'Mende_Kikakui', 'Meroitic_Cursive', 'Meroitic_Hieroglyphs', 'Miao', 'Modi', 'Mongolian', 'Mro', 'Multani',
  'Myanmar', 'Nabataean', 'Nag_Mundari', 'Nandinagari', 'New_Tai_Lue', 'Newa', 'Nko', 'Nushu',
  'Nyiakeng_Puachue_Hmong', 'Ogham', 'Ol_Chiki', 'Old_Hungarian', 'Old_Italic', 'Old_North_Arabian', 'Old_Permic',
  'Old_Persian', 'Old_Sogdian', 'Old_South_Arabian', 'Old_Turkic', 'Old_Uyghur', 'Oriya', 'Osage', 'Osmanya',
  'Pahawh_Hmong', 'Palmyrene', 'Pau_Cin_Hau', 'Phags_Pa', 'Phoenician', 'Psalter_Pahlavi', 'Rejang', 'Runic',
  'Samaritan', 'Saurashtra', 'Sharada', 'Shavian', 'Siddham', 'SignWriting', 'Sinhala', 'Sogdian', 'Sora_Sompeng',
  'Soyombo', 'Sundanese', 'Syloti_Nagri', 'Syriac', 'Tagalog', 'Tagbanwa', 'Tai_Le', 'Tai_Tham', 'Tai_Viet', 'Takri',
  'Tamil', 'Tangsa', 'Tangut', 'Telugu', 'Thaana', 'Thai', 'Tibetan', 'Tifinagh', 'Tirhuta', 'Toto', 'Ugaritic', 'Vai',
  'Vithkuqi', 'Wancho', 'Warang_Citi', 'Yezidi', 'Yi', 'Zanabazar_Square',
];

const unicodeTests = new Map();

function propertyTest(source) {
  try {
    const re = new RegExp(`^${source}$`, 'u');
    return (cp) => re.test(String.fromCodePoint(cp));
  } catch {
    return null;
  }
}

/** The membership test of the Unicode group Go names `name` (a category, a script or Any), or null. */
export function unicodeTest(name) {
  if (name === 'Any') return () => true;
  if (!unicodeTests.has(name)) {
    let test = null;
    if (name === 'C') test = propertyTest('[\\p{Cc}\\p{Cf}\\p{Co}\\p{Cs}]');
    else if (CATEGORIES.includes(name)) test = propertyTest(`\\p{${name}}`);
    else if (SCRIPTS.includes(name)) test = propertyTest(`\\p{Script=${name}}`);
    unicodeTests.set(name, test);
  }
  return unicodeTests.get(name);
}
