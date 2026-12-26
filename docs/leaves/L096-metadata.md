# L096-metadata

`rego.metadata.rule()` and `rego.metadata.chain()` (DESIGN.md "Compile stages"): `src/builtins/metadata.js` puts every
such call of a rule in place as the value it stands for, as OPA's compiler does before it checks the program. The leaf
reads the METADATA blocks by itself, so it needs no `annotations` stage and reads nothing another leaf leaves on the
program.

- `src/builtins/metadata.js`: the values the calls stand for, and when the checks run again;
- `src/builtins/metadata/rewrite.js`: the calls of a rule put in place, and the calls a local named `rego` hides;
- `src/builtins/metadata/judged.js`: `some x in xs` as OPA's type checker sees it, its errors in OPA's words and order.

The blocks are read by the folder `src/core/annotation-blocks/`, which L095-annotations and L096-metadata share:

- `blocks.js`: the blocks among a module's comments, the statement each stands above, its scope; the annotations of a
  program gathered by rule, package and path, and the block that is redeclared;
- `characters.js`: Go's strings, bytes and spaces, and the characters of a YAML text (UTF-8 in 512-byte buffers, the
  characters YAML refuses);
- `yaml-scanner.js`, `yaml-scan-space.js`, `yaml-scan-scalars.js`: the scanner's tokens (block indentation, simple
  keys, flow indicators, directives, anchors, tags, block, quoted and plain scalars);
- `yaml-parser.js`: the parser's events (libyaml's state machine);
- `yaml.js`: the nodes of the first document and what a scalar resolves to (null, booleans, numbers, timestamps, text);
- `yaml-values.js`: the decoder that fills OPA's `rawAnnotation` (field types, duplicate keys, merge keys, aliases);
- `go-values.js`: OPA's `convertYAMLMapKeyTypes` and `InterfaceToValue` (Go's JSON round trip);
- `fields.js`: the checks of `metadataParser.Parse` (related resources, authors, schemas, compile);
- `texts.js`: a schema path's names that are no string, as OPA's `Term.String` writes them (`_`, `[1, _]`,
  `equal(x, 1)`), and a related resource's URL written back; `go-url.js`: that URL read.

The YAML is read as OPA v1.23.0 reads it, through go.yaml.in/yaml/v3 v3.0.6. A value OPA cannot make into a term when
an annotation is asked for (a timestamp with a zone offset of 24 hours, a map key Go's JSON cannot write) is noted as
the annotation's `fault`, OPA's `rego_compile_error` message, which L096-metadata raises. NaN and the infinities in
`custom` or `labels` are no fault: OPA keeps them as numbers it can never print, and here they stand as 0.

## Notices

The YAML reader, scanner and parser are ported from go.yaml.in/yaml/v3 (readerc.go, scannerc.go, parserc.go), files
that project ported from libyaml and that keep libyaml's MIT licence:

    Copyright (c) 2006-2010 Kirill Simonov
    Copyright (c) 2006-2011 Kirill Simonov

    Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
    documentation files (the "Software"), to deal in the Software without restriction, including without limitation
    the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
    to permit persons to whom the Software is furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all copies or substantial portions of
    the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
    THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
    TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.

The composer, the scalar resolution and the decoder are ported from go.yaml.in/yaml/v3 (decode.go, resolve.go):

    Copyright 2011-2016 Canonical Ltd.

    Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in compliance
    with the License. You may obtain a copy of the License at

        http://www.apache.org/licenses/LICENSE-2.0

    Unless required by applicable law or agreed to in writing, software distributed under the License is distributed
    on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied. See the License for
    the specific language governing permissions and limitations under the License.

The URL text (in `texts.js`) is ported from Go's net/url, under Go's BSD-style licence:

    Copyright 2009 The Go Authors. All rights reserved.

    Redistribution and use in source and binary forms, with or without modification, are permitted provided that the
    following conditions are met:

       * Redistributions of source code must retain the above copyright notice, this list of conditions and the
    following disclaimer.
       * Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the
    following disclaimer in the documentation and/or other materials provided with the distribution.
       * Neither the name of Google LLC nor the names of its contributors may be used to endorse or promote products
    derived from this software without specific prior written permission.

    THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
    INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
    DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
    SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
    SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
    WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
    OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

The checks of OPA's annotations (`fields.js`, `blocks.js`, `texts.js`) follow OPA, Copyright The OPA Authors, under
the Apache License 2.0.
