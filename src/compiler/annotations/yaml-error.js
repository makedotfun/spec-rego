// L095-annotations: the error of a METADATA block's YAML, with the YAML line (counted from the line after
// `# METADATA`) it was found on.

export class YamlError extends Error {
  constructor(line, message) {
    super(`yaml: line ${line}: ${message}`);
    this.name = 'YamlError';
    this.line = line;
  }
}
