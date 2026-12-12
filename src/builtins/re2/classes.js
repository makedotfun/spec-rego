// Character predicates for the RE2 engine: ranges, Go's Perl and POSIX classes, Unicode classes and simple case
// folding. A predicate takes a code point (a lone surrogate already read as U+FFFD) and answers whether it matches.

const MAX_CP = 0x10ffff;

/** A predicate matching the code points in `ranges`, a list of [lo, hi] pairs. */
export function rangesPred(ranges) {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  return (cp) => sorted.some(([lo, hi]) => cp >= lo && cp <= hi);
}

export const notPred = (pred) => (cp) => !pred(cp);
export const anyPred = (preds) => (cp) => preds.some((p) => p(cp));

const FOLD_SPECIAL = new Map([
  [0x212a, [0x4b, 0x6b]], [0x4b, [0x212a]], [0x6b, [0x212a]],
  [0x17f, [0x53, 0x73]], [0x53, [0x17f]], [0x73, [0x17f]],
  [0x212b, [0xc5, 0xe5]], [0xc5, [0x212b]], [0xe5, [0x212b]],
  [0x3c2, [0x3a3, 0x3c3]], [0x3a3, [0x3c2]], [0x3c3, [0x3c2]],
]);

function foldVariants(cp) {
  const ch = String.fromCodePoint(cp);
  const out = new Set([cp, ...(FOLD_SPECIAL.get(cp) ?? [])]);
  for (const v of [ch.toLowerCase(), ch.toUpperCase()]) {
    const chars = [...v];
    if (chars.length === 1) out.add(chars[0].codePointAt(0));
  }
  for (const v of [...out]) {
    const s = String.fromCodePoint(v);
    for (const w of [s.toLowerCase(), s.toUpperCase()]) {
      const chars = [...w];
      if (chars.length === 1) out.add(chars[0].codePointAt(0));
    }
  }
  return out;
}

/** `pred` closed under simple case folding, as Go's (?i) closes a character class. */
export function foldPred(pred) {
  return (cp) => {
    if (pred(cp)) return true;
    for (const v of foldVariants(cp)) if (v !== cp && pred(v)) return true;
    return false;
  };
}

/** The predicate of one literal code point, folded when `fold`. */
export function literalPred(cp, fold) {
  const base = (x) => x === cp;
  return fold ? foldPred(base) : base;
}

/** The predicate of `.`: any code point but newline, or any at all when `all`. */
export function dotPred(all) {
  return all ? (cp) => cp <= MAX_CP : (cp) => cp !== 0x0a;
}

const PERL = {
  d: [[0x30, 0x39]],
  s: [[0x09, 0x0a], [0x0c, 0x0d], [0x20, 0x20]],
  w: [[0x30, 0x39], [0x41, 0x5a], [0x5f, 0x5f], [0x61, 0x7a]],
};

/** Go's Perl classes \d \D \s \S \w \W (ASCII definitions), or null for another letter. */
export function perlPred(letter) {
  const lower = letter.toLowerCase();
  if (!Object.hasOwn(PERL, lower)) return null;
  const pred = rangesPred(PERL[lower]);
  return letter === lower ? pred : notPred(pred);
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

/** The ranges of the ASCII POSIX class `name`, or null when Go has no such class. */
export function posixRanges(name) {
  return Object.hasOwn(POSIX, name) ? POSIX[name] : null;
}

const CATEGORIES = new Set((
  'C Cc Cf Cn Co Cs L Ll Lm Lo Lt Lu M Mc Me Mn N Nd Nl No P Pc Pd Pe Pf Pi Po Ps S Sc Sk Sm So Z Zl Zp Zs'
).split(' '));

// Names JavaScript's Unicode property escapes accept but Go's \p does not (long category names and binary
// properties); a Go script name is otherwise handed to the host engine's Unicode tables.
const NOT_GO = new Set((
  'Letter Mark Number Punctuation Symbol Separator Other Alphabetic White_Space Uppercase Lowercase Any Assigned ' +
  'ASCII ASCII_Hex_Digit Hex_Digit Bidi_Control Case_Ignorable Cased Changes_When_Casefolded ' +
  'Changes_When_Lowercased Changes_When_Titlecased Changes_When_Uppercased Dash Default_Ignorable_Code_Point ' +
  'Deprecated Diacritic Emoji Emoji_Component Emoji_Modifier Emoji_Modifier_Base Emoji_Presentation Extender ' +
  'Grapheme_Base Grapheme_Extend ID_Continue ID_Start Ideographic IDS_Binary_Operator IDS_Trinary_Operator ' +
  'Join_Control Logical_Order_Exception Math Noncharacter_Code_Point Pattern_Syntax Pattern_White_Space ' +
  'Quotation_Mark Radical Regional_Indicator Sentence_Terminal Soft_Dotted Terminal_Punctuation Unified_Ideograph ' +
  'Variation_Selector'
).split(' '));

const unicodeCache = new Map();

/** The predicate of \p{name} (or \P{name} when `negated`), or null when Go has no such Unicode group. */
export function unicodePred(name, negated) {
  if (!/^[A-Za-z_]+$/.test(name) || NOT_GO.has(name)) return null;
  if (name.length <= 2 && !CATEGORIES.has(name)) return null;
  const key = negated ? `^${name}` : name;
  let pred = unicodeCache.get(key);
  if (pred === undefined) {
    let re = null;
    for (const form of [name, `Script=${name}`, `gc=${name}`]) {
      try {
        re = new RegExp(`^\\p{${form}}$`, 'u');
        break;
      } catch { /* not a group under this form */ }
    }
    if (re === null) return null;
    pred = negated ? (cp) => !re.test(String.fromCodePoint(cp)) : (cp) => re.test(String.fromCodePoint(cp));
    unicodeCache.set(key, pred);
  }
  return pred;
}

/** Whether `cp` is an ASCII word character, Go's \b and \w alphabet. */
export const isWordCp = (cp) => cp !== undefined
  && ((cp >= 0x30 && cp <= 0x39) || (cp >= 0x41 && cp <= 0x5a) || cp === 0x5f || (cp >= 0x61 && cp <= 0x7a));

/** `ranges` closed under ASCII case folding and the special fold orbits, for language intersection. */
export function foldRanges(ranges) {
  const out = [...ranges];
  const inside = (cp) => ranges.some(([lo, hi]) => cp >= lo && cp <= hi);
  for (const [lo, hi] of ranges) {
    const upLo = Math.max(lo, 0x41);
    const upHi = Math.min(hi, 0x5a);
    if (upLo <= upHi) out.push([upLo + 32, upHi + 32]);
    const loLo = Math.max(lo, 0x61);
    const loHi = Math.min(hi, 0x7a);
    if (loLo <= loHi) out.push([loLo - 32, loHi - 32]);
  }
  for (const [cp, variants] of FOLD_SPECIAL) {
    if (inside(cp)) for (const v of variants) out.push([v, v]);
    for (const v of variants) if (inside(v)) out.push([cp, cp]);
  }
  return out;
}

/** The ranges and negation of a Perl class letter, or null for another letter. */
export function perlTerms(letter) {
  const lower = letter.toLowerCase();
  if (!Object.hasOwn(PERL, lower)) return null;
  return { ranges: PERL[lower], negated: letter !== lower };
}
