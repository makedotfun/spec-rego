// Unicode groups, case folding and character classes for L073-re2 (Go's regexp/syntax).
//
// A class is {items, negate, fold}: the union of its items, negated when `negate` holds. An item is
// {ranges, neg} (runes in the sorted disjoint ranges) or {group, neg} (runes of a Unicode group, tested
// through the host's own Unicode tables by a one-rune RegExp, so no table is copied here). Under fold,
// an item tests whether any rune of the input rune's fold orbit lies in the item's set, and the item's
// own negation applies after that (Go folds a group, then negates it); the class negation applies last.
//
// Fold orbits are Unicode simple case folding (Go's SimpleFold): the equivalence classes of the simple
// lowercase/uppercase/titlecase mappings. An orbit is walked from the rune itself through those
// mappings (the host's, single-rune results only), except the Turkic dotless i (U+0131), whose simple
// uppercase is I but which simple folding leaves alone. Twenty-two orbits hold a member no mapping of
// another member reaches (the Kelvin sign, the long s, Greek symbol variants, early Cyrillic forms):
// those orbits are tabled whole below, as Go's own fold tables hold them.

const MAX_RUNE = 0x10ffff;
const orbitCache = new Map();

const EXCEPTIONAL_ORBITS = [
  [0x4b, 0x6b, 0x212a], [0x53, 0x73, 0x17f], [0xc5, 0xe5, 0x212b], [0xdf, 0x1e9e],
  [0x345, 0x399, 0x3b9, 0x1fbe], [0x392, 0x3b2, 0x3d0], [0x395, 0x3b5, 0x3f5],
  [0x398, 0x3b8, 0x3d1, 0x3f4], [0x39a, 0x3ba, 0x3f0], [0x3a0, 0x3c0, 0x3d6],
  [0x3a1, 0x3c1, 0x3f1], [0x3a3, 0x3c2, 0x3c3], [0x3a6, 0x3c6, 0x3d5], [0x3a9, 0x3c9, 0x2126],
  [0x412, 0x432, 0x1c80], [0x414, 0x434, 0x1c81], [0x41e, 0x43e, 0x1c82], [0x421, 0x441, 0x1c83],
  [0x422, 0x442, 0x1c84, 0x1c85], [0x42a, 0x44a, 0x1c86], [0x462, 0x463, 0x1c87],
  [0x1e60, 0x1e61, 0x1e9b],
];
for (const orbit of EXCEPTIONAL_ORBITS) {
  const frozen = Object.freeze(orbit);
  for (const cp of orbit) orbitCache.set(cp, frozen);
}

const singleRune = (s) => {
  const cps = [...s];
  return cps.length === 1 ? cps[0].codePointAt(0) : -1;
};

/** The single-rune titlecase of `r` where it differs from its uppercase, else -1. */
function titleRune(r) {
  if (r === 0x01c6) return 0x01c5;
  if (r === 0x01c9) return 0x01c8;
  if (r === 0x01cc) return 0x01cb;
  if (r === 0x01f3) return 0x01f2;
  if (r >= 0x1f80 && r <= 0x1f87) return r + 8;
  if (r >= 0x1f90 && r <= 0x1f97) return r + 8;
  if (r >= 0x1fa0 && r <= 0x1fa7) return r + 8;
  if (r === 0x1fb3) return 0x1fbc;
  if (r === 0x1fc3) return 0x1fcc;
  if (r === 0x1ff3) return 0x1ffc;
  return -1;
}

/** The fold orbit of rune `cp`: itself and every rune simple folding identifies with it. */
export function foldOrbit(cp) {
  let orbit = orbitCache.get(cp);
  if (orbit !== undefined) return orbit;
  const set = new Set([cp]);
  const queue = [cp];
  while (queue.length > 0) {
    const r = queue.pop();
    const ch = String.fromCodePoint(r);
    const candidates = [singleRune(ch.toLowerCase()), titleRune(r)];
    if (r !== 0x0131) candidates.push(singleRune(ch.toUpperCase()));
    for (const m of candidates) {
      if (m >= 0 && !set.has(m)) {
        set.add(m);
        queue.push(m);
      }
    }
  }
  orbit = Object.freeze([...set]);
  for (const r of set) orbitCache.set(r, orbit);
  return orbit;
}

function inRanges(ranges, cp) {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cp < ranges[mid][0]) hi = mid - 1;
    else if (cp > ranges[mid][1]) lo = mid + 1;
    else return true;
  }
  return false;
}

function itemBase(item, cp) {
  if (item.group !== undefined) return item.group.test(String.fromCodePoint(cp));
  return inRanges(item.ranges, cp);
}

function itemMatches(item, cp, fold) {
  const base = fold ? foldOrbit(cp).some((r) => itemBase(item, r)) : itemBase(item, cp);
  return item.neg ? !base : base;
}

