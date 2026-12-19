# L067-json-unmarshal

`json.unmarshal(text)` / `json.is_valid(text)`: core JSON reader (number text kept, repeated key last wins, lone surrogate U+FFFD); numbers beyond about 10^30102 fail unmarshal, nesting cap 10000; is_valid is syntax-only and false for non-strings. Exports `unmarshal(name, text)`.
