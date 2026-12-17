// L091-time-layout: Go time.Parse numeric-offset and zone-name fields (time/format.go).

import { getnum } from './layout.js';

const ZONE_FORMATS = {
  iso8601ColonTZ: { len: 6, colons: [3], min: [4, 6] },
  numColonTZ: { len: 6, colons: [3], min: [4, 6] },
  numShortTZ: { len: 3, short: true },
  iso8601ShortTZ: { len: 3, short: true },
  iso8601ColonSecondsTZ: { len: 9, colons: [3, 6], min: [4, 6], sec: [7, 9] },
  numColonSecondsTZ: { len: 9, colons: [3, 6], min: [4, 6], sec: [7, 9] },
  iso8601SecondsTZ: { len: 7, min: [3, 5], sec: [5, 7] },
  numSecondsTz: { len: 7, min: [3, 5], sec: [5, 7] },
  numTZ: { len: 5, min: [3, 5] },
  iso8601TZ: { len: 5, min: [3, 5] },
};

const ISO_CODES = new Set(['iso8601TZ', 'iso8601ShortTZ', 'iso8601ColonTZ', 'iso8601SecondsTZ', 'iso8601ColonSecondsTZ']);

function zoneParts(v, fmt) {
  if (v.length < fmt.len) return null;
  for (const at of fmt.colons ?? []) if (v[at] !== ':') return null;
  const ms = fmt.min ? v.slice(fmt.min[0], fmt.min[1]) : '00';
  const ss = fmt.sec ? v.slice(fmt.sec[0], fmt.sec[1]) : '00';
  return [v[0], v.slice(1, 3), ms, ss, fmt.len];
}

export function parseZone(st, code) {
  if (ISO_CODES.has(code) && st.value[0] === 'Z') {
    st.value = st.value.slice(1);
    st.zSet = true;
    return;
  }
  const parts = zoneParts(st.value, ZONE_FORMATS[code]);
  if (parts === null) {
    st.err = true;
    return;
  }
  const [sign, hs, ms, ss, consumed] = parts;
  st.value = st.value.slice(consumed);
  const hr = getnum(hs, true);
  const mm = getnum(ms, true);
  const sec = getnum(ss, true);
  let err = hr.err || mm.err || sec.err;
  if (hr.val > 24) st.rangeErr = 'time zone offset hour';
  if (mm.val > 60) st.rangeErr = 'time zone offset minute';
  if (sec.val > 60) st.rangeErr = 'time zone offset second';
  let offset = (hr.val * 60 + mm.val) * 60 + sec.val;
  if (sign === '-') offset = -offset;
  else if (sign !== '+') err = true;
  st.zoneOffset = offset;
  if (err) st.err = true;
}

function parseSignedOffset(value) {
  const sign = value[0];
  if (sign !== '-' && sign !== '+') return 0;
  let n = 0;
  let x = 0;
  while (1 + n < value.length && value[1 + n] >= '0' && value[1 + n] <= '9') {
    x = x * 10 + Number(value[1 + n]);
    n += 1;
  }
  if (n === 0 || x > 23) return 0;
  return 1 + n;
}

function parseTimeZone(value) {
  if (value.length < 3) return 0;
  if (value.startsWith('ChST') || value.startsWith('MeST')) return 4;
  if (value.startsWith('GMT')) return value.length === 3 ? 3 : 3 + parseSignedOffset(value.slice(3));
  if (value[0] === '+' || value[0] === '-') return parseSignedOffset(value);
  let upper = 0;
  while (upper < 6 && upper < value.length && value[upper] >= 'A' && value[upper] <= 'Z') upper += 1;
  if (upper === 5 && value[4] === 'T') return 5;
  if (upper === 4 && (value[3] === 'T' || value.startsWith('WITA'))) return 4;
  return upper === 3 ? 3 : 0;
}

export function parseTzName(st) {
  if (st.value.startsWith('UTC')) {
    st.zSet = true;
    st.value = st.value.slice(3);
    return;
  }
  const n = parseTimeZone(st.value);
  if (n === 0) {
    st.err = true;
    return;
  }
  st.zoneName = st.value.slice(0, n);
  st.value = st.value.slice(n);
}