/** Whether rune `cp` is in class `cls` ({items, negate, fold}). */
export function classMatches(cls, cp) {
  const any = cls.items.some((item) => itemMatches(item, cp, cls.fold));
  return cls.negate ? !any : any;
}

/** A class of one rune range item, for literals and `.`. */
export function rangeClass(ranges, fold = false) {
  return { items: [{ ranges, neg: false }], negate: false, fold };
}

/** The class of Go's Perl class `\d`, `\s` or `\w` (ASCII), or its negation for the capital letter. */
export function perlClass(letter, fold) {
  const ranges = letter === 'd' || letter === 'D'
    ? [[0x30, 0x39]]
    : letter === 's' || letter === 'S'
      ? [[0x09, 0x0a], [0x0c, 0x0d], [0x20, 0x20]]
      : [[0x30, 0x39], [0x41, 0x5a], [0x5f, 0x5f], [0x61, 0x7a]];
  return { items: [{ ranges, neg: letter === 'D' || letter === 'S' || letter === 'W' }], negate: false, fold };
}

const POSIX = {
  alnum: [[0x30, 0x39], [0x41, 0x5a], [0x61, 0x7a]],
  alpha: [[0x41, 0x5a], [0x61, 0x7a]],
  ascii: [[0x00, 0x7f]],
  blank: [[0x09, 0x09], [0x20, 0x20]],
  cntrl: [[0x00, 0x1f], [0x7f, 0x7f]],
  digit: [[0x30, 0x39]],
  graph: [[0x21, 0x7e]],
  lower: [[0x61, 0x7a]],
  print: [[0x20, 0x7e]],
  punct: [[0x21, 0x2f], [0x3a, 0x40], [0x5b, 0x60], [0x7b, 0x7e]],
  space: [[0x09, 0x0d], [0x20, 0x20]],
  upper: [[0x41, 0x5a]],
  word: [[0x30, 0x39], [0x41, 0x5a], [0x5f, 0x5f], [0x61, 0x7a]],
  xdigit: [[0x30, 0x39], [0x41, 0x46], [0x61, 0x66]],
};

/** The ranges of the POSIX class `name` (Go's ASCII table), or undefined when the name is unknown. */
export function posixRanges(name) {
  return POSIX[name];
}

const CATEGORIES = {
  l: 'L', lu: 'Lu', ll: 'Ll', lt: 'Lt', lm: 'Lm', lo: 'Lo',
  m: 'M', mn: 'Mn', mc: 'Mc', me: 'Me',
  n: 'N', nd: 'Nd', nl: 'Nl', no: 'No',
  p: 'P', pc: 'Pc', pd: 'Pd', ps: 'Ps', pe: 'Pe', pi: 'Pi', pf: 'Pf', po: 'Po',
  s: 'S', sm: 'Sm', sc: 'Sc', sk: 'Sk', so: 'So',
  z: 'Z', zs: 'Zs', zl: 'Zl', zp: 'Zp',
  c: 'C', cc: 'Cc', cf: 'Cf', cs: 'Cs', co: 'Co', cn: 'Cn',
  letter: 'L', uppercaseletter: 'Lu', lowercaseletter: 'Ll', titlecaseletter: 'Lt',
  modifierletter: 'Lm', otherletter: 'Lo', mark: 'M', combiningmark: 'M', nonspacingmark: 'Mn',
  spacingmark: 'Mc', enclosingmark: 'Me', number: 'N', decimalnumber: 'Nd', digit: 'Nd',
  letternumber: 'Nl', othernumber: 'No', punctuation: 'P', punct: 'P', connectorpunctuation: 'Pc',
  dashpunctuation: 'Pd', openpunctuation: 'Ps', closepunctuation: 'Pe',
  initialpunctuation: 'Pi', finalpunctuation: 'Pf', otherpunctuation: 'Po',
  symbol: 'S', mathsymbol: 'Sm', currencysymbol: 'Sc', modifiersymbol: 'Sk',
  othersymbol: 'So', separator: 'Z', spaceseparator: 'Zs', lineseparator: 'Zl',
  paragraphseparator: 'Zp', other: 'C', control: 'Cc', cntrl: 'Cc', format: 'Cf', surrogate: 'Cs',
  privateuse: 'Co', unassigned: 'Cn',
};

