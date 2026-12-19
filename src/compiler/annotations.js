// L095-annotations: METADATA comment blocks: their YAML, scopes and placement, the annotation errors (DESIGN.md
// "Compile stages" and "Leaves"). The `annotations` stage, as OPA v1.23.0 reads them:
//
// - A block is a comment at column 1 whose text is `METADATA`, and the column-1 comments on the lines immediately
//   after it; their text after the `#` (and one space) is one YAML document (annotations/yaml.js). A METADATA
//   comment at any other column, and one inside a rule body, is an ordinary comment.
// - The block attaches to the statement after it: the package, or a rule. Before an import, or with no statement
//   after it, it is refused. `scope` is rule, document, package or subpackages; omitted, it is the following
//   statement's (package before the package, rule before a rule, document before a rule whose entrypoint is true).
//   Rule and document scopes sit on a rule, package and subpackages on the package; entrypoint: true needs the
//   document or package scope. A document, package or subpackages annotation is declared once per path.
// - The fields are scope, title, description, entrypoint, authors, organizations, related_resources, schemas,
//   compile, custom and labels, each checked for its shape (an author string `Name <email>`, a related resource a
//   URL or {ref, description}, a schema entry {path, schema} / {path, definition} or the one-pair shorthand
//   `input: schema.input`). An unknown field, a wrong shape and bad YAML are refused.
// - What it attaches: each block becomes {annotations, path, line, module} -- annotations the fields as written
//   (scope always present, authors and related_resources normalised to objects, a YAML number a RegoNumber), path
//   the data path it applies to. The wrappers of a rule sit on rule.annotations, the package's on
//   module.annotations, and every wrapper, in file-name order of the modules, on program.annotations: what
//   L096-metadata's rego.metadata.rule and rego.metadata.chain read.
// - Errors: OPA parses annotations with the module, so a malformed block, a wrong shape and a scope that does not
//   fit its statement are rego_parse_error (a case compares that code alone, DESIGN.md "Errors"); a document,
//   package or subpackages annotation declared twice for one path is the compiler's, rego_compile_error. Every
//   block's error is reported, in file-name order.

import { CODES, compileErrors } from '../core/errors.js';
import { num } from '../core/number.js';
import { defineStage } from '../core/registry.js';
import { isYamlMap, parseYaml, yamlPairs } from './annotations/yaml.js';

const SCOPES = ['rule', 'document', 'package', 'subpackages'];
const FIELDS = new Set([
  'scope', 'title', 'description', 'entrypoint', 'authors', 'organizations', 'related_resources', 'schemas',
  'compile', 'custom', 'labels',
]);

const isNumber = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !isYamlMap(v) && 'yamlNumber' in v;

// A YAML value as the annotation keeps it: numbers exact, mappings plain objects of string keys.
function plain(v) {
  if (isNumber(v)) return num(v.yamlNumber);
  if (Array.isArray(v)) return v.map(plain);
  if (isYamlMap(v)) {
    const out = {};
    for (const [k, value] of yamlPairs(v)) out[String(isNumber(k) ? k.yamlNumber : k)] = plain(value);
    return out;
  }
  return v;
}

class Refusal extends Error {}

