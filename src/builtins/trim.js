// L057-trim: trim, trim_left, trim_right, trim_prefix, trim_suffix and trim_space. Its row is in DESIGN.md
// "Leaves".
//
// OPA's trim builtins (topdown/builtins.go) are Go's strings.Trim, TrimLeft, TrimRight, TrimPrefix, TrimSuffix
// and TrimSpace: the first three cut every leading and/or trailing code point that the cutset holds (the cutset
// is a set of code points, not a prefix), the next two cut one exact prefix or suffix when it stands there, and
// trim_space cuts the code points Go's unicode.IsSpace holds: the White_Space property, listed below.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

// Go's unicode.IsSpace: '\t', '\n', '\v', '\f', '\r', ' ', U+0085, U+00A0 and the rest of White_Space.
const SPACE = new Set([
  0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0x85, 0xa0, 0x1680,
  0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007,
  0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
]);

function strings(name, args) {
  return args.map((value, i) => operandOf(name, i + 1, value, 'string'));
}

// The string with its leading (left) and/or trailing (right) code points that `cut` holds removed.
function cutEnds(text, cut, left, right) {
  const points = [...text];
  let start = 0;
  let end = points.length;
  while (left && start < end && cut(points[start])) start += 1;
  while (right && end > start && cut(points[end - 1])) end -= 1;
  return points.slice(start, end).join('');
}

function trimmer(name, left, right) {
  return (args) => {
    const [text, cutset] = strings(name, args);
    const cut = new Set(cutset);
    return cutEnds(text, (point) => cut.has(point), left, right);
  };
}

defineBuiltin('trim', { fn: trimmer('trim', true, true) });
defineBuiltin('trim_left', { fn: trimmer('trim_left', true, false) });
defineBuiltin('trim_right', { fn: trimmer('trim_right', false, true) });
defineBuiltin('trim_prefix', {
  fn: (args) => {
    const [text, prefix] = strings('trim_prefix', args);
    return text.startsWith(prefix) ? text.slice(prefix.length) : text;
  },
});
defineBuiltin('trim_suffix', {
  fn: (args) => {
    const [text, suffix] = strings('trim_suffix', args);
    return suffix !== '' && text.endsWith(suffix) ? text.slice(0, -suffix.length) : text;
  },
});
defineBuiltin('trim_space', {
  fn: (args) => {
    const [text] = strings('trim_space', args);
    return cutEnds(text, (point) => SPACE.has(point.codePointAt(0)), true, true);
  },
});
