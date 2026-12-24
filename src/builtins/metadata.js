// L096-metadata: rego.metadata.rule, rego.metadata.chain. OPA rewrites each call in a rule at compile time to the
// annotation object (rule) or chain (chain) of the rule it stands in; a call in the query is left alone and is
// undefined. Here the annotations stage (L095) leaves its set on the program, and once every stage has passed each
// call in a rule is stamped with its value, which the Call intercept answers. The chain is the rule's own
// rule-scoped annotations, closest first (or one bare entry for the rule when it has none), then the document
// annotation for its path, the package annotation, and the subpackages annotations of its package's prefixes,
// closest first. rego.metadata.rule is the rule's first rule-scoped annotation, or the empty object.

import { afterStages } from '../core/compile.js';
import { intercept, match } from '../core/eval.js';
import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_OBJECT, arrayOf, keyOf, objectOf } from '../core/value.js';

const isYamlNumber = (v) => v !== null && typeof v === 'object' && !(v instanceof Map) && !Array.isArray(v)
  && typeof v.text === 'string' && Object.keys(v).length === 1;

// A YAML value of an annotation (custom, labels, a schema definition) as a Rego value.
function valueOf(v) {
  if (v instanceof Map) return objectOf([...v].map(([k, x]) => [k, valueOf(x)]));
  if (Array.isArray(v)) return arrayOf(v.map(valueOf));
  if (isYamlNumber(v)) return num(v.text);
  return v;
}

const pairs = (entries) => objectOf(entries.filter(([, v]) => v !== undefined));
const when = (cond, value) => (cond ? value : undefined);

// An annotation as OPA's toTerm object: only the fields it sets, scope always.
function annotationValue(a) {
  return pairs([
    ['scope', a.scope],
    ['title', when(a.title !== '', a.title)],
    ['entrypoint', when(a.entrypoint, true)],
    ['description', when(a.description !== '', a.description)],
    ['organizations', when(a.organizations.length > 0, arrayOf(a.organizations))],
    ['related_resources', when(a.relatedResources.length > 0, arrayOf(a.relatedResources.map((rr) => pairs([
      ['ref', when(rr.ref !== '', rr.ref)],
      ['description', when(rr.description !== '', rr.description)],
    ]))))],
    ['authors', when(a.authors.length > 0, arrayOf(a.authors.map((author) => pairs([
      ['name', when(author.name !== '', author.name)],
      ['email', when(author.email !== '', author.email)],
    ]))))],
    ['schemas', when(a.schemas.length > 0, arrayOf(a.schemas.map((s) => pairs([
      ['path', arrayOf(s.path)],
      ['schema', when(s.schema !== null, s.schema === null ? undefined : arrayOf(s.schema))],
      ['definition', when(s.definition !== null, s.definition === null ? undefined : valueOf(s.definition))],
    ]))))],
    ['custom', when(a.custom !== null, a.custom === null ? undefined : valueOf(a.custom))],
    ['labels', when(a.labels !== null, a.labels === null ? undefined : valueOf(a.labels))],
  ]);
}

const segmentValue = (seg) => (typeof seg === 'string' ? seg : seg === null ? 'null' : typeof seg === 'object' ? seg.text : String(seg));
const pathValue = (path) => arrayOf(path.map(segmentValue));
const pathKey = (path) => path.map((seg) => keyOf(seg)).join('\u0000');
const entryOf = (a) => objectOf([['annotations', annotationValue(a)], ['path', pathValue(a.path)]]);

// A rule's document path and its package's, as the annotations stage computed them for its targets.
function pathsOf(module, rule) {
  const pkg = module.package.path.map((seg) => seg.value);
  const path = [...pkg, rule.ref.head.name];
  for (const seg of rule.ref.path) {
    if (seg.kind !== 'Scalar') break;
    path.push(seg.value);
  }
  return { pkg, path };
}

function chainOf(set, module, rule) {
  const { pkg, path } = pathsOf(module, rule);
  const own = [...(set?.byRule.get(rule) ?? [])].sort((a, b) => b.line - a.line);
  const entries = own.length > 0 ? own.map(entryOf) : [objectOf([['path', pathValue(path)]])];
  const document = set?.document.get(pathKey(path));
  if (document !== undefined) entries.push(entryOf(document));
  const pkgAnn = set?.package.get(pathKey(pkg));
  if (pkgAnn !== undefined) entries.push(entryOf(pkgAnn));
  const subs = [];
  for (let i = 1; i <= pkg.length; i += 1) {
    const ann = set?.subpackages.get(pathKey(pkg.slice(0, i)));
    if (ann !== undefined) subs.push(ann);
  }
  entries.push(...subs.reverse().map(entryOf));
  return arrayOf(entries);
}

function ruleOf(set, rule) {
  const own = [...(set?.byRule.get(rule) ?? [])].sort((a, b) => a.line - b.line);
  return own.length > 0 ? annotationValue(own[0]) : EMPTY_OBJECT;
}

// Every metadata call in `node`, stamped with `values` by builtin name.
function stamp(node, values, seen = new Set()) {
  if (node === null || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const item of node) stamp(item, values, seen);
    return;
  }
  if (node.kind === 'Call' && node.target?.kind === 'builtin' && node.target.name in values) {
    node.metadata = values[node.target.name];
  }
  for (const [key, value] of Object.entries(node)) {
    if (key !== 'target' && key !== 'metadata') stamp(value, values, seen);
  }
}

afterStages((program) => {
  const set = program.annotations;
  for (const module of program.modules) {
    for (const rule of module.rules) {
      for (let r = rule; r !== null && r !== undefined; r = r.else) {
        stamp([r.ref, r.args, r.key, r.value, r.body], {
          'rego.metadata.rule': ruleOf(set, r),
          'rego.metadata.chain': chainOf(set, module, r),
        });
      }
    }
  }
});

// A stamped call answers its value (or matches it against the output argument); an unstamped one, in the query,
// is the builtin below: undefined, as OPA leaves it.
intercept('node', 'Call', (call, env, next) => {
  if (call.metadata === undefined) return next();
  return (function* stamped() {
    if (call.args.length === 0) yield [call.metadata, env];
    else if (call.args.length === 1) {
      for (const e of match(call.args[0], call.metadata, env)) yield [true, e];
    }
  })();
});

defineBuiltin('rego.metadata.rule', { fn: () => undefined });
defineBuiltin('rego.metadata.chain', { fn: () => undefined });
