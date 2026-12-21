// L091-time-layout: how time.Parse reads a numeric offset and the name of a time zone. A name never moves the
// time: `UTC` says the time is in UTC whatever offset stands beside it, and any other name is only stepped over.

import { BAD, Fault, twoDigits } from './read.js';

const WHAT = ['hour', 'minute', 'second'];
const TOP = [24, 60, 60];

// The two-digit numbers of an offset, zero from the first that is no number on, and whether one was no number.
function numbersOf(fields) {
  const numbers = [0, 0, 0];
  for (const [at, field] of fields.entries()) {
    const pair = twoDigits(field, true);
    if (pair === BAD) return { numbers, failed: true };
    numbers[at] = pair[0];
  }
  return { numbers, failed: false };
}

/** Reads an offset written as the element says; the last number past its range is told before a wrong shape. */
export function readOffset(t, s, { zulu, colons, parts }) {
  if (zulu && s[0] === 'Z') {
    t.utc = true;
    return s.slice(1);
  }
  const step = colons ? 3 : 2;
  const width = 1 + step * parts - (colons ? 1 : 0);
  if (s.length < width) return BAD;
  const fields = [];
  for (let k = 0; k < parts; k += 1) {
    if (colons && k > 0 && s[step * k] !== ':') return BAD;
    fields.push(s.slice(1 + step * k, 3 + step * k));
  }
  const { numbers, failed } = numbersOf(fields);
  const wrong = [2, 1, 0].find((at) => numbers[at] > TOP[at]);
  if (wrong !== undefined) throw new Fault(`: time zone offset ${WHAT[wrong]} out of range`);
  if (failed || (s[0] !== '+' && s[0] !== '-')) return BAD;
  t.offset = (s[0] === '-' ? -1 : 1) * ((numbers[0] * 60 + numbers[1]) * 60 + numbers[2]);
  return s.slice(width);
}

// The length of a sign and an hour up to 23 at the start of `s`, or 0.
function signedHour(s) {
  const found = /^[+-]([0-9]+)/.exec(s);
  return found !== null && Number(found[1]) <= 23 ? found[0].length : 0;
}

// The length of the zone name `s` starts with, or 0: GMT and an hour, a signed hour, or three to five capitals,
// four or five of them ending in T.
function nameLength(s) {
  if (s.length < 3) return 0;
  if (/^(?:ChST|MeST)/.test(s)) return 4;
  if (s.startsWith('GMT')) return 3 + signedHour(s.slice(3));
  if (s[0] === '+' || s[0] === '-') return signedHour(s);
  const capitals = /^[A-Z]{0,6}/.exec(s)[0].length;
  if (capitals === 3) return 3;
  if (capitals === 4) return s[3] === 'T' || s.startsWith('WITA') ? 4 : 0;
  return capitals === 5 && s[4] === 'T' ? 5 : 0;
}

/** Reads the name of a time zone. */
export function readZone(t, s) {
  if (s.startsWith('UTC')) {
    t.utc = true;
    return s.slice(3);
  }
  const length = nameLength(s);
  return length === 0 ? BAD : s.slice(length);
}
