// L083-cidr-matches: net.cidr_contains_matches. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/cidr.go (builtinNetCIDRContainsMatches, evalNetCIDRContainsMatchesOperand,
// getCIDRMatchTerm): each operand is a string, an array of strings or non-empty arrays (the
// first element is the CIDR, the array index is the result key), a set of such values (the
// element itself is the key), or an object (its values hold the CIDR, its keys are the result
// keys). Every pair where operand 1 contains operand 2 adds [key1, key2] to the result set.

import { num } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isObject, isSet, isString, setOf } from '../core/value.js';
import {
  getLastIp, netContains, parseAddr, parseCidrInternal, plainV6Net, v6ContainsNet,
} from './cidr.js';

function matchTerm(value) {
  if (isString(value)) return { term: value };
  if (Array.isArray(value) && value.length > 0) return { term: value[0] };
  return { error: 'element must be string or non-empty array' };
}

function operandItems(value, position) {
  if (isString(value)) return { items: [{ cidr: value, key: value }] };
  const items = [];
  const add = (raw, key) => {
    const r = matchTerm(raw);
    if (r.error !== undefined) return { error: `operand ${position}: ${r.error}` };
    items.push({ cidr: r.term, key });
    return null;
  };
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const err = add(value[i], num(i));
      if (err !== null) return err;
    }
    return { items };
  }
  if (isSet(value)) {
    for (const item of value.values()) {
      const err = add(item, item);
      if (err !== null) return err;
    }
    return { items };
  }
  if (isObject(value)) {
    for (const [k, v] of value.entries()) {
      const err = add(v, k);
      if (err !== null) return err;
    }
    return { items };
  }
  return { items: [] };
}

function pairContains(name, aText, bText) {
  if (!isString(aText)) throw operandTypeError(name, 1, aText, 'string');
  if (!isString(bText)) throw operandTypeError(name, 1, bText, 'string');
  const ra = parseCidrInternal(aText);
  if (ra.error !== undefined) throw builtinError(name, ra.error);
  const a = ra.net;
  const ip = parseAddr(bText);
  if (ip !== null) return netContains(a, ip.bytes);
  const rb = parseCidrInternal(bText);
  if (rb.error !== undefined) {
    throw builtinError(name, `not a valid textual representation of an IP address or CIDR: ${bText}`);
  }
  const b = rb.net;
  if (plainV6Net(a) && plainV6Net(b)) return v6ContainsNet(a, b);
  if (!netContains(a, b.ip)) return false;
  const last = getLastIp(b);
  if (last.error !== undefined) {
    throw builtinError(name, last.error);
  }
  return netContains(a, last.bytes);
}

defineBuiltin('net.cidr_contains_matches', {
  fn: ([outer, inner]) => {
    const name = 'net.cidr_contains_matches';
    const left = operandItems(outer, 1);
    if (left.error !== undefined) throw builtinError(name, left.error);
    const right = operandItems(inner, 2);
    if (right.error !== undefined) throw builtinError(name, right.error);
    const pairs = [];
    for (const a of left.items) {
      for (const b of right.items) {
        if (pairContains(name, a.cidr, b.cidr)) pairs.push(arrayOf([a.key, b.key]));
      }
    }
    return setOf(pairs);
  },
});
