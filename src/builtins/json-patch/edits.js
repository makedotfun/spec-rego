// Each call owns a sparse overlay on immutable Rego values. Array slots keep
// their original values through splices, and deleted keys retain their kind
// for diagnostics. A copy takes a snapshot, never a reference to the overlay.
import { builtinError } from '../../core/operands.js';
import { textOf } from '../../core/text.js';
import {
  arrayOf, equal, isArray, isNumber, isObject, isScalar, isSet, keyOf, objectOf, setOf, typeName,
} from '../../core/value.js';

const fail = message => { throw builtinError('json.patch', message); };

function index(key, length) {
  if (key === '-') return length;
  const string = typeof key === 'string';
  if (!string && !isNumber(key)) fail('invalid type for indexing');
  const text = string ? key : key.text;
  const invalid = string ? 'invalid string for indexing' : 'invalid number type for indexing';
  // OPA accepts an optional sign and an all-zero fractional part, but no exponent.
  const sign = text[0] === '-' || text[0] === '+' ? 1 : 0;
  const digits = text.slice(sign);
  if (digits.length > 19 || !/^(?:\d+|\d*\.0*)$/.test(digits)) fail(invalid);
  const n = BigInt(digits.split('.')[0]) * (text[0] === '-' ? -1n : 1n);
  if (BigInt.asIntN(64, n) !== n) fail(invalid);
  if (string && text !== '0' && text.startsWith('0')) fail('leading zeros are not allowed in JSON paths');
  return n;
}

function needContainer(value, key) {
  if (value === undefined) fail('nil value encountered where composite value was expected');
  if (!isScalar(value)) return;
  const type = typeName(value);
  const kind = type[0].toUpperCase() + type.slice(1);
  const path = key === undefined ? '' : ' for path ' + textOf(key);
  fail('expected composite type' + path + ', found value: ' + textOf(value) + ' (type: ast.' + kind + ')');
}

// A set member is its own key. Materialize previous edits before looking up
// a composite key, which may itself have changed through a nested edit.
function entries(node, key) {
  if (isSet(node.base) && !isScalar(key) && node.changes) {
    node.base = render(node);
    node.changes.clear();
  }
  return node.changes ??= new Map();
}

function member(node, key, deleting) {
  const changes = entries(node, key);
  const id = keyOf(key);
  const old = changes.get(id);
  if (old?.deleted) {
    const action = deleting ? 'delete' : 'unfold';
    fail('cannot ' + action + ' the already deleted ' + old.deleted + ' node for key ' + textOf(key));
  }
  if (old) return old;
  const { base } = node;
  if (!base.has(key)) {
    if (deleting) fail('cannot delete child key ' + textOf(key) + ' that does not exist');
    const part = isSet(base) && typeof key === 'string' ? key : textOf(key);
    fail('path ' + part + ' does not exist in ' + typeName(base) + ' term ' + textOf(base));
  }
  const child = { key, base: isObject(base) ? base.get(key) : key };
  changes.set(id, child);
  return child;
}

function slots(node) {
  return node.slots ??= node.base.map(original => ({ original }));
}

function arrayChild(node, key) {
  const items = slots(node);
  const i = index(key, items.length);
  const slot = items[Number(i)];
  if (slot?.base !== undefined) return slot;
  // When first traversing an untouched slot, OPA looks it up at the same
  // index in the original array, even if earlier inserts shifted its contents.
  if (i < 0 || i >= node.base.length) {
    fail('path ' + i + ' does not exist in array term ' + textOf(node.base));
  }
  if (!slot) fail('index for array delete out of bounds');
  slot.base = node.base[Number(i)];
  return slot;
}

function walk(node, path, length) {
  for (let i = 0; i < length; i++) {
    const key = path[i];
    needContainer(node.base, key);
    node = isArray(node.base) ? arrayChild(node, key) : member(node, key, false);
  }
  return node;
}

export function read(root, path) {
  return render(walk(root, path, path.length));
}

export function insert(root, path, value) {
  if (value === undefined) fail('cannot insert nil value into EditTree');
  if (!path.length) return { base: value };
  const node = walk(root, path, path.length - 1);
  const key = path.at(-1);
  if (node.base === undefined) fail('deleted node encountered during insert operation');
  needContainer(node.base);
  if (isArray(node.base)) {
    const items = slots(node);
    const i = index(key, items.length);
    if (i < 0 || i > items.length) fail('index for array insertion out of bounds');
    items.splice(Number(i), 0, { base: value });
  } else {
    if (isSet(node.base) && !equal(key, value)) {
      fail('set key ' + textOf(key) + ' does not equal value to be inserted ' + textOf(value));
    }
    entries(node, key).set(keyOf(key), { key, base: value });
  }
  return root;
}

export function remove(root, path) {
  const node = walk(root, path, path.length - 1);
  if (node.base === undefined) fail('deleted node encountered during delete operation');
  if (!path.length) return { base: undefined };
  const key = path.at(-1);
  needContainer(node.base);
  if (isArray(node.base)) {
    const items = slots(node);
    const i = index(key, items.length);
    if (i < 0 || i >= items.length) fail('index for array delete out of bounds');
    items.splice(Number(i), 1);
  } else {
    const child = member(node, key, true);
    node.changes.set(keyOf(key), { deleted: isScalar(child.base) ? 'scalar' : 'composite' });
  }
  return root;
}

function assemble({ base, slots, changes }, values) {
  if (slots) return arrayOf(slots.map(slot => slot.base === undefined ? slot.original : values.get(slot)));
  if (!changes) return base;
  const object = isObject(base);
  const result = [];
  for (const item of base) {
    if (!changes.has(keyOf(object ? item[0] : item))) result.push(item);
  }
  for (const child of changes.values()) {
    if (!child.deleted) result.push(object ? [child.key, values.get(child)] : values.get(child));
  }
  return object ? objectOf(result) : setOf(result);
}

// Assemble children before parents without recursing on user-supplied paths.
export function render(root) {
  const nodes = [root];
  for (const node of nodes) {
    const children = node.slots ?? node.changes?.values() ?? [];
    for (const child of children) {
      if (child.base !== undefined) nodes.push(child);
    }
  }
  const values = new Map();
  for (const node of nodes.reverse()) values.set(node, assemble(node, values));
  return values.get(root);
}
