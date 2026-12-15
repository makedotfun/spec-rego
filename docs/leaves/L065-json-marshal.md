# L065-json-marshal: json.marshal

`json.marshal(x)` as OPA v1.23.0's builtin: the value is turned into plain JSON data as `ast.JSON` does and
written with Go's `encoding/json` Marshal, HTML escaping on. A set is an array of its elements in compare()
order; an object is a JSON object whose output keys are strings — a string key as itself, any other key as the
JSON text of that key — written in string order, with the later entry standing when two keys land on one output
key (`{1: "a", "1": "b"}` marshals as `{"1":"b"}`); a number keeps its own text, so big integers and a written
`1.0` survive. Strings escape as Go escapes them: `<`, `>` and `&` as `\u003c`, `\u003e` and `\u0026`, U+2028
and U+2029 as `\u2028` and `\u2029`, `"` and `\` backslashed, `\n`, `\r` and `\t` short, every other control
character as `\u00xx`, and a character that is not valid UTF-8 as `\ufffd`; everything else is written as itself.
The operand is `any`, so no operand is refused. `marshal(value)` is exported for L066-json-marshal-options.
