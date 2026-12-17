// L091-time-layout: Go time.Parse (time/format.go parse) for a layout and value, reduced
// to the parsed UTC nanosecond instant and offset. Error messages are Go's ParseError text.

import { daysFromCivil } from '../time-rfc3339.js';
import { HANDLERS } from './parse-fields.js';
import { atoi, nextStdChunk, quoteGo, skipValue } from './layout.js';

function parseError(alayout, avalue, layoutElem, valueElem, message) {
  if (message === '') {
    return `parsing time ${quoteGo(avalue)} as ${quoteGo(alayout)}: cannot parse ${quoteGo(valueElem)} as ${quoteGo(layoutElem)}`;
  }
  return `parsing time ${quoteGo(avalue)}${message}`;
}

function isLeap(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysBefore(month) {
  const adj = month >= 3 ? -2 : 0;
  return Math.floor((214 * month - 211) / 7) + adj;
}

function daysIn(month, year) {
  if (month === 2) return isLeap(year) ? 29 : 28;
  return 30 + ((month + (month >> 3)) & 1);
}

function normalizeYday(st, alayout, avalue) {
  let { month, day } = st;
  let yday = st.yday;
  if (yday >= 0) {
    let d = 0;
    let m = 0;
    if (isLeap(st.year)) {
      if (yday === 31 + 29) {
        m = 2;
        d = 29;
      } else if (yday > 31 + 29) yday -= 1;
    }
    if (yday < 1 || yday > 365) {
      return { error: parseError(alayout, avalue, '', st.value, ': day-of-year out of range') };
    }
    if (m === 0) {
      m = Math.floor((yday - 1) / 31) + 1;
      if (daysBefore(m + 1) < yday) m += 1;
      d = yday - daysBefore(m);
    }
    if (month >= 0 && month !== m) {
      return { error: parseError(alayout, avalue, '', st.value, ': day-of-year does not match month') };
    }
    month = m;
    if (day >= 0 && day !== d) {
      return { error: parseError(alayout, avalue, '', st.value, ': day-of-year does not match day') };
    }
    day = d;
  } else {
    if (month < 0) month = 1;
    if (day < 0) day = 1;
  }
  if (day < 1 || day > daysIn(month, st.year)) {
    return { error: parseError(alayout, avalue, '', st.value, ': day out of range') };
  }
  return { month, day };
}

function zoneSeconds(st) {
  if (st.zSet) return 0;
  if (st.zoneOffset !== -1) return st.zoneOffset;
  if (st.zoneName !== '') {
    if (st.zoneName.startsWith('GMT') && st.zoneName.length > 3) {
      const r = atoi(st.zoneName.slice(3));
      return (r.err ? 0 : r.val) * 3600;
    }
    return 0;
  }
  return 0;
}

/** parseLayout(layout, value): { ns } or { error: Go ParseError text } or { undefined: true }? */
export function parseLayout(layout, value) {
  const alayout = layout;
  const avalue = value;
  const st = {
    layout,
    value,
    year: 0,
    month: -1,
    day: -1,
    yday: -1,
    hour: 0,
    min: 0,
    sec: 0,
    nsec: 0,
    zSet: false,
    zoneOffset: -1,
    zoneName: '',
    amSet: false,
    pmSet: false,
    err: false,
    rangeErr: '',
  };
  for (;;) {
    const tok = nextStdChunk(st.layout);
    const stdstr = st.layout.slice(tok.prefix.length, st.layout.length - tok.suffix.length);
    const skipped = skipValue(st.value, tok.prefix);
    st.value = skipped.value;
    if (skipped.err) {
      return { error: parseError(alayout, avalue, tok.prefix, st.value, '') };
    }
    if (tok.code === null) {
      if (st.value.length !== 0) {
        return { error: parseError(alayout, avalue, '', st.value, `: extra text: ${quoteGo(st.value)}`) };
      }
      break;
    }
    st.layout = tok.suffix;
    const hold = st.value;
    st.err = false;
    st.rangeErr = '';
    HANDLERS[tok.code](st, tok.code, tok);
    if (st.rangeErr !== '') {
      return { error: parseError(alayout, avalue, stdstr, st.value, `: ${st.rangeErr} out of range`) };
    }
    if (st.err) {
      return { error: parseError(alayout, avalue, stdstr, hold, '') };
    }
  }
  let hour = st.hour;
  if (st.pmSet && hour < 12) hour += 12;
  else if (st.amSet && hour === 12) hour = 0;
  const fixed = normalizeYday(st, alayout, avalue);
  if (fixed.error !== undefined) return { error: fixed.error };
  const { month, day } = fixed;
  const daySeconds = BigInt(hour * 3600 + st.min * 60 + st.sec);
  const fields = BigInt(daysFromCivil(st.year, month, day)) * 86400n + daySeconds;
  const total = fields - BigInt(zoneSeconds(st));
  return { ns: total * 1000000000n + BigInt(st.nsec) };
}
