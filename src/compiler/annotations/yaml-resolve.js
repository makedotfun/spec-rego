// L095-annotations: what yaml.v3 resolves a scalar to: its tag (null, bool, int, float, timestamp or str) by the
// plain scalar's text or by an explicit tag, and the refusal of a scalar its explicit tag does not fit.

import { YamlError } from './yaml-reader.js';

const NULLS = new Set(['', '~', 'null', 'Null', 'NULL']);
const BOOLS = new Map([
  ['true', true], ['True', true], ['TRUE', true], ['false', false], ['False', false], ['FALSE', false],
]);
const SPECIAL_FLOATS = new Set([
  '.inf', '.Inf', '.INF', '+.inf', '+.Inf', '+.INF', '-.inf', '-.Inf', '-.INF', '.nan', '.NaN', '.NAN',
]);
const FLOAT = /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)(?:[eE][-+]?[0-9]+)?$/;
const INT = /^[-+]?(?:0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|0[0-7]*|[1-9][0-9]*)$/;
const DATE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
const DATE_TIME = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[Tt]\d{1,2}:\d{1,2}:\d{1,2}(?:\.\d+)?(?:Z|[-+]\d{1,2}:\d{2})|[ ]\d{1,2}:\d{1,2}:\d{1,2}(?:\.\d+)?)$/;
const UINT64_MAX = 18446744073709551615n;
const INT64_MIN = -9223372036854775808n;

/** Whether `text`, its `_` dropped, is an integer of Go's strconv.ParseInt (base 0) or ParseUint in 64 bits. */
function isInt(text) {
  if (!INT.test(text)) return false;
  const negative = text.startsWith('-');
  const digits = text.replace(/^[-+]/, '');
  const prefixed = /^0[xXbBoO]/.test(digits);
  const octal = !prefixed && digits.length > 1 && digits.startsWith('0');
  const n = BigInt(octal ? `0o${digits.slice(1)}` : digits.replace(/^0[oO]/, '0o').replace(/^0[bB]/, '0b'));
  return negative ? -n >= INT64_MIN : n <= UINT64_MAX;
}

const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Whether `text` is one of yaml.v3's timestamp forms, a date Go's time.Parse accepts. */
function isTimestamp(text) {
  const m = DATE.exec(text) ?? (DATE_TIME.test(text) ? DATE.exec(text.slice(0, text.search(/[Tt ]/))) : null);
  if (m === null) return false;
  const month = Number(m[2]);
  const day = Number(m[3]);
  const year = Number(m[1]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return month >= 1 && month <= 12 && day >= 1 && day <= (month === 2 && !leap ? 28 : DAYS[month - 1]);
}

/** The tag yaml.v3 resolves a plain scalar's text to. */
function resolvePlain(text) {
  if (NULLS.has(text)) return 'null';
  if (BOOLS.has(text)) return 'bool';
  const c = text[0];
  if (!(c >= '0' && c <= '9') && !'-+.'.includes(c)) return 'str';
  const plain = text.replaceAll('_', '');
  if (isInt(plain)) return 'int';
  if (FLOAT.test(plain) || SPECIAL_FLOATS.has(text)) return 'float';
  if (c >= '0' && c <= '9' && isTimestamp(text)) return 'timestamp';
  return 'str';
}

const CORE_TAGS = new Map([
  ['!!str', 'str'], ['!!null', 'null'], ['!!bool', 'bool'], ['!!int', 'int'], ['!!float', 'float'],
  ['!!timestamp', 'timestamp'], ['!!binary', 'str'], ['!!map', 'map'], ['!!seq', 'seq'],
]);

/** The core tag a node's explicit tag names, or null for none, the non-specific `!` or a local tag. */
export function coreTag(node) {
  const tag = node.tag ?? '';
  const long = /^!<tag:yaml\.org,2002:(\w+)>$/.exec(tag);
  return CORE_TAGS.get(long === null ? tag : `!!${long[1]}`) ?? null;
}

/**
 * The tag a scalar node resolves to: an explicit core tag must fit its text (`!!int abc` is refused, an int fits
 * `!!float`); a quoted, block or locally tagged scalar is a string; a plain one resolves by its text.
 */
export function resolveTag(node) {
  const tag = coreTag(node);
  if (tag === 'str') return 'str';
  if (tag === 'map' || tag === 'seq') throw new YamlError(`cannot decode !!str \`${node.value}\` as a !!${tag}`);
  if (tag === null) return node.style === 'plain' && node.tag === null ? resolvePlain(node.value) : 'str';
  const resolved = resolvePlain(node.value);
  if (resolved === tag || (tag === 'float' && resolved === 'int')) return tag;
  throw new YamlError(`cannot decode !!${resolved} \`${node.value}\` as a !!${tag}`);
}

/** The value of a resolved scalar: a string, null, a boolean, or {number: text} / {timestamp: text}. */
export function scalarValue(node, tag = resolveTag(node)) {
  if (tag === 'null') return null;
  if (tag === 'bool') return BOOLS.get(node.value) ?? node.value.toLowerCase() === 'true';
  if (tag === 'int' || tag === 'float') return { number: node.value };
  if (tag === 'timestamp') return { timestamp: node.value };
  return node.value;
}
