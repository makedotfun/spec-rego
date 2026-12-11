// Go's nesting height and repeat-size accounting for L073-re2's parser (parse.js), computed
// bottom-up as each AST node is made. The height is Go's Regexp.height of the parsed tree: a leaf
// is 1 and every other node is one more than its tallest child, with Go's parser collapses
// applied — nested concatenations and alternations flatten, adjacent literals of one fold merge
// into one literal, an alternation of single-rune literals and classes is a class, and an
// alternation of empty branches is empty. Flattened children are summarized as counts and extrema
// rather than element lists, so a tree nested tens of thousands deep stays linear. The repeat
// size of a node is the tallest repeat product beneath it (a repetition's count times its body's
// size, a concatenation's or alternation's tallest child), as Go's Simplify measures it.

export function repeatSizeOf(op, n, subs) {
  if (op === 'capture' || op === 'star' || op === 'plus' || op === 'quest') return subs[0].rsize;
  if (op === 'concat' || op === 'alt') return Math.max(1, ...subs.map((s) => s.rsize));
  if (op === 'repeat') {
    // An unbounded repeat simplifies to a star or plus of its body (x{2,} to xx+), so its count
    // for size is the copies Simplify writes: max when bounded, else min but at least one.
    const count = n.max >= 0 ? n.max : Math.max(n.min, 1);
    return count * subs[0].rsize;
  }
  return 1;
}

// Height summaries of flattened concatenations/alternations, kept as counts and extrema rather
// than element lists so a tree nested tens of thousands deep stays linear.
function litElement(s) {
  return { op: 'lit', h: 1, litRunes: s.litRunes, litFold: s.litFold, singleRune: s.singleRune };
}

function concatInfo(subs) {
  let count = 0;
  let maxH = 0;
  let first = null;
  let last = null;
  const append = (e) => {
    if (last !== null && last.op === 'lit' && e.op === 'lit' && last.litFold === e.litFold) {
      last = { ...last, litRunes: last.litRunes + e.litRunes, singleRune: last.litRunes + e.litRunes === 1 };
      if (count === 1) first = last;
      return;
    }
    count += 1;
    maxH = Math.max(maxH, e.h);
    if (first === null) first = e;
    last = e;
  };
  for (const s of subs) {
    if (s.op !== 'concat') {
      append(s.op === 'lit' ? litElement(s) : s);
      continue;
    }
    const sum = s.sum;
    if (sum.count === 1) {
      append(sum.first);
      continue;
    }
    const merges = last !== null && last.op === 'lit' && sum.first.op === 'lit' && last.litFold === sum.first.litFold;
    if (merges) {
      const runes = last.litRunes + sum.first.litRunes;
      last = { ...last, litRunes: runes, singleRune: runes === 1 };
      count += sum.count - 1;
      if (count === 1) first = last;
      else last = sum.last;
    } else {
      if (first === null) first = sum.first;
      count += sum.count;
      last = sum.last;
    }
    maxH = Math.max(maxH, sum.maxH);
  }
  const sum = { count, maxH, first, last };
  if (count === 1) return { h: first.h, singleRune: first.singleRune, classLike: first.classLike, empty: first.empty, sum };
  return { h: maxH + 1, sum };
}

function altInfo(subs) {
  let count = 0;
  let maxH = 0;
  let allClass = true;
  let allEmpty = true;
  let sole = null;
  for (const s of subs) {
    if (s.op === 'alt') {
      count += s.sum.count;
      maxH = Math.max(maxH, s.sum.maxH);
      allClass = allClass && s.sum.allClass;
      allEmpty = allEmpty && s.sum.allEmpty;
      if (count === 1) sole = s.sum.sole;
      continue;
    }
    count += 1;
    maxH = Math.max(maxH, s.h);
    allClass = allClass && (s.classLike === true || s.singleRune === true);
    allEmpty = allEmpty && s.empty === true;
    if (count === 1) sole = s;
  }
  const sum = { count, maxH, allClass, allEmpty, sole };
  if (count === 1) return { h: sole.h, singleRune: sole.singleRune, classLike: sole.classLike, empty: sole.empty, sum };
  if (allEmpty) return { h: 1, empty: true, sum };
  if (allClass) return { h: 1, classLike: true, sum };
  return { h: maxH + 1, sum };
}

export function heightInfo(op, n, subs) {
  switch (op) {
    case 'empty':
      return { h: 1, empty: true };
    case 'lit':
      return { h: 1, singleRune: n.runes.length === 1, litRunes: n.runes.length, litFold: n.fold, empty: n.runes.length === 0 };
    case 'class':
      return { h: 1, classLike: true };
    case 'assert':
      return { h: 1 };
    case 'concat':
      return concatInfo(subs);
    case 'alt':
      return altInfo(subs);
    default:
      return { h: subs[0].h + 1 };
  }
}

