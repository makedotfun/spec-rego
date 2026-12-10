import { INFIX, ROOT_DOCUMENTS } from '../core/syntax.js';
import { RegoNumber } from '../core/number.js';
import { syntaxOf } from '../core/registry.js';

export const scalar = (value, text = '') => ({ kind: 'Scalar', value, text });
export const variable = (name, text = name) => ({ kind: 'Var', name, text });
export const refOf = (name, path = []) => ({ kind: 'Ref', head: variable(name), path, text: name });
export const callOf = (name, args, infix = null) => ({
  kind: 'Call', fn: refOf(name.split('.')[0], name.split('.').slice(1).map((v) => scalar(v))),
  args, target: null, infix, text: '',
});

export function parseTerm(p, minPower = 0) {
  const start = p.peek();
  let left = operand(p);
  left = p.parseRef(left);
  while (INFIX[p.peek().value]?.power > minPower && !(p.stopPipe && p.at('|'))) {
    const op = p.next().value, info = INFIX[op];
    left = callOf(info.builtin, [left, p.parseTerm(info.power)], op);
  }
  left.text = p.text(start);
  return left;
}

function operand(p) {
  const t = p.next();
  if (t.type === 'keyword' && p.at('.')) return variable(t.value);
  if (t.type === 'number' || t.type === 'string') return scalar(t.value, t.text);
  if (['true', 'false', 'null'].includes(t.value)) return scalar(JSON.parse(t.value), t.text);
  if (t.value === '-') {
    if (p.at('number')) return scalar(new RegoNumber(`-${p.next().text}`));
    return callOf('minus', [scalar(new RegoNumber('0')), p.parseTerm(70)], '-');
  }
  if (t.value === '(') { const term = p.membership(p.parseTerm()); p.expect(')'); return term; }
  if (t.value === '[' || t.value === '{') return collection(p, t.value);
  if (t.type === 'ident' || (t.type === 'keyword' && p.at('.'))) {
    if (t.value === 'set' && p.at('(') && p.peek(1).value === ')') {
      p.next(); p.next(); return { kind: 'SetTerm', items: [], text: 'set()' };
    }
    const name = t.value === '_' ? `_$${p.wild++}` : t.value;
    return ROOT_DOCUMENTS.includes(name) ? refOf(name) : variable(name);
  }
  const extension = syntaxOf('term', t.type);
  if (extension) { p.reset(p.mark() - 1); return extension(p); }
  return p.fail('expected a term');
}

function collection(p, open) {
  const previous = p.stopPipe;
  p.stopPipe = true;
  const result = collectionBody(p, open);
  p.stopPipe = previous;
  return result;
}

function collectionBody(p, open) {
  const close = open === '[' ? ']' : '}';
  const items = [], entries = [];
  let kind = open === '[' ? 'ArrayTerm' : 'SetTerm';
  if (p.accept(close)) return { kind: open === '{' ? 'ObjectTerm' : kind, items, entries, text: '' };
  do {
    const first = p.parseTerm();
    let value = first;
    if (p.accept(':')) { kind = 'ObjectTerm'; value = p.parseTerm(); entries.push([first, value]); }
    else items.push(first);
    if (p.accept('|')) {
      p.stopPipe = false;
      const body = p.parseBody(close);
      return kind === 'ObjectTerm' ? { kind: 'ObjectCompr', key: first, value, body, text: '' }
        : { kind: open === '[' ? 'ArrayCompr' : 'SetCompr', term: first, body, text: '' };
    }
  } while (p.accept(',') && !p.at(close));
  p.expect(close);
  return { kind, items, entries, text: '' };
}

export function parseRef(p, head) {
  let node = head;
  for (;;) {
    if (p.peek().nl) break;
    if (p.accept('.')) {
      const t = p.next();
      if (!['keyword', 'ident'].includes(t.type)) p.fail('expected a field');
      node = append(node, scalar(t.value, t.text));
    } else if (p.accept('[')) { node = append(node, p.parseTerm()); p.expect(']'); }
    else if (p.accept('(')) {
      const args = [];
      if (!p.at(')')) do args.push(p.parseTerm()); while (p.accept(','));
      p.expect(')');
      node = { kind: 'Call', fn: node.kind === 'Ref' ? node : { kind: 'Ref', head: node, path: [], text: node.text },
        args, target: null, infix: null, text: '' };
    } else break;
  }
  return node;
}

function append(node, segment) {
  if (node.kind === 'Ref') { node.path.push(segment); return node; }
  return { kind: 'Ref', head: node, path: [segment], text: '' };
}
