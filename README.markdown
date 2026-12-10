This is a streaming JSON parser.  For a simpler, sax-based version see this gist: https://gist.github.com/1821394

The MIT License (MIT)
Copyright (c) 2011-2012 Tim Caswell

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Usage

```js
var Parser = require('jsonparse');

var p = new Parser();

p.onValue = function (value) {
  // `this` is the parser instance; this.stack tracks open objects/arrays.
  console.log(value);
};

p.onError = function (err) {
  throw err; // the default onError already throws
};

p.write(chunk); // feed a chunk of a JSON stream (a string or a Buffer)
p.end();        // tell the parser that no more input will arrive
```

`end()` explicitly closes the input. A JSON number is only finalized when a
byte that cannot be part of it arrives, so a complete root number sitting at
the very end of the input (for example the whole document `1`, or the last
number of a chunked stream) is delivered by `end()` through `onValue` exactly
once. Values terminated by their closing byte (strings, `true`/`false`/
`null`, objects and arrays) are already delivered during `write()` and are
not emitted again.

`end()` also validates completeness: input that stops inside a string, an
escape, a keyword, a number, or an unclosed object/array reports an
`Unexpected end of input` error via `onError`. Empty input and input ending
between complete top-level values are accepted without error.

The call is terminal and idempotent: repeating `end()` is a no-op (it never
redelivers a value or reports the same error twice), and any `write()` after
`end()` is rejected through `onError` with a deterministic error instead of
mutating the finished state.

