// L091-time-layout: time.parse_ns, time.format. Its row is in DESIGN.md "Leaves".
//
// Both take a layout as Go's time package writes one: the reference time Mon Jan 2 15:04:05 MST 2006 spelled the
// way the time is to be read or written (time-layout/chunks.js). A layout may be given by the name of one of Go's
// constants below, and time.format's is RFC3339Nano when it has none or an empty one.
//
// time.parse_ns(layout, text) reads the text as Go's time.Parse does (time-layout/parse.js) and answers its
// nanoseconds since 1970, which must fit 64 bits. time.format(ns) or time.format([ns, zone, layout]) writes a time
// (time-layout/format.js); the zone is `UTC`, the empty string or `Local`, all UTC here. What is wrong with the
// operand is told in this order: its type, the number's, the zone's, an unknown zone, the layout's, a number that
// is not whole or past 64 bits.

import { num, toBigInt } from '../core/number.js';
import { builtinError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isString } from '../core/value.js';
import { formatTime } from './time-layout/format.js';
import { parseTime } from './time-layout/parse.js';
import { Fault, quoted } from './time-layout/read.js';

const PARSE = 'time.parse_ns';
const FORMAT = 'time.format';
const LIMIT = 2n ** 63n;
const ZONES = ['UTC', '', 'Local'];
const NAMED = new Map([
  ['ANSIC', 'Mon Jan _2 15:04:05 2006'],
  ['UnixDate', 'Mon Jan _2 15:04:05 MST 2006'],
  ['RubyDate', 'Mon Jan 02 15:04:05 -0700 2006'],
  ['RFC822', '02 Jan 06 15:04 MST'],
  ['RFC822Z', '02 Jan 06 15:04 -0700'],
  ['RFC850', 'Monday, 02-Jan-06 15:04:05 MST'],
  ['RFC1123', 'Mon, 02 Jan 2006 15:04:05 MST'],
  ['RFC1123Z', 'Mon, 02 Jan 2006 15:04:05 -0700'],
  ['RFC3339', '2006-01-02T15:04:05Z07:00'],
  ['RFC3339Nano', '2006-01-02T15:04:05.999999999Z07:00'],
]);

const layoutOf = (name) => NAMED.get(name) ?? name;
const inRange = (ns) => ns >= -LIMIT && ns < LIMIT;

// The text as a byte string: one character a byte of its UTF-8.
function bytesOf(text) {
  let out = '';
  for (const c of text) {
    const code = c.codePointAt(0);
    if (code < 0x80) out += c;
    else if (code < 0x800) out += String.fromCharCode(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) out += String.fromCharCode(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    else out += String.fromCharCode(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
  }
  return out;
}

function parseNs([layout, text]) {
  operandOf(PARSE, 1, layout, 'string');
  const bytes = bytesOf(operandOf(PARSE, 2, text, 'string'));
  let ns;
  try {
    ns = parseTime(bytesOf(layoutOf(layout)), bytes);
  } catch (e) {
    if (e instanceof Fault) throw builtinError(PARSE, `parsing time ${quoted(bytes)}${e.text}`);
    throw e;
  }
  if (!inRange(ns)) throw builtinError(PARSE, 'time outside of valid range');
  return num(String(ns));
}

function format([value]) {
  const items = isArray(value) ? value : [value];
  if (items.length === 0 || !(isArray(value) || isNumber(value))) throw operandTypeError(FORMAT, 1, value, 'either number (ns) or [number (ns), string (tz)]');
  const [stamp, zone, layout] = items;
  if (!isNumber(stamp)) throw operandTypeError(FORMAT, 1, stamp, 'number');
  if (zone !== undefined && !isString(zone)) throw operandTypeError(FORMAT, 1, zone, 'string');
  if (zone !== undefined && !ZONES.includes(zone)) throw builtinError(FORMAT, `unknown time zone ${zone}`);
  if (layout !== undefined && !isString(layout)) throw operandTypeError(FORMAT, 1, layout, 'string');
  const ns = toBigInt(stamp);
  if (ns === null || !inRange(ns)) throw builtinError(FORMAT, 'timestamp too big');
  return formatTime(ns, layoutOf(layout || 'RFC3339Nano'));
}

defineBuiltin(PARSE, { fn: parseNs });
defineBuiltin(FORMAT, { fn: format });
