// METADATA blocks: the text of a METADATA block read as YAML, as go.yaml.in/yaml/v3 v3.0.6 reads it for OPA v1.23.0's
// yaml.Unmarshal: the scanner's tokens (yaml-scanner.js), the parser's events (yaml-parser.js) and, here, the nodes
// of the first document, which is all Unmarshal reads; what follows it is scanned only as far as the scanner reads
// ahead. A node is {kind: 'scalar', tag, value}, {kind: 'seq', tag, value: '', items}, {kind: 'map', tag, value: '',
// pairs} or {kind: 'alias', tag: '', value: its name, target}, the tag in its short form (`!!str`, `!!int`, `!!map`,
// a local `!tag`): the one written, or the one the node's kind or a plain scalar's text gives. An alias stands for
// the node last anchored under its name, the collection it is written in included. What is no YAML is a YamlFault.
//
// What a scalar is, as go.yaml.in/yaml/v3's resolve decides it by its tag and its text (null, a boolean, a special
// float, the merge key, a timestamp, an integer, a float, else text), and the Go value OPA then holds. An integer
// that fits Go's int64 is itself; one that only fits uint64 is {go: 'uint', text} (OPA reads it back as int64,
// wrapped, where it is not written as JSON first); a float is {go: 'float', value}, written at the end as the place
// it stands in writes it; a float past float64 stays text (`1e400`). A timestamp (`2001-12-14t21:59:43.10-05:00`,
// `2024-01-02 10:00:00`, `2024-1-2`) is {go: 'time', text, fault}: the RFC 3339 text of the instant Go reads, with
// the zone it was written in, and why Go's Time.MarshalJSON refuses it, if it does (a zone offset of 24 hours).
//
// Ported from go.yaml.in/yaml/v3 (decode.go: parser; resolve.go), Copyright 2011-2016 Canonical Ltd, under the Apache
// License 2.0; the notes of the leaves that read METADATA blocks (docs/leaves) hold the notice.

import { num } from '../number.js';
import { YamlFault, fault } from './characters.js';
import { nextEvent, parserOf } from './yaml-parser.js';

const NULLS = new Set(['', '~', 'null', 'Null', 'NULL']);
const BOOLEANS = new Map([['true', true], ['True', true], ['TRUE', true], ['false', false], ['False', false], ['FALSE', false]]);
const SPECIAL = /^([-+]?\.(inf|Inf|INF)|\.(nan|NaN|NAN))$/;
const YAML_FLOAT = /^[-+]?(\.[0-9]+|[0-9]+(\.[0-9]*)?)([eE][-+]?[0-9]+)?$/;
const GO_INT = /^([+-]?)(0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|0[0-7]*|[1-9][0-9]*)$/;
const INT64 = 2n ** 63n;

