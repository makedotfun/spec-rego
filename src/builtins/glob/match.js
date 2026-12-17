// L079-glob: compiles the gobwas/glob matcher tree into an equivalent JavaScript regular
// expression. A literal/class matches one Unicode code point; `?` is one non-separator code
// point, `*` any run of non-separators, `**` any run of code points (OPA v1.23.0 compiles
// gobwas/glob without Compiler.Globstar, so `**` never crosses segments specially).

import { parseGlob } from './parse.js';

function hex(cp) {
  return `\\u{${cp.toString(16)}}`;
}

function classRunes(cps) {
  return cps.map(hex).join('');
}

function sepClass(seps) {
  if (seps.length === 0) return '';
  return classRunes(seps);
}

function nodeSource(node, seps) {
  switch (node.kind) {
    case 'void':
      return '';
    case 'text':
      return classRunes([...node.text].map((ch) => ch.codePointAt(0)));
    case 'single':
      return seps.length === 0 ? '[\\s\\S]' : `[^${sepClass(seps)}]`;
    case 'star':
      return seps.length === 0 ? '[\\s\\S]*' : `[^${sepClass(seps)}]*`;
    case 'super':
      return '[\\s\\S]*';
    case 'range': {
      const range = `${hex(node.lo)}-${hex(node.hi)}`;
      return node.not ? `[^${range}]` : `[${range}]`;
    }
    case 'set': {
      if (node.chars.size === 0) return node.not ? '[\\s\\S]' : '[^\\s\\S]';
      const body = classRunes([...node.chars]);
      return node.not ? `[^${body}]` : `[${body}]`;
    }
    case 'multi':
      return node.children.map((c) => nodeSource(c, seps)).join('');
    case 'alt':
      return `(?:${node.children.map((c) => `(?:${nodeSource(c, seps)})`).join('|')})`;
    default:
      return '';
  }
}

export function compileGlob(pattern, separators) {
  const ast = parseGlob(pattern);
  const seps = [...new Set(separators.map((ch) => ch.codePointAt(0)))];
  const source = `^(?:${nodeSource(ast, seps)})(?![\\s\\S])`;
  return new RegExp(source, 'u');
}
