# L066-json-marshal-options

`json.marshal_with_options(value, options)`: `pretty` defaults on when `prefix`/`indent` is given (indent default tab, prefix default ""); pretty output is Go's MarshalIndent, empty containers compact; unknown option key is a type error naming the key.