/** goFloat(x): Go's strconv.FormatFloat(x, 'g', -1, 64). */
export function goFloat(x) {
  if (!Number.isFinite(x)) return Number.isNaN(x) ? 'NaN' : x > 0 ? '+Inf' : '-Inf';
  if (x === 0) return Object.is(x, -0) ? '-0' : '0';
  const [mantissa, power] = x.toExponential().split('e');
  const exp = Number(power);
  if (exp >= -4 && exp < 6) return String(x);
  return `${mantissa}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
}

const SIGNED = /^0([bo])([+-])([0-9]+)$/;

// The value of a Go integer literal (base prefixes, a leading 0 for octal), or null. go-yaml reads what follows
// `0b` and `0o` once more as a number of that base, sign and all (`0b-11`).
function goInteger(text) {
  const signed = SIGNED.exec(text);
  if (signed !== null && new RegExp(signed[1] === 'b' ? '^[01]+$' : '^[0-7]+$').test(signed[3])) return BigInt(`${signed[2] === '-' ? '-' : ''}1`) * BigInt(`0${signed[1]}${signed[3]}`);
  const m = GO_INT.exec(text);
  if (m === null) return null;
  const body = m[2].length > 1 && m[2][0] === '0' && /[0-7]/.test(m[2][1]) ? `0o${m[2].slice(1)}` : m[2];
  const value = BigInt(body.replace(/^0([XBO])/, (_, p) => `0${p.toLowerCase()}`));
  return m[1] === '-' ? -value : value;
}

// [tag, number] of a scalar Go reads as an integer or a float, or null.
function numeric(text) {
  const plain = text.replaceAll('_', '');
  const whole = goInteger(plain);
  if (whole !== null && whole >= -INT64 && whole < INT64) return ['!!int', num(whole)];
  if (whole !== null && whole >= 0n && whole < 2n * INT64 && !plain.startsWith('+')) return ['!!int', { go: 'uint', text: String(whole) }];
  if (!YAML_FLOAT.test(plain)) return null;
  const x = Number(plain);
  return Number.isFinite(x) ? ['!!float', float(x)] : null;
}

const DATE = '([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})';
const CLOCK = '([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2})(?:[.,]([0-9]+))?';
const STAMPS = [
  new RegExp(`^${DATE}$`),
  new RegExp(`^${DATE}[Tt]${CLOCK}(Z|[+-][0-9]{2}:[0-9]{2})$`),
  new RegExp(`^${DATE} +${CLOCK}()$`),
];

const isLeap = (y) => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
const monthDays = (m, y) => [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
const two = (n) => String(n).padStart(2, '0');

// The zone of a timestamp as Go's Format writes it back: `Z` for UTC, else the offset; null when Go's Parse refuses
// it (an hour past 24, a minute past 60).
function zoneText(zone) {
  if (zone === undefined || zone === '' || zone === 'Z') return 'Z';
  const [hours, minutes] = [Number(zone.slice(1, 3)), Number(zone.slice(4, 6))];
  if (hours > 24 || minutes > 60) return null;
  const total = hours * 60 + minutes;
  if (total === 0) return 'Z';
  return `${zone[0]}${two(Math.floor(total / 60))}:${two(total % 60)}`;
}

// A timestamp's text as a Go time: Time.MarshalJSON writes it unless its zone is 24 hours off or more.
function time(text) {
  const fault = /[+-](2[4-9]|[3-9][0-9]):[0-9]{2}$/.test(text) ? 'timezone hour outside of range [0,23]' : null;
  return { go: 'time', text, fault };
}

const float = (value) => ({ go: 'float', value });

// The RFC 3339 text of a YAML timestamp (go-yaml's parseTimestamp: Go's time.Parse with its four layouts), or null.
function timestamp(text) {
  for (const layout of STAMPS) {
    const m = layout.exec(text);
    if (m === null) continue;
    const [year, month, day, hour = 0, minute = 0, second = 0] = m.slice(1, 7).map((part) => Number(part ?? 0));
    if (month < 1 || month > 12 || day < 1 || day > monthDays(month, year) || hour > 23 || minute > 59 || second > 59) return null;
    const zone = zoneText(m[8]);
    if (zone === null) return null;
    const fraction = (m[7] ?? '').slice(0, 9).replace(/0+$/, '');
    return `${String(year).padStart(4, '0')}-${two(month)}-${two(day)}T${two(hour)}:${two(minute)}:${two(second)}${fraction === '' ? '' : `.${fraction}`}${zone}`;
  }
  return null;
}

const SPECIALS = new Map([['.nan', Number.NaN], ['.inf', Infinity], ['+.inf', Infinity], ['-.inf', -Infinity]]);
// A float that begins with its dot goes to Go's ParseFloat as it is, which takes a `_` between two digits.
const DOTTED = /^\.[0-9]+(_[0-9]+)*([eE][-+]?[0-9]+(_[0-9]+)*)?$/;

// [tag, value] of the text of a scalar with no tag that says what it is; a timestamp only where `timed`.
function plainOf(text, timed) {
  if (NULLS.has(text)) return ['!!null', null];
  if (BOOLEANS.has(text)) return ['!!bool', BOOLEANS.get(text)];
  if (SPECIAL.test(text)) return ['!!float', float(SPECIALS.get(text.toLowerCase()))];
  if (text === '<<') return ['!!merge', text];
  if (text[0] === '.') {
    const value = DOTTED.test(text) ? Number(text.replaceAll('_', '')) : Infinity;
    return Number.isFinite(value) ? ['!!float', float(value)] : ['!!str', text];
  }
  if (!/^[-+0-9]/.test(text)) return ['!!str', text];
  const stamp = timed && /^[0-9]{4}-/.test(text) ? timestamp(text) : null;
  if (stamp !== null) return ['!!timestamp', time(stamp)];
  return numeric(text) ?? ['!!str', text];
}

const LONG = 'tag:yaml.org,2002:';
const RESOLVABLE = new Set(['', '!!str', '!!bool', '!!int', '!!float', '!!null', '!!timestamp']);

/** shortTag(tag): a tag of YAML's own (`tag:yaml.org,2002:str`) in its short form (`!!str`), any other as it is. */
export const shortTag = (tag) => (tag.startsWith(LONG) ? `!!${tag.slice(LONG.length)}` : tag);

/**
 * resolve(tag, text): [tag, value] of a scalar of `text` under `tag` ('' for none), as go-yaml's resolve: a tag
 * that is none of YAML's scalar kinds leaves the text as it is; `!!str` is text; any other must fit what the text
 * is (`!!float` takes an integer too), or the scalar is refused (a YamlFault).
 */
export function resolve(tag, text) {
  const wanted = shortTag(tag);
  if (!RESOLVABLE.has(wanted) || wanted === '!!str') return [wanted, text];
  const [found, value] = plainOf(text, wanted === '' || wanted === '!!timestamp');
  if (wanted === '' || wanted === found) return [found, value];
  if (wanted === '!!float' && found === '!!int' && value.go === undefined) return ['!!float', float(Number(value.text))];
  throw new YamlFault(`cannot decode ${found} \`${text}\` as a ${wanted}`);
}

