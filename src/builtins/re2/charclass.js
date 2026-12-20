// L073-re2: [...] character classes, Go's regexp rules (DESIGN.md "Leaves").
//
// An element is one code point, a range of two, a Perl class (\d), a POSIX class ([:alpha:],
// [:^alpha:]) or a Unicode class (\p{Greek}); the class is their union, negated whole by a leading
// ^. A ] first (after the ^ when there is one) is a literal ], a - first or last is a literal -, and
// a [ that does not open a POSIX class is a literal [. There is no nesting and no set operation:
// [a-z&&[^b]] is the class of a-z, &, ^ and b, as Go reads it. A range whose end is a class, or
// whose ends are out of order, is Go's "invalid character class range" naming the range as written.

import { addPosix, classTest, isPosixName, newClass } from './classes.js';
import { ERR, syntaxError } from './errors.js';
import { parseEscape } from './escapes.js';

/** One class element: {cp} for a single code point, {add} for a class element. */
function parseElement(sc) {
  if (sc.startsWith('[:')) {
    const close = sc.src.indexOf(':]', sc.pos + 2);
    if (close >= 0) {
      const inner = sc.src.slice(sc.pos + 2, close);
      const negated = inner.startsWith('^');
      const name = negated ? inner.slice(1) : inner;
      const written = sc.src.slice(sc.pos, close + 2);
      if (!isPosixName(name)) throw syntaxError(ERR.charRange, written);
      sc.pos = close + 2;
      return { add: (cls) => addPosix(cls, name, negated) };
    }
  }
  if (sc.peekChar() === '\\') {
    const esc = parseEscape(sc, true);
    if (esc.kind === 'cp') return { cp: esc.cp };
    const held = newClass(false);
    esc.add(held);
    return {
      add: (cls) => {
        cls.ranges.push(...held.ranges);
        cls.preds.push(...held.preds);
      },
    };
  }
  return { cp: sc.next() };
}

function addElement(cls, elem) {
  if (elem.cp !== undefined) cls.ranges.push([elem.cp, elem.cp]);
  else elem.add(cls);
}

/** Whether a range dash stands at the cursor: a - with something other than ] after it. */
function rangeAhead(sc) {
  return sc.peekChar() === '-' && sc.pos + 1 < sc.src.length && sc.src[sc.pos + 1] !== ']';
}

/** A [...] class at the cursor, as a code-point test; `fold` is flag i at this point. */
export function parseCharClass(sc, fold) {
  const start = sc.pos;
  sc.next();
  const cls = newClass(sc.eat('^'));
  let first = true;
  for (;;) {
    if (sc.eof) throw syntaxError(ERR.missingBracket, sc.src.slice(start));
    if (!first && sc.eat(']')) break;
    const elemStart = sc.pos;
    const elem = parseElement(sc);
    first = false;
    if (!rangeAhead(sc)) {
      addElement(cls, elem);
      continue;
    }
    sc.next();
    const hi = parseElement(sc);
    if (elem.cp === undefined || hi.cp === undefined || elem.cp > hi.cp) {
      throw syntaxError(ERR.charRange, sc.src.slice(elemStart, sc.pos));
    }
    cls.ranges.push([elem.cp, hi.cp]);
  }
  return classTest(cls, fold);
}