// The fields of one block, checked; `fail(message)` refuses the block. Null fields are absent, as YAML reads them
// into OPA's struct.
function checkFields(doc, fail) {
  if (!isYamlMap(doc)) fail('expected METADATA block to be a mapping');
  const raw = new Map();
  for (const [k, v] of yamlPairs(doc)) {
    if (typeof k !== 'string') fail('annotation field name must be a string');
    if (!FIELDS.has(k)) fail(`field ${k} not found in type ast.rawAnnotation`);
    if (v !== null) raw.set(k, v);
  }
  const out = {};
  const str = (name) => {
    const v = raw.get(name);
    if (v === undefined) return undefined;
    if (typeof v !== 'string') fail(`${name} annotation must be a string`);
    return v;
  };
  const list = (name) => {
    const v = raw.get(name);
    if (v === undefined) return undefined;
    if (!Array.isArray(v)) fail(`${name} annotation must be a list`);
    return v;
  };
  const fieldsOf = (v, allowed, what) => {
    if (!isYamlMap(v)) fail(`${what} must be a mapping`);
    const got = new Map();
    for (const [k, value] of yamlPairs(v)) {
      if (typeof k !== 'string' || !allowed.includes(k)) fail(`field ${String(k)} not found in ${what}`);
      if (value !== null) got.set(k, value);
    }
    return got;
  };
  const url = (v, what) => {
    if (typeof v !== 'string') fail(`${what} must be a string`);
    let parsed;
    try { parsed = new URL(v); } catch { fail(`invalid URL ${JSON.stringify(v)}`); }
    if (parsed.protocol === '') fail(`invalid URL ${JSON.stringify(v)}`);
    return v;
  };

  const scope = str('scope');
  if (scope !== undefined && !SCOPES.includes(scope)) {
    fail(`invalid annotation scope ${JSON.stringify(scope)}, must be one of ${SCOPES.join(', ')}`);
  }
  if (scope !== undefined) out.scope = scope;
  for (const name of ['title', 'description']) {
    const v = str(name);
    if (v !== undefined) out[name] = v;
  }
  if (raw.has('entrypoint')) {
    if (typeof raw.get('entrypoint') !== 'boolean') fail('entrypoint annotation must be a boolean');
    out.entrypoint = raw.get('entrypoint');
  }
  const authors = list('authors');
  if (authors !== undefined) {
    out.authors = authors.map((a) => {
      if (typeof a === 'string') {
        const m = /^\s*(.*?)\s*(?:<([^<>]+)>)?\s*$/.exec(a);
        const author = {};
        if (m[1] !== '') author.name = m[1];
        if (m[2] !== undefined && m[2].trim() !== '') author.email = m[2].trim();
        if (author.name === undefined && author.email === undefined) fail('author annotation must have a name or an email');
        return author;
      }
      const got = fieldsOf(a, ['name', 'email'], 'author annotation');
      const author = {};
      for (const k of ['name', 'email']) {
        if (got.has(k)) {
          if (typeof got.get(k) !== 'string') fail(`author ${k} must be a string`);
          author[k] = got.get(k);
        }
      }
      if (author.name === undefined && author.email === undefined) fail('author annotation must have a name or an email');
      return author;
    });
  }
  const organizations = list('organizations');
  if (organizations !== undefined) {
    out.organizations = organizations.map((o) => {
      if (typeof o !== 'string') fail('organizations annotation must be a list of strings');
      return o;
    });
  }
  const related = list('related_resources');
  if (related !== undefined) {
    out.related_resources = related.map((r) => {
      if (typeof r === 'string') return { ref: url(r, 'related resource') };
      const got = fieldsOf(r, ['ref', 'description'], 'related resource annotation');
      if (!got.has('ref')) fail('related resource annotation must have a ref');
      const entry = { ref: url(got.get('ref'), 'related resource ref') };
      if (got.has('description')) {
        if (typeof got.get('description') !== 'string') fail('related resource description must be a string');
        entry.description = got.get('description');
      }
      return entry;
    });
  }
  const schemas = list('schemas');
  if (schemas !== undefined) {
    out.schemas = schemas.map((s) => {
      if (!isYamlMap(s)) fail('schemas annotation must be a list of mappings');
      const pairs = yamlPairs(s).filter(([, v]) => v !== null);
      const keys = pairs.map(([k]) => k);
      if (keys.includes('path') || keys.includes('schema') || keys.includes('definition')) {
        const got = fieldsOf(s, ['path', 'schema', 'definition'], 'schema annotation');
        if (!got.has('path') || typeof got.get('path') !== 'string') fail('schema annotation must have a path');
        const entry = { path: got.get('path') };
        if (got.has('schema')) {
          if (typeof got.get('schema') !== 'string') fail('schema annotation schema must be a string');
          entry.schema = got.get('schema');
        }
        if (got.has('definition')) entry.definition = plain(got.get('definition'));
        if (entry.schema === undefined && entry.definition === undefined) {
          fail('schema annotation must have a schema or a definition');
        }
        return entry;
      }
      if (pairs.length !== 1 || typeof pairs[0][0] !== 'string') {
        fail('schema annotation must be a single path to schema mapping');
      }
      const [path, value] = pairs[0];
      if (typeof value === 'string') return { path, schema: value };
      if (isYamlMap(value)) return { path, definition: plain(value) };
      fail('schema annotation value must be a schema reference or a definition');
      return null;
    });
  }
  if (raw.has('compile')) {
    const got = fieldsOf(raw.get('compile'), ['unknowns', 'mask_rule'], 'compile annotation');
    const compile = {};
    if (got.has('unknowns')) {
      if (!Array.isArray(got.get('unknowns')) || got.get('unknowns').some((u) => typeof u !== 'string')) {
        fail('compile unknowns must be a list of strings');
      }
      compile.unknowns = [...got.get('unknowns')];
    }
    if (got.has('mask_rule')) {
      if (typeof got.get('mask_rule') !== 'string') fail('compile mask_rule must be a string');
      compile.mask_rule = got.get('mask_rule');
    }
    out.compile = compile;
  }
  for (const name of ['custom', 'labels']) {
    if (raw.has(name)) {
      if (!isYamlMap(raw.get(name))) fail(`${name} annotation must be a mapping`);
      out[name] = plain(raw.get(name));
    }
  }
  return out;
}