function peek(C) {
  C.event ??= nextEvent(C.parser);
  return C.event;
}

function expect(C, type) {
  const event = peek(C);
  if (event.type === 'STREAM-END') throw fault('attempted to go past the end of stream; corrupted value?');
  if (event.type !== type) throw fault(`expected ${type} event but got ${event.type}`);
  C.event = null;
  return event;
}

// A node of `kind` for `event`: its written tag in short form, else `byKind`, else what a plain scalar resolves to.
function nodeOf(C, kind, byKind, event, value) {
  const written = event.tag !== '' && event.tag !== '!';
  const tag = written ? shortTag(event.tag) : byKind !== '' || kind !== 'scalar' ? byKind : resolve('', value)[0];
  const node = { kind, tag, value };
  if (event.anchor !== null) C.anchors.set(event.anchor, node);
  return node;
}

function scalar(C) {
  const event = expect(C, 'SCALAR');
  const byStyle = !event.plain ? '!!str' : event.value === '<<' ? '!!merge' : '';
  return nodeOf(C, 'scalar', byStyle, event, event.value);
}

function alias(C) {
  const event = expect(C, 'ALIAS');
  const target = C.anchors.get(event.anchor);
  if (target === undefined) throw fault(`unknown anchor '${event.anchor}' referenced`);
  return { kind: 'alias', tag: '', value: event.anchor, target };
}

function sequence(C) {
  const node = nodeOf(C, 'seq', '!!seq', expect(C, 'SEQUENCE-START'), '');
  node.items = [];
  while (peek(C).type !== 'SEQUENCE-END') node.items.push(compose(C));
  expect(C, 'SEQUENCE-END');
  return node;
}

function mapping(C) {
  const node = nodeOf(C, 'map', '!!map', expect(C, 'MAPPING-START'), '');
  node.pairs = [];
  while (peek(C).type !== 'MAPPING-END') {
    const key = compose(C);
    node.pairs.push([key, compose(C)]);
  }
  expect(C, 'MAPPING-END');
  return node;
}

const COMPOSE = new Map([['SCALAR', scalar], ['ALIAS', alias], ['SEQUENCE-START', sequence], ['MAPPING-START', mapping]]);

function compose(C) {
  const build = COMPOSE.get(peek(C).type);
  if (build === undefined) throw fault(`attempted to parse unknown event: ${peek(C).type}`);
  return build(C);
}

/** readYaml(text): the node of the first document of `text`, null for a text with none; throws YamlFault. */
export function readYaml(text) {
  const C = { parser: parserOf(text === '' ? '\n' : text), event: null, anchors: new Map() };
  expect(C, 'STREAM-START');
  if (peek(C).type === 'STREAM-END') return null;
  expect(C, 'DOCUMENT-START');
  const node = compose(C);
  expect(C, 'DOCUMENT-END');
  return node;
}