const SCRIPTS = [
  'Adlam', 'Ahom', 'Anatolian_Hieroglyphs', 'Arabic', 'Armenian', 'Avestan', 'Balinese', 'Bamum',
  'Bassa_Vah', 'Batak', 'Bengali', 'Beria_Erfe', 'Bhaiksuki', 'Bopomofo', 'Brahmi', 'Braille', 'Buginese', 'Buhid',
  'Canadian_Aboriginal', 'Carian', 'Caucasian_Albanian', 'Chakma', 'Cham', 'Cherokee', 'Chorasmian',
  'Common', 'Coptic', 'Cuneiform', 'Cypriot', 'Cypro_Minoan', 'Cyrillic', 'Deseret', 'Devanagari',
  'Dives_Akuru', 'Dogra', 'Duployan', 'Egyptian_Hieroglyphs', 'Elbasan', 'Elymaic', 'Ethiopic',
  'Garay', 'Georgian', 'Glagolitic', 'Gothic', 'Grantha', 'Greek', 'Gujarati', 'Gunjala_Gondi',
  'Gurung_Khema', 'Gurmukhi', 'Han', 'Hangul', 'Hanifi_Rohingya', 'Hanunoo', 'Hatran', 'Hebrew',
  'Hiragana', 'Imperial_Aramaic', 'Inherited', 'Inscriptional_Pahlavi', 'Inscriptional_Parthian',
  'Javanese', 'Kaithi', 'Kannada', 'Katakana', 'Kawi', 'Kayah_Li', 'Kharoshthi', 'Khitan_Small_Script', 'Khmer', 'Khojki',
  'Khudawadi', 'Kirat_Rai', 'Lao', 'Latin', 'Lepcha', 'Limbu', 'Linear_A', 'Linear_B', 'Lisu',
  'Lycian', 'Lydian', 'Mahajani', 'Makasar', 'Malayalam', 'Mandaic', 'Manichaean', 'Marchen',
  'Masaram_Gondi', 'Medefaidrin', 'Meetei_Mayek', 'Mende_Kikakui', 'Meroitic_Cursive',
  'Meroitic_Hieroglyphs', 'Miao', 'Modi', 'Mongolian', 'Mro', 'Multani', 'Myanmar', 'Nabataean',
  'Nag_Mundari', 'Nandinagari', 'New_Tai_Lue', 'Newa', 'Nko', 'Nushu', 'Nyiakeng_Puachue_Hmong', 'Ogham', 'Ol_Chiki',
  'Ol_Onal', 'Old_Hungarian', 'Old_Italic', 'Old_Permic', 'Old_Persian', 'Old_Sogdian', 'Old_South_Arabian',
  'Old_Turkic', 'Old_Uyghur', 'Oriya', 'Osage', 'Osmanya', 'Palmyrene', 'Pau_Cin_Hau',
  'Phags_Pa', 'Phoenician', 'Psalter_Pahlavi', 'Rejang', 'Runic', 'Samaritan', 'Saurashtra',
  'Sharada', 'Shavian', 'Siddham', 'Sidetic', 'SignWriting', 'Sinhala', 'Sogdian', 'Sora_Sompeng', 'Soyombo',
  'Sundanese', 'Sunuwar', 'Syloti_Nagri', 'Syriac', 'Tagalog', 'Tagbanwa', 'Tai_Le', 'Tai_Tham',
  'Tai_Viet', 'Tai_Yo', 'Takri', 'Tamil', 'Tangsa', 'Tangut', 'Telugu', 'Thaana', 'Thai', 'Tibetan', 'Tifinagh',
  'Tirhuta', 'Todhri', 'Tolong_Siki', 'Toto', 'Tulu_Tigalari', 'Ugaritic', 'Vai', 'Vithkuqi', 'Wancho',
  'Warang_Citi', 'Yezidi', 'Yi', 'Zanabazar_Square',
];

const normalize = (name) => name.replace(/[ _-]/g, '').toLowerCase();
const scriptByNorm = new Map(SCRIPTS.map((s) => [normalize(s), s]));
const groupCache = new Map();

/**
 * The Unicode group of Go's name `name` (a category, a script, Any or Assigned), as a class item
 * {group} or {ranges} for Any, or undefined when Go knows no such group. Go's lookup ignores case,
 * spaces and underscores in the name.
 */
export function unicodeGroup(name) {
  const norm = normalize(name);
  if (groupCache.has(norm)) return groupCache.get(norm);
  let item;
  if (norm === 'any') {
    item = { ranges: [[0, MAX_RUNE]] };
  } else if (norm === 'ascii') {
    item = { ranges: [[0, 0x7f]] };
  } else if (norm === 'lc' || norm === 'casedletter') {
    item = { group: new RegExp('^[\\p{Lu}\\p{Ll}\\p{Lt}]$', 'u') };
  } else if (norm === 'assigned') {
    item = { group: new RegExp('^\\P{Cn}$', 'u') };
  } else if (CATEGORIES[norm] !== undefined) {
    item = { group: new RegExp(`^\\p{${CATEGORIES[norm]}}$`, 'u') };
  } else if (scriptByNorm.has(norm)) {
    try {
      item = { group: new RegExp(`^\\p{Script=${scriptByNorm.get(norm)}}$`, 'u') };
    } catch {
      item = undefined;
    }
  }
  groupCache.set(norm, item);
  return item;
}
