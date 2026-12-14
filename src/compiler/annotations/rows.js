// L095-annotations: the row of each statement of a parsed module, the package, each import and each rule, which OPA
// keeps as its location and attaches a METADATA block by (statementBelow). A rule node carries its line; the package
// and the imports do not, so their rows are read again from the module's text, which runs from its `package` keyword
// to its last token, and put back in place by the offset between that text's lines and the source's.

import { tokenize } from '../../lexer/lexer.js';

/** The line of the first token of the module's text, in the source, minus one: found by its first rule's text. */
function offsetByRule(module, tokens) {
  const [first] = module.rules;
  if (first === undefined) return null;
  const token = tokens.find((t, i) => i > 0 && t.type !== 'eof' && module.text.startsWith(first.text, t.start));
  return token === undefined ? null : first.line - token.line;
}

/** The offset found by the comments inside the module's text, which are a run of the module's comments. */
function offsetByComments(module, inner) {
  const all = module.comments;
  if (inner.length === 0) return null;
  for (let k = 0; k + inner.length <= all.length; k += 1) {
    if (inner.every((c, i) => all[k + i].text === c.text && (i === 0 || all[k + i].col === c.col))) {
      return all[k].line - inner[0].line;
    }
  }
  return null;
}

/**
 * The offset of a module with no rule and no comment inside its text, where the source no longer says which of its
 * comments stand before the package and which after the last import: a source whose first line is a comment opens
 * with them, so all stand before; otherwise the package opens the source and all stand after.
 */
function offsetByGaps(module) {
  const { comments } = module;
  if (comments.length === 0 || comments[0].line !== 1) return 0;
  return comments[comments.length - 1].line;
}

/** The lines of the module text's import statements: `import` keywords that are no ref segment. */
function importLines(tokens, count) {
  const lines = [];
  tokens.forEach((t, i) => {
    const segment = tokens[i - 1]?.value === '.' || tokens[i + 1]?.value === '.';
    if (lines.length < count && t.type === 'keyword' && t.value === 'import' && !segment) lines.push(t.line);
  });
  return lines;
}

/** The module's statements, {row, kind, node} with kind 'package', 'import' or 'rule', in order of row. */
export function statementsOf(module) {
  const { tokens, comments } = tokenize(module.text);
  const offset = offsetByRule(module, tokens) ?? offsetByComments(module, comments) ?? offsetByGaps(module);
  const statements = [{ row: 1 + offset, kind: 'package', node: module.package }];
  importLines(tokens, module.imports.length).forEach((line, i) => {
    statements.push({ row: line + offset, kind: 'import', node: module.imports[i] });
  });
  for (const rule of module.rules) statements.push({ row: rule.line, kind: 'rule', node: rule });
  return statements.sort((a, b) => a.row - b.row);
}
