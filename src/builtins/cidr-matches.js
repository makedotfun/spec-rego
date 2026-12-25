// L083-cidr-matches: net.cidr_contains_matches, every pair of a network of the first operand and an address or a
// network of the second that is inside it. An operand is one text, or a collection whose items are texts or arrays
// that start with one; the pair names each side by the text itself, the index in an array, the key in an object or the
// item of a set. Whether one contains the other is net.cidr_contains' answer, its errors given this builtin's name.

import { RegoError, regoError } from '../core/errors.js';
import { num } from '../core/number.js';
import { builtinError } from '../core/operands.js';
import { builtinOf, defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet, isString, setOf } from '../core/value.js';
import './cidr.js';

const NAME = 'net.cidr_contains_matches';
const CONTAINS = 'net.cidr_contains';

/** The [name, item] pairs of a collection, in its order; any other value has none. */
function itemsOf(operand) {
  if (isArray(operand)) return operand.map((item, i) => [num(i), item]);
  if (isSet(operand)) return operand.values().map((item) => [item, item]);
  return isObject(operand) ? operand.entries() : [];
}

function addressOf(item, pos) {
  if (isString(item)) return item;
  if (isArray(item) && item.length > 0) return item[0];
  throw builtinError(NAME, `operand ${pos}: element must be string or non-empty array`);
}

/** The [name, address] pairs of the operand at `pos`, read one at a time: a later item's error waits its turn. */
function* sideOf(operand, pos) {
  if (isString(operand)) yield [operand, operand];
  else for (const [name, item] of itemsOf(operand)) yield [name, addressOf(item, pos)];
}

function contains(network, address, bctx) {
  try {
    return builtinOf(CONTAINS).fn([network, address], bctx);
  } catch (e) {
    if (!(e instanceof RegoError)) throw e;
    throw regoError(e.code, e.message.replace(CONTAINS, NAME));
  }
}

function matches([networks, addresses], bctx) {
  const pairs = [];
  for (const [outer, network] of sideOf(networks, 1)) {
    for (const [inner, address] of sideOf(addresses, 2)) {
      if (contains(network, address, bctx)) pairs.push(arrayOf([outer, inner]));
    }
  }
  return setOf(pairs);
}

defineBuiltin(NAME, { fn: matches });
