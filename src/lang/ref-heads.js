// L018-ref-heads: General ref heads: `p.q[x].r := v`, `a.b contains x`, variables anywhere in a head
// (DESIGN.md "Leaves" and "Rules and documents").
//
// A ref rule set sits at its head's ground prefix and its value is an object built by merging,
// in OPA's way, its rules' contributions (head tail segments give a path, head value or contains
// element gives the leaf) with the documents of the tree nodes under its node (a complete value
// as a whole, a partial object's keys one by one, a partial set's set by union or equality, a
// nested ref rule set's own fragment as a whole). Every conflict is OPA's `object keys must be unique`.
//
// A query that reads one ground key asks only for that key's subtree (`lookup`), so a conflict
// on another branch raises nothing there; a query that reads the whole document, or iterates it
// with a variable, computes the whole fragment and raises any conflict it holds.

import { treeNodeAt } from '../compiler/modules.js';
import { onStageError } from '../core/compile.js';
import { Env } from '../core/env.js';
import { CODES, regoError } from '../core/errors.js';
import { evalBody } from '../core/eval.js';
import { parseJSON } from '../core/json.js';
import { defineRule, ruleOf } from '../core/registry.js';
import { askRule, headValues } from '../core/rule-values.js';
import { nodeAt } from '../core/rule-tree.js';
import { KEYWORDS } from '../core/syntax.js';
import { refPathText, textOf } from '../core/text.js';
import { equal, keyOf } from '../core/value.js';
import { conflict, fragValue, guarded, insertPath, mergeFrag, newObj } from './ref-fragments.js';

// ---- rule contributions ----

// The head's tail segments of `rule`: the segments after the rule set's ground prefix.
function tailSegments(rule) {
  let ground = 0;
  while (ground < rule.ref.path.length && rule.ref.path[ground].kind === 'Scalar') ground += 1;
  return rule.ref.path.slice(ground);
}

// Every [path, leaf] the rules of `rs` contribute under `ctx`: the head's terms (tail
// segments, then the head value or the contains element) are read together, so a dynamic
// term binds what a later term reads (`p[k] := input.o[k]` binds `k` by its value).
function contributionsOf(rs, ctx) {
  const out = [];
  for (const rule of rs.rules) {
    const tail = tailSegments(rule);
    const headTerm = rule.key !== null ? rule.key : rule.value;
    const terms = headTerm === null ? tail : [...tail, headTerm];
    guarded(ctx, () => {
      for (const env of evalBody(rule.body, Env.of(ctx))) {
        guarded(ctx, () => {
          for (const values of headValues(terms, env)) {
            const path = values.slice(0, tail.length);
            if (rule.key !== null) {
              const elem = values[tail.length];
              out.push({ path, leaf: { t: 'set', items: new Map([[keyOf(elem), elem]]) } });
            } else {
              out.push({ path, leaf: { t: 'val', value: terms.length > tail.length ? values[tail.length] : true } });
            }
          }
        });
      }
    });
  }
  return out;
}

// ---- child documents ----

// Merge one child fragment at `key` into a structural fragment, keeping the first spelling.
function mergeChildInto(root, key, frag) {
  const id = keyOf(key);
  const at = root.kids.get(id);
  root.kids.set(id, { key: at !== undefined ? at.key : key, node: mergeFrag(at?.node, frag) });
}

// The fragment a tree node contributes under its key, or undefined when it contributes none.
function childFragment(node, ctx) {
  if (node.rules === null) {
    const root = newObj();
    for (const child of node.children.values()) {
      const frag = childFragment(child, ctx);
      if (frag === undefined) continue;
      mergeChildInto(root, child.key, frag);
    }
    return root;
  }
  const rs = node.rules;
  if (rs.kind === 'function') return undefined;
  if (rs.kind === 'ref') return fragmentOf(rs, ctx);
  const value = askRule(rs.kind, 'value', rs, ctx);
  if (value === undefined) return undefined;
  if (rs.kind === 'set') return { t: 'set', items: new Map(value.values().map((v) => [keyOf(v), v])) };
  if (rs.kind === 'object') {
    const kids = new Map();
    for (const [k, v] of value.entries()) kids.set(keyOf(k), { key: k, node: { t: 'val', value: v } });
    return { t: 'pobj', kids };
  }
  return { t: 'val', value };
}