// The METADATA blocks of a module: each {line, endLine, yaml} in source order. A block's YAML lines are the
// column-1 comments on the consecutive lines after the METADATA line.
function blocksOf(module) {
  const comments = module.comments ?? [];
  const blocks = [];
  for (let i = 0; i < comments.length; i++) {
    const c = comments[i];
    if (c.col !== 1 || !/^#\s*METADATA\s*$/.test(c.text)) continue;
    const yamlLines = [];
    let endLine = c.line;
    for (let j = i + 1; j < comments.length; j++) {
      const next = comments[j];
      if (next.col !== 1 || next.line !== endLine + 1) break;
      if (/^#\s*METADATA\s*$/.test(next.text)) break;
      yamlLines.push(next.text.replace(/^# ?/, ''));
      endLine = next.line;
      i = j;
    }
    blocks.push({ line: c.line, endLine, yaml: yamlLines.join('\n'), firstText: c.text, yamlLines: comments.slice(i - yamlLines.length + 1, i + 1).map((x) => x.text) });
  }
  return blocks;
}

// The line the package statement sits on, derived from the rules: module.text starts at the package and each rule
// knows its line, so the offset that puts every rule's head on its own line of the text is the package's line.
// Null when the module has no rules (the block is then found in the text by its own lines, or stands before the
// package).
function packageLineOf(module, textLines) {
  const rules = module.rules ?? [];
  if (rules.length === 0) return null;
  const head = (rule) => (rule.text ?? '').split('\n')[0].trimEnd();
  const first = rules[0];
  for (let i = 0; i < textLines.length; i++) {
    if (!textLines[i].trimStart().startsWith(head(first)) || head(first) === '') continue;
    const offset = first.line - i;
    if (offset < 1) continue;
    const fits = rules.every((r) => {
      const l = textLines[r.line - offset];
      return l !== undefined && l.trimStart().startsWith(head(r));
    });
    if (fits) return offset;
  }
  return null;
}

// Where a block sits in the module's text (which starts at the package statement): the brace depth there and the
// next code line after it, or null when the block stands before the package.
function locate(module, block, textLines, packageLine) {
  let at = -1;
  if (packageLine !== null) {
    if (block.line < packageLine) return null;
    at = block.line - packageLine;
    if (textLines[at] === undefined || !/^#\s*METADATA\s*$/.test(textLines[at].trim())) return null;
  } else {
    const wanted = [block.firstText, ...block.yamlLines];
    outer: for (let i = 0; i + wanted.length <= textLines.length; i++) {
      for (let j = 0; j < wanted.length; j++) if (textLines[i + j] !== wanted[j]) continue outer;
      at = i;
      break;
    }
    if (at < 0) return null;
  }
  let depth = 0;
  for (let i = 0; i < at; i++) depth += braceDelta(textLines[i]);
  let next = null;
  for (let i = at + 1; i < textLines.length; i++) {
    const t = textLines[i].trim();
    if (t === '' || t.startsWith('#')) continue;
    next = t;
    break;
  }
  return { depth, next };
}

// The brace balance of a source line, strings and comments set aside.
function braceDelta(line) {
  let delta = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '#') break;
    if (c === '"' || c === '`') {
      const quote = c;
      for (i++; i < line.length && line[i] !== quote; i++) if (quote === '"' && line[i] === '\\') i++;
      continue;
    }
    if (c === '{') delta++;
    else if (c === '}') delta--;
  }
  return delta;
}

const packagePath = (module) => module.package.path.map((seg) => seg.value);
const rulePath = (module, rule) => {
  const path = [...packagePath(module), rule.ref.head.name];
  for (const seg of rule.ref.path) {
    if (seg.kind !== 'Scalar') break;
    path.push(seg.value);
  }
  return path;
};
const pathKey = (path) => path.map((seg) => `${typeof seg}:${String(seg?.text ?? seg)}`).join('\0');
const pathText = (path) => `data${path.map((seg) => (typeof seg === 'string' && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(seg) ? `.${seg}` : `[${JSON.stringify(String(seg?.text ?? seg))}]`)).join('')}`;

/**
 * parseAnnotations(program): the `annotations` stage. Reads each module's METADATA blocks, checks them, and
 * attaches them (rule.annotations, module.annotations, program.annotations). Throws one RegoError holding every
 * refusal, in file-name order of the modules.
 */
export function parseAnnotations(program) {
  const modules = program.modules ?? [];
  const order = modules.map((_, i) => i)
    .sort((a, b) => (`module-${a}.rego` < `module-${b}.rego` ? -1 : a - b));
  const parseErrs = [];
  const compileErrs = [];
  const all = [];
  const declared = new Map(); // scope + path -> the wrapper that declared it, for the once-per-path scopes

  for (const index of order) {
    const module = modules[index];
    module.annotations = [];
    for (const rule of module.rules ?? []) rule.annotations = [];
    const textLines = (module.text ?? '').split('\n').map((l) => l.replace(/\r$/, ''));
    const packageLine = packageLineOf(module, textLines);
    for (const block of blocksOf(module)) {
      const fail = (message) => { throw new Refusal(message); };
      try {
        const where = locate(module, block, textLines, packageLine);
        if (where !== null && where.depth > 0) continue; // inside a rule body: an ordinary comment
        if (block.yaml.trim() === '') fail('expected METADATA block, found whitespace');
        let doc;
        try {
          doc = parseYaml(block.yaml);
        } catch (e) {
          if (e !== null && typeof e === 'object' && 'yamlLine' in e) fail(`yaml: line ${e.yamlLine}: ${e.message}`);
          throw e;
        }
        const annotations = checkFields(doc, fail);

        // The statement the block attaches to.
        let target;
        let rule = null;
        if (where === null) {
          target = 'package';
        } else if (where.next === null) {
          fail('annotations must be attached to a package or a rule');
        } else if (/^import\s/.test(where.next)) {
          fail('annotations must be attached to a package or a rule');
        } else {
          target = 'rule';
          rule = (module.rules ?? []).find((r) => r.line > block.endLine) ?? null;
          if (rule === null) fail('annotations must be attached to a package or a rule');
        }

        if (annotations.scope === undefined) {
          annotations.scope = target === 'package'
            ? 'package'
            : annotations.entrypoint === true ? 'document' : 'rule';
        }
        const { scope } = annotations;
        if ((scope === 'rule' || scope === 'document') && target !== 'rule') {
          fail(`annotation scope ${JSON.stringify(scope)} must be attached to a rule`);
        }
        if ((scope === 'package' || scope === 'subpackages') && target !== 'package') {
          fail(`annotation scope ${JSON.stringify(scope)} must be attached to a package`);
        }
        if (annotations.entrypoint === true && scope !== 'document' && scope !== 'package') {
          fail(`entrypoint annotation must have scope "document" or "package", got ${JSON.stringify(scope)}`);
        }

        const path = target === 'package' ? packagePath(module) : rulePath(module, rule);
        const wrapper = { annotations, path, line: block.line, module: index };
        if (scope === 'document' || scope === 'package' || scope === 'subpackages') {
          const key = `${scope}\0${pathKey(path)}`;
          if (declared.has(key)) {
            compileErrs.push({
              code: CODES.compile,
              message: `annotation with scope ${JSON.stringify(scope)} already declared for ${pathText(path)}`,
            });
            continue;
          }
          declared.set(key, wrapper);
        }
        all.push(wrapper);
        if (target === 'package') module.annotations.push(wrapper);
        else rule.annotations.push(wrapper);
      } catch (e) {
        if (e instanceof Refusal) parseErrs.push({ code: CODES.parse, message: e.message });
        else throw e;
      }
    }
  }
  program.annotations = all;
  if (parseErrs.length > 0) throw compileErrors(parseErrs);
  if (compileErrs.length > 0) throw compileErrors(compileErrs);
  return program;
}

defineStage('annotations', parseAnnotations);
