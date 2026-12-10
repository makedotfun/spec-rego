import { refOf, scalar } from './terms.js';

function pathRef(p) {
  const t = p.next();
  if (!['ident', 'keyword'].includes(t.type)) p.fail('expected a reference');
  const ref = refOf(t.value);
  while (p.at('.') || p.at('[')) {
    if (p.accept('.')) {
      const field = p.next();
      if (!['ident', 'keyword'].includes(field.type)) p.fail('expected a field');
      ref.path.push(scalar(field.value));
    }
    else { p.next(); ref.path.push(p.parseTerm()); p.expect(']'); }
  }
  return ref;
}

export function moduleOf(p, index) {
  const start = p.expect('package'), pkg = pathRef(p);
  const packageRef = refOf('data', [scalar(pkg.head.name), ...pkg.path]);
  const imports = [], rules = [], logic = [];
  while (p.accept('import')) {
    const from = p.tokens[p.i - 1], path = pathRef(p);
    const alias = p.accept('as') ? p.expect('ident').value : null;
    imports.push({ kind: 'Import', path, alias, text: p.text(from) });
    const name = [path.head.name, ...path.path.map((x) => x.value)].join('.');
    for (const word of ['and', 'or']) {
      if (name === 'rego.v2' || name === `future.keywords.${word}`) logic.push(word);
    }
  }
  p.logic = logic;
  while (!p.at('eof')) { rules.push(ruleOf(p, index)); p.accept(';'); }
  return { kind: 'Module', package: packageRef, imports, rules, logic, comments: p.comments, text: p.text(start) };
}

function ruleOf(p, index, previous = null) {
  const start = p.peek(), isDefault = !!p.accept('default');
  const ref = previous ? previous.ref : pathRef(p);
  let args = previous?.args ?? null;
  if (p.accept('(')) {
    args = [];
    if (!p.at(')')) do args.push(p.parseTerm()); while (p.accept(','));
    p.expect(')');
  }
  let key = null, value = null, assign = false;
  let kind = args ? 'function' : 'complete';
  const dynamic = ref.path.findIndex((x) => x.kind !== 'Scalar');
  if (dynamic >= 0) {
    kind = dynamic === ref.path.length - 1 ? 'object' : 'ref';
    if (kind === 'object') key = ref.path.at(-1);
  }
  if (p.accept('contains')) { if (kind !== 'ref') kind = 'set'; key = p.parseTerm(); }
  if (p.at('=') || p.at(':=')) { assign = p.next().value === ':='; value = p.parseTerm(); }
  let body = [];
  if (p.accept('if')) body = p.accept('{') ? p.parseBody('}') : [p.parseLiteral()];
  else if (p.at('{')) p.fail('a rule body requires if');
  const rule = { kind, default: isDefault, ref, args, key, value, assign, body, else: null,
    module: index, text: p.text(start), line: start.line };
  if (p.accept('else')) rule.else = ruleOf(p, index, rule);
  return rule;
}