// ---- the fragment of one rule set ----

const activeStacks = new WeakMap();
const fragmentCache = new WeakMap();

function stackOf(ctx) {
  let stack = activeStacks.get(ctx);
  if (stack === undefined) {
    stack = [];
    activeStacks.set(ctx, stack);
  }
  return stack;
}

const IDENT_SEG = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

// A rule's head as OPA writes it in a message: `data.test.p[q].r`, package included.
function ruleLabel(rule, rs) {
  const segText = (seg) => {
    if (seg.kind === 'Scalar') {
      return typeof seg.value === 'string' && IDENT_SEG.test(seg.value) && !KEYWORDS.includes(seg.value) ? `.${seg.value}` : `[${textOf(seg.value)}]`;
    }
    if (seg.kind === 'Var') return `[${seg.name}]`;
    return `[${seg.text ?? ''}]`;
  };
  let ground = 0;
  while (ground < rule.ref.path.length && rule.ref.path[ground].kind === 'Scalar') ground += 1;
  const pkg = rs.path.slice(0, rs.path.length - 1 - ground);
  const pkgText = pkg.map((v) => (typeof v === 'string' && IDENT_SEG.test(v) && !KEYWORDS.includes(v)
    ? `.${v}` : `[${textOf(v)}]`)).join('');
  const head = rule.ref.head.name;
  const headText = IDENT_SEG.test(head) && !KEYWORDS.includes(head) ? `.${head}` : `[${textOf(head)}]`;
  return `data${pkgText}${headText}${rule.ref.path.map(segText).join('')}`;
}

function setLabel(rs) {
  if (rs.kind !== 'ref' || rs.rules.length === 0) return refPathText(rs.path);
  return ruleLabel(rs.rules[0], rs);
}

function enterRule(rs, ctx) {
  const stack = stackOf(ctx);
  const at = stack.indexOf(rs);
  if (at !== -1) {
    const cycle = [...stack.slice(at), rs].map(setLabel).join(' -> ');
    throw regoError(CODES.recursion, `rule ${setLabel(rs)} is recursive: ${cycle}`);
  }
  stack.push(rs);
  return stack;
}

function cachedFragment(ctx, rs) {
  const byRs = fragmentCache.get(ctx);
  return byRs?.get(rs);
}

function storeFragment(ctx, rs, frag) {
  let byRs = fragmentCache.get(ctx);
  if (byRs === undefined) {
    byRs = new Map();
    fragmentCache.set(ctx, byRs);
  }
  byRs.set(rs, frag);
}

// The whole fragment of the ref rule set `rs` under `ctx`: its rules' contributions, then
// the documents of the tree nodes under its node, each merged at its own key.
export function fragmentOf(rs, ctx) {
  const cached = cachedFragment(ctx, rs);
  if (cached !== undefined) return cached;
  const stack = enterRule(rs, ctx);
  try {
    const root = newObj();
    for (const { path, leaf } of contributionsOf(rs, ctx)) insertPath(root, path, leaf);
    const node = treeNodeAt(ctx.program.tree, rs.path);
    if (node !== undefined) {
      for (const child of node.children.values()) {
        const frag = childFragment(child, ctx);
        if (frag === undefined) continue;
        mergeChildInto(root, child.key, frag);
      }
    }
    storeFragment(ctx, rs, root);
    return root;
  } finally {
    stack.pop();
  }
}

/** The whole value of the ref rule set `rs` under `ctx`: an object, empty when no rule answers. */
export function refValue(rs, ctx) {
  return fragValue(fragmentOf(rs, ctx));
}

