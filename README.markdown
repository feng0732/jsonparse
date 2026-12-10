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
  // Every value of the document is emitted, exactly as before.
};
p.write(chunk); // feed Buffer or string chunks from a stream
```

`jsonparse` is a byte-at-a-time streaming parser: call `p.write(bufferOrString)`
for each chunk.  Chunk boundaries may fall anywhere (including inside
multi-byte UTF-8 characters, strings, numbers and keywords).  Call
`p.end()` after the last chunk when the document may end with a bare number
(e.g. a root `42`); documents ending in `}`, `]`, a closing quote or a
complete keyword terminate themselves.

## Path projection mode

When an application only needs a few paths from a large JSON stream, the
default mode still builds the whole document tree: every sibling of a
requested value is retained, so a long array grows parser memory with its
length.  Projection mode instead tracks only the current nesting path and
delivers values at the requested paths.  Unmatched subtrees are parsed for
syntax and bracket balance but never materialized; the parser's retained
state is bounded by the current nesting depth plus the single value being
delivered.

The delivered `(path, value)` sequence is identical to parsing the whole
document with `JSON.parse` and projecting the same paths, for **any** way the
input is split into `write()` chunks.  Events are emitted in document
completion order (children before their containing object/array).

### Configure paths

```js
// 1) Constructor options (recommended): `paths` is an array of specs.
var p = new Parser({
  paths: [
    'meta.id',          // dot notation, object key
    'users[*].name',    // '*' wildcard: every array element / object key
    'users[1].age',     // numeric bracket = array index
    '["weird key"]',    // quoted bracket segment for unusual keys
    '$'                 // the root value itself
  ],
  onPath: function (path, value) {
    // `path` is a plain array of string keys and number indices,
    // e.g. ['users', 0, 'name'].
    console.log(path, value);
  }
});
p.write(chunk);
p.end();
```

Path specs are also accepted as a single string, a segment array
(`['a', 0, 'b']`; the string `'*'` is a wildcard), a predicate function
`function (segments) { return segments[0] === 'users'; }`, or a `RegExp`
tested against the canonical `$.users[0].name` form.  Pass an array of specs
to request several paths at once:

```js
new Parser({ paths: ['a.b', ['c', 0], function (p) { return p[0] === 'd'; }] });

// Positional shorthands
new Parser('a.b');          // one path string
new Parser(['a', 0, 'b']);  // one segment-array path

// Fluent / post-construction configuration
var p = new Parser();
p.project(['items[*].id'], function (path, value) { /* ... */ });
p.setPaths(['a.b']);
p.addPath('c[0]');
p.paths = ['a.b'];          // also picked up on the first write()
```

The callback signature is `onPath(path, value, pathString, segments)`:

* `path` — plain array of segments (default; use `pathFormat: 'string'` for
  `a.b[0]` or `pathFormat: 'jsonpath'` for `$.a.b[0]` as the first argument);
* `value` — the parsed JSON value (containers are materialized only when a
  requested path names the container itself);
* `pathString` — canonical `$.a[0].b` rendering;
* `segments` — the same segment array.

For compatibility with the original event API, every projected match also
invokes `p.onValue(value, path)` with `p.path` set to the segment array and
the classic `this.stack` / `this.key` path derivation kept accurate.

### One-shot helper

For a complete input (string, Buffer, or an array of chunks):

```js
var events = Parser.project(jsonText, ['users[*].name', 'total']);
// events === [ [['users', 0, 'name'], 'Ada'], [['users', 1, 'name'], 'Grace'],
//              [['total'], 42] ]
```

`Parser.Path.parse(spec)` and `Parser.Path.format(segments, style)` expose
the path compiler/formatter, and `Parser.WILDCARD` is the wildcard matcher
for segment-array specs.

### Backwards compatibility

With no path configuration (`new Parser()`), the parser behaves exactly as
before: the full document tree is built and every value is reported through
`onValue`.  Existing overrides of `p.onToken`, `p.onValue`, `p.onError` and
`p.numberReviver` are unaffected; assigning `p.onToken` yourself still takes
over raw token events.

