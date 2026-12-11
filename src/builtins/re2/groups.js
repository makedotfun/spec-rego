// Unicode groups, case folding and character classes for L073-re2 (Go's regexp/syntax).
//
// A class is {items, negate, fold}: the union of its items, negated when `negate` holds. An item is
// {ranges, neg} (runes in the sorted disjoint ranges) or {group, neg} (runes of a Unicode group, tested
// through the host's own Unicode tables by a one-rune RegExp, so no table is copied here). Under fold,
// an item tests whether any rune of the input rune's fold orbit lies in the item's set, and the item's
// own negation applies after that (Go folds a group, then negates it); the class negation applies last.
//
// Fold orbits are Unicode simple case folding (Go's SimpleFold): the equivalence classes of the simple
// lowercase/uppercase mappings, built once from the host's case mappings, except the Turkic dotless i
// (U+0131), whose simple uppercase is I but which simple folding leaves alone.

const MAX_RUNE = 0x10ffff;
let orbits = null;

function buildOrbits() {
  const parent = new Map();
  const find = (x) => {
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root);
    let y = x;
    while (parent.get(y) !== root) {
      const next = parent.get(y);
      parent.set(y, root);
      y = next;
    }
    return root;
  };
  const union = (a, b) => {
    if (!parent.has(a)) parent.set(a, a);
    if (!parent.has(b)) parent.set(b, b);
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  const single = (s) => {
    const cps = [...s];
    return cps.length === 1 ? cps[0].codePointAt(0) : -1;
  };
  for (let cp = 0; cp <= MAX_RUNE; cp++) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue;
    const ch = String.fromCodePoint(cp);
    const lo = single(ch.toLowerCase());
    if (lo >= 0 && lo !== cp) union(cp, lo);
    if (cp !== 0x0131) {
      const up = single(ch.toUpperCase());
      if (up >= 0 && up !== cp) union(cp, up);
    }
  }
  const byRoot = new Map();
  for (const cp of parent.keys()) {
    const root = find(cp);
    if (!byRoot.has(root)) byRoot.set(root, []);
    byRoot.get(root).push(cp);
  }
  orbits = new Map();
  for (const members of byRoot.values()) {
    if (members.length < 2) continue;
    const frozen = Object.freeze(members);
    for (const cp of members) orbits.set(cp, frozen);
  }
}

/** The fold orbit of rune `cp`: itself and every rune simple folding identifies with it. */
export function foldOrbit(cp) {
  if (orbits === null) buildOrbits();
  return orbits.get(cp) ?? [cp];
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