// The fragment of the subtree at the one ground `key` of `rs`: only the contributions whose
// first tail segment is that key, and only the tree node at that key.
function fragmentAtKey(rs, key, ctx) {
  const stack = enterRule(rs, ctx);
  try {
    let root;
    for (const { path, leaf } of contributionsOf(rs, ctx)) {
      if (path.length === 0 || !equal(path[0], key)) continue;
      const rest = path.slice(1);
      if (rest.length === 0) {
        root = mergeFrag(root, leaf);
      } else {
        if (root === undefined) root = newObj();
        if (root.t !== 'obj' && root.t !== 'pobj') throw conflict();
        insertPath(root, rest, leaf);
      }
    }
    const node = treeNodeAt(ctx.program.tree, [...rs.path, key]);
    if (node !== undefined) {
      const frag = childFragment(node, ctx);
      if (frag !== undefined) root = mergeFrag(root, frag);
    }
    return root;
  } finally {
    stack.pop();
  }
}

/** The value of the ref rule set `rs` at the one ground `key`, or undefined. */
export function refLookup(rs, key, ctx) {
  const frag = fragmentAtKey(rs, key, ctx);
  return frag === undefined ? undefined : fragValue(frag);
}

defineRule('ref', { value: refValue, lookup: refLookup });

// ---- compile-time recursion: a cycle through a ref rule set is OPA's evaluation-time error ----
//
// The landed compiler reports a cycle it can see statically, but OPA's compiler does not see
// through a ref head: it reports the cycle at evaluation, naming the rule's full head
// (`rule data.test.p[q].r is recursive: ...`). So a static recursion error whose cycle runs
// through a ref rule set is suppressed here, and the evaluation above raises OPA's own error.

function pathKeys(text) {
  if (!text.startsWith('data')) return null;
  const keys = [];
  let i = 4;
  while (i < text.length) {
    if (text[i] === '.') {
      const m = /^[a-zA-Z_][a-zA-Z0-9_]*/.exec(text.slice(i + 1));
      if (m === null) return null;
      keys.push(m[0]);
      i += 1 + m[0].length;
    } else if (text[i] === '[') {
      const close = text.indexOf(']', i);
      if (close < 0) return null;
      try {
        keys.push(parseJSON(text.slice(i + 1, close)));
      } catch {
        return null;
      }
      i = close + 1;
    } else {
      return null;
    }
  }
  return keys;
}

onStageError((stage, error, program) => {
  if (stage !== 'modules' || error?.code !== CODES.recursion) return false;
  const message = error.message ?? '';
  const m = /^rule \S+ (may be recursive|is recursive): (.+)$/.exec(message);
  if (m === null) return false;
  const [, kind, rest] = m;
  const cyclePart = rest.split(' (')[0];
  const parts = cyclePart.split(' -> ').map((s) => s.trim());
  if (parts.some((p) => p === '')) return false;
  const labels = [];
  let hasRef = false;
  for (const part of parts) {
    const keys = pathKeys(part);
    if (keys === null) return false;
    const node = nodeAt(program.tree, keys);
    if (node?.rules?.kind === 'ref') {
      hasRef = true;
      labels.push(setLabel(node.rules));
    } else {
      labels.push(part);
    }
  }
  if (!hasRef) return false;
  // A may-cycle is decided at evaluation, as OPA decides it: suppress the static error and
  // let the evaluation raise OPA's error if the cycle is really taken.
  if (kind === 'may be recursive') return true;
  // A definite cycle through a ref rule set is OPA's evaluation-time error, named by the
  // rule's full head; the static message names the rule set, so rewrite the ref labels
  // in place and let the corrected error stand.
  error.message = `rule ${labels[0]} ${kind}: ${labels.join(' -> ')}${rest.slice(cyclePart.length)}`;
  return false;
});

// The registry's rule entry for kind 'ref', when it is this leaf's (not the seed stub).
export function refEntry() {
  const entry = ruleOf('ref');
  return entry !== null && typeof entry === 'object' ? entry : null;
}
