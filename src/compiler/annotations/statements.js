// L095-annotations: where a module's statements stand. The AST gives each rule its line and every comment
// its line and column, but the package and imports carry no line; their rows are recovered from the
// module's text (the source from the package keyword to the last token), whose comments and rule texts
// anchor it to the absolute lines. A METADATA block attaches to the first statement below its first line,
// as OPA's statementBelow has it.

// The module text is scanned here, not lexed: the lexer keeps notes between texts for keyword refs
// (core/keyword-refs.js), and a second lexing of a module would disturb the next module's reading.

const isMetadataComment = (comment) => comment.col === 1
  && comment.text.slice(1).trimStart().startsWith('METADATA');

/**
 * metadataBlocks(comments): each METADATA block of a module: its first comment's line and its YAML lines
 * (the following comments at column 1 on consecutive lines, each with `#` and one following space removed).
 */
export function metadataBlocks(comments) {
  const blocks = [];
  for (let i = 0; i < comments.length;) {
    if (!isMetadataComment(comments[i])) {
      i += 1;
      continue;
    }
    let end = i + 1;
    while (end < comments.length
      && comments[end].col === 1
      && comments[end].line === comments[end - 1].line + 1
      && !isMetadataComment(comments[end])) {
      end += 1;
    }
    blocks.push({
      line: comments[i].line,
      lines: comments.slice(i + 1, end).map((comment) => {
        const text = comment.text.slice(1);
        return text.startsWith(' ') ? text.slice(1) : text;
      }),
    });
    i = end;
  }
  return blocks;
}

// The comments and the package/import keywords of the module text, with their lines in the text; strings
// and comments are passed over, and a keyword behind a dot is a name, not a statement.
function scanText(text) {
  const comments = [];
  const keywords = [];
  let line = 1;
  let lineStart = 0;
  let prev = '';
  for (let i = 0; i < text.length;) {
    const ch = text[i];
    if (ch === '\n') { line += 1; lineStart = i + 1; i += 1; continue; }
    if (ch === '#') {
      let end = text.indexOf('\n', i);
      if (end === -1) end = text.length;
      comments.push({ text: text.slice(i, end), line, col: i - lineStart + 1 });
      i = end;
      continue;
    }
    if (ch === '"' || ch === '`') {
      i += 1;
      while (i < text.length && text[i] !== ch) {
        if (ch === '"' && text[i] === '\\') i += 1;
        if (text[i] === '\n') { line += 1; lineStart = i + 1; }
        i += 1;
      }
      i += 1;
      prev = ch;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let end = i + 1;
      while (end < text.length && /[A-Za-z0-9_]/.test(text[end])) end += 1;
      const word = text.slice(i, end);
      if ((word === 'package' || word === 'import') && prev !== '.') keywords.push({ value: word, line });
      prev = word[word.length - 1];
      i = end;
      continue;
    }
    if (!/\s/.test(ch)) prev = ch;
    i += 1;
  }
  return { comments, keywords };
}

// The offsets (package line minus one) at which the comments inside the module text line up with a run of
// the module's comments, text and column alike.
function commentOffsets(module, textComments) {
  const comments = module.comments ?? [];
  const offsets = new Set();
  if (textComments.length === 0) return offsets;
  for (let j = 0; j + textComments.length <= comments.length; j++) {
    const offset = comments[j].line - textComments[0].line;
    if (offset < 0) continue;
    const aligned = textComments.every((comment, i) => comments[j + i].text === comment.text
      && comments[j + i].col === comment.col
      && comments[j + i].line - comment.line === offset);
    if (aligned) offsets.add(offset);
  }
  return offsets;
}

// The offsets at which every rule's text stands in the module text on the rule's own line.
function ruleOffsets(module) {
  let offsets = null;
  for (const rule of module.rules ?? []) {
    if (typeof rule.line !== 'number' || typeof rule.text !== 'string' || rule.text === '') continue;
    const mine = new Set();
    let at = module.text.indexOf(rule.text);
    while (at !== -1) {
      const relLine = module.text.slice(0, at).split('\n').length;
      if (rule.line - relLine >= 0) mine.add(rule.line - relLine);
      at = module.text.indexOf(rule.text, at + 1);
    }
    offsets = offsets === null ? mine : new Set([...offsets].filter((offset) => mine.has(offset)));
  }
  return offsets ?? new Set();
}

function moduleOffset(module, textComments) {
  const byComments = commentOffsets(module, textComments);
  const byRules = ruleOffsets(module);
  const both = [...byComments].filter((offset) => byRules.has(offset));
  const candidates = both.length > 0 ? both : [...byComments, ...byRules];
  const firstRuleLine = Math.min(...(module.rules ?? []).map((rule) => rule.line ?? Infinity), Infinity);
  const plausible = candidates.filter((offset) => offset + 1 <= firstRuleLine);
  if (plausible.length > 0) return Math.min(...plausible);
  if ((module.rules ?? []).length === 0 && (module.comments ?? []).length > 0) {
    // A package with no rules and no comment inside its text: its blocks are read as standing above the
    // package, the common case the AST cannot tell from a trailing orphan block.
    return module.comments[module.comments.length - 1].line;
  }
  return 0;
}

/**
 * statementRows(module): the rows of the module's package, imports and rules, in source order within each
 * kind: {packageRow, importRows, ruleRows}.
 */
export function statementRows(module) {
  const imports = module.imports ?? [];
  const rules = module.rules ?? [];
  if (typeof module.package.line === 'number' && imports.every((imp) => typeof imp.line === 'number')) {
    return {
      packageRow: module.package.line,
      importRows: imports.map((imp) => imp.line),
      ruleRows: rules.map((rule) => rule.line),
    };
  }
  const { comments: textComments, keywords } = scanText(module.text ?? '');
  const offset = moduleOffset(module, textComments);
  const importTokens = keywords.filter((keyword) => keyword.value === 'import');
  const importRows = importTokens.length === imports.length
    ? importTokens.map((token) => token.line + offset)
    : imports.map((imp, i) => imp.line ?? offset + 2 + i);
  return {
    packageRow: module.package.line ?? offset + 1,
    importRows,
    ruleRows: rules.map((rule) => rule.line ?? offset + 1),
  };
}
