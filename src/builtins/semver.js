// L081-semver: semver.is_valid, semver.compare. Strict SemVer 2.0.0: numeric core parts and numeric
// pre-release identifiers carry no leading zero, build metadata is ignored in precedence.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const IDENT = '[0-9A-Za-z-]+';
const CORE = '(?:0|[1-9][0-9]*)';
const PRE = '(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)';
const SEMVER = new RegExp(
  `^(${CORE})\\.(${CORE})\\.(${CORE})`
  + `(?:-(${PRE}(?:\\.${PRE})*))?`
  + `(?:\\+${IDENT}(?:\\.${IDENT})*)?$`,
);

function parse(text) {
  const m = SEMVER.exec(text);
  if (m === null) return null;
  return { core: [m[1], m[2], m[3]], pre: m[4] === undefined ? null : m[4].split('.') };
}

// Numeric identifiers (no leading zero, so length then digits) compare below alphanumeric ones.
function compareIdent(a, b) {
  const an = /^[0-9]+$/.test(a);
  const bn = /^[0-9]+$/.test(b);
  if (an && bn) {
    if (a.length !== b.length) return a.length < b.length ? -1 : 1;
    return a === b ? 0 : a < b ? -1 : 1;
  }
  if (an !== bn) return an ? -1 : 1;
  return a === b ? 0 : a < b ? -1 : 1;
}

function compareParsed(a, b) {
  for (let i = 0; i < 3; i++) {
    const c = compareIdent(a.core[i], b.core[i]);
    if (c !== 0) return c;
  }
  if (a.pre === null || b.pre === null) {
    if (a.pre === b.pre) return 0;
    return a.pre === null ? 1 : -1;
  }
  const len = Math.min(a.pre.length, b.pre.length);
  for (let i = 0; i < len; i++) {
    const c = compareIdent(a.pre[i], b.pre[i]);
    if (c !== 0) return c;
  }
  if (a.pre.length === b.pre.length) return 0;
  return a.pre.length < b.pre.length ? -1 : 1;
}

function operand(text, pos) {
  operandOf('semver.compare', pos, text, 'string');
  const parsed = parse(text);
  if (parsed === null) {
    throw builtinError('semver.compare', `operand ${pos}: string ${quote(text)} is not a valid SemVer`);
  }
  return parsed;
}

defineBuiltin('semver.is_valid', { fn: ([v]) => typeof v === 'string' && parse(v) !== null });
defineBuiltin('semver.compare', { fn: ([a, b]) => num(compareParsed(operand(a, 1), operand(b, 2))) });
