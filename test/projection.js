var test = require('tape');
var Parser = require('../');

function collect(text, paths, options) {
  options = options || {};
  var p = new Parser({ paths: paths, pathFormat: options.pathFormat });
  var events = [];
  p.onPath = function (path, value) {
    events.push([path, value]);
  };
  var chunks;
  if (options.chunker) {
    chunks = options.chunker(text);
  } else {
    chunks = [Buffer.from(text, 'utf8')];
  }
  chunks.forEach(function (chunk) { p.write(chunk); });
  p.end();
  return events;
}

function fixedChunks(text, size) {
  var buf = Buffer.from(text, 'utf8');
  var out = [];
  for (var i = 0; i < buf.length; i += size) {
    out.push(buf.slice(i, i + size));
  }
  return out;
}

function randomChunks(text, seed, maxSize) {
  var buf = Buffer.from(text, 'utf8');
  var s = seed;
  function rnd() {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  }
  var out = [];
  var i = 0;
  while (i < buf.length) {
    var size = 1 + Math.floor(rnd() * maxSize);
    out.push(buf.slice(i, Math.min(buf.length, i + size)));
    i += size;
  }
  return out;
}

test('path specifications compile to segment matchers', function (t) {
  t.deepEqual(Parser.Path.parse(''), []);
  t.deepEqual(Parser.Path.parse('$'), []);
  t.deepEqual(Parser.Path.parse('a.b.c'), ['a', 'b', 'c']);
  t.deepEqual(Parser.Path.parse('a[0].b'), ['a', 0, 'b']);
  t.deepEqual(Parser.Path.parse('a[12]'), ['a', 12]);
  t.deepEqual(Parser.Path.parse('a["b-c"]'), ['a', 'b-c']);
  t.deepEqual(Parser.Path.parse("a['x y']"), ['a', 'x y']);
  t.deepEqual(Parser.Path.parse('a[*].id')[1], Parser.WILDCARD);
  t.deepEqual(Parser.Path.parse('a.*')[1], Parser.WILDCARD);
  t.deepEqual(Parser.Path.parse('$[0].name'), [0, 'name']);
  t.equal(Parser.Path.format(['a', 0, 'b-c'], 'jsonpath'), '$.a[0]["b-c"]');
  t.equal(Parser.Path.format(['a', 0], 'dot'), 'a[0]');
  t.end();
});

test('projection delivers exact paths in document order', function (t) {
  var doc = JSON.stringify({
    meta: { id: 'm1', version: 3 },
    users: [ { name: 'a', age: 10 }, { name: 'b', age: 20 } ],
    tags: ['x', 'y'],
    target: 42,
    nul: null,
    flag: true
  });
  var events = collect(doc, [
    'meta.id', 'meta.version', 'users[*].name', 'users[1].age',
    'tags[0]', 'target', 'nul', 'flag'
  ]);
  t.deepEqual(events, [
    [['meta', 'id'], 'm1'],
    [['meta', 'version'], 3],
    [['users', 0, 'name'], 'a'],
    [['users', 1, 'name'], 'b'],
    [['users', 1, 'age'], 20],
    [['tags', 0], 'x'],
    [['target'], 42],
    [['nul'], null],
    [['flag'], true]
  ]);
  t.end();
});

test('wildcards match object keys and array indices', function (t) {
  var doc = '{"items":[{"id":1,"v":"a"},{"id":2,"v":"b"}],"other":{"k":"z"}}';
  t.deepEqual(collect(doc, ['items[*].id']), [
    [['items', 0, 'id'], 1],
    [['items', 1, 'id'], 2]
  ]);
  t.deepEqual(collect(doc, ['items[*]']), [
    [['items', 0], { id: 1, v: 'a' }],
    [['items', 1], { id: 2, v: 'b' }]
  ]);
  t.deepEqual(collect(doc, ['*']), [
    [['items'], [{ id: 1, v: 'a' }, { id: 2, v: 'b' }]],
    [['other'], { k: 'z' }]
  ]);
  t.deepEqual(collect(doc, ['other.*']), [
    [['other', 'k'], 'z']
  ]);
  t.end();
});

test('container and descendant matches keep completion order', function (t) {
  var doc = '{"a":{"b":1,"c":[2,3]},"d":[4,5]}';
  var events = collect(doc, ['a', 'a.b', 'a.c', 'a.c[*]', 'd[*]']);
  t.deepEqual(events.map(function (e) { return e[0]; }), [
    ['a', 'b'],
    ['a', 'c', 0],
    ['a', 'c', 1],
    ['a', 'c'],
    ['a'],
    ['d', 0],
    ['d', 1]
  ]);
  t.deepEqual(events[4][1], { b: 1, c: [2, 3] });
  t.deepEqual(events[3][1], [2, 3]);
  t.end();
});

test('output is identical under every chunking, including per-byte unicode', function (t) {
  var doc = JSON.stringify({
    users: [
      { name: 'Aж文𠜱B', id: 1 },
      { name: '😋', id: 2 }
    ],
    pad: 'x'.repeat(200),
    target: 'snow: ☃!'
  });
  var specs = ['users[*].name', 'users[*].id', 'target'];
  var expected = collect(doc, specs);
  var signatures = [JSON.stringify(expected)];

  [1, 2, 3, 7, 16, 64, 4096].forEach(function (size) {
    var got = collect(doc, specs, { chunker: function (text) { return fixedChunks(text, size); } });
    t.deepEqual(got, expected, 'fixed chunk size ' + size);
    signatures.push(JSON.stringify(got));
  });
  for (var seed = 1; seed <= 60; seed++) {
    var got = collect(doc, specs, {
      chunker: function (text) { return randomChunks(text, seed * 7919 + 1, 12); }
    });
    t.deepEqual(got, expected, 'random chunk seed ' + seed);
  }
  var perByte = collect(doc, specs, {
    chunker: function (text) {
      var buf = Buffer.from(text, 'utf8');
      var out = [];
      for (var i = 0; i < buf.length; i++) { out.push(buf.slice(i, i + 1)); }
      return out;
    }
  });
  t.deepEqual(perByte, expected, 'per-byte chunks through multibyte utf8');
  t.equal(signatures[0], JSON.stringify(perByte));
  t.end();
});

test('streamed projection equals whole-document JSON.parse projection', function (t) {
  function rngFactory(seed) {
    return function () {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
  }
  var rng = rngFactory(424242);
  var keys = ['id', 'name', 'value', 'a', 'b', 'x-y', 'with space', '0', 'k', 'é', '💰'];
  function randKey() { return keys[Math.floor(rng() * keys.length)]; }
  function randScalar() {
    var kind = Math.floor(rng() * 6);
    if (kind === 0) { return Math.floor(rng() * 1000) - 500; }
    if (kind === 1) { return Math.round(rng() * 100000) / 100; }
    if (kind === 2) { return ['hello', 'a"b', 'line\nx', 'ünïcode', '😋', ''][Math.floor(rng() * 6)]; }
    if (kind === 3) { return true; }
    if (kind === 4) { return false; }
    return null;
  }
  function randNode(depth) {
    if (depth > 3 || rng() < 0.25) { return randScalar(); }
    var kind = Math.floor(rng() * 3);
    if (kind === 0) {
      var obj = {};
      var n = 1 + Math.floor(rng() * 4);
      for (var i = 0; i < n; i++) { obj[randKey()] = randNode(depth + 1); }
      return obj;
    }
    if (kind === 1) {
      var arr = [];
      var m = 1 + Math.floor(rng() * 5);
      for (var j = 0; j < m; j++) { arr.push(randNode(depth + 1)); }
      return arr;
    }
    return randScalar();
  }
  function oracle(text, specStrings) {
    var doc = JSON.parse(text);
    var patterns = specStrings.map(function (s) { return Parser.Path.parse(s); });
    function matches(path) {
      for (var i = 0; i < patterns.length; i++) {
        var p = patterns[i];
        if (p.length !== path.length) { continue; }
        var ok = true;
        for (var j = 0; j < p.length; j++) {
          var matcher = p[j];
          var actual = path[j];
          if (matcher === Parser.WILDCARD) { continue; }
          if (matcher !== actual) { ok = false; break; }
        }
        if (ok) { return true; }
      }
      return false;
    }
    var out = [];
    (function walk(path, value) {
      if (Array.isArray(value)) {
        for (var i = 0; i < value.length; i++) { walk(path.concat(i), value[i]); }
      } else if (value !== null && typeof value === 'object') {
        Object.keys(value).forEach(function (key) { walk(path.concat(key), value[key]); });
      }
      if (matches(path)) { out.push([path.slice(), value]); }
    })([], doc);
    return out;
  }
  function allPaths(doc) {
    var paths = [];
    (function enumerate(path, value) {
      paths.push(path.slice());
      if (Array.isArray(value)) { value.forEach(function (v, i) { enumerate(path.concat(i), v); }); }
      else if (value !== null && typeof value === 'object') {
        Object.keys(value).forEach(function (k) { enumerate(path.concat(k), value[k]); });
      }
    })([], doc);
    return paths;
  }
  function makeSpecs(doc) {
    var paths = allPaths(doc);
    var specs = [];
    var count = 3 + Math.floor(rng() * 4);
    for (var i = 0; i < count; i++) {
      if (rng() < 0.65 && paths.length) {
        var path = paths[Math.floor(rng() * paths.length)];
        var parts = path.map(function (seg) {
          if (rng() < 0.25) { return '*'; }
          if (typeof seg === 'number') { return '[' + seg + ']'; }
          if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(seg)) { return '.' + seg; }
          return '["' + String(seg).replace(/"/g, '\\"') + '"]';
        });
        var spec = parts.join('');
        if (spec.charAt(0) === '.') { spec = spec.slice(1); }
        if (!spec) { spec = '$'; }
        specs.push(spec);
      } else {
        specs.push(['$', 'a.b', 'a[0]', 'missing.path', '*.id', '[*]', 'nonexistent[99]', 'users[*].name'][Math.floor(rng() * 8)]);
      }
    }
    return specs.filter(function (s, idx) { return specs.indexOf(s) === idx; });
  }

  for (var trial = 0; trial < 80; trial++) {
    var doc = randNode(0);
    var text = JSON.stringify(doc);
    var specs = makeSpecs(doc);
    var expected = oracle(text, specs);

    t.deepEqual(Parser.project(text, specs), expected, 'one-shot trial ' + trial);

    var chunked = collect(text, specs, {
      chunker: function (t) { return randomChunks(t, trial * 104729 + 3, 9); }
    });
    t.deepEqual(chunked, expected, 'chunked trial ' + trial);
  }
  t.end();
});

test('accepted API shapes and delivery formats', function (t) {
  var doc = '{"a":{"b":1},"list":[{"x":2}]}';

  // options.onPath
  var viaOption = [];
  var p1 = new Parser({ paths: ['a.b'], onPath: function (path, value) { viaOption.push([path, value]); } });
  p1.write(doc);
  p1.end();
  t.deepEqual(viaOption, [[['a', 'b'], 1]]);

  // positional string shorthand
  t.deepEqual(Parser.project(doc, 'a.b'), [[['a', 'b'], 1]]);

  // positional segment-array shorthand: one path expressed as segments
  var positionalSegments = [];
  var pPos = new Parser(['a', 'b']);
  pPos.onPath = function (path, value) { positionalSegments.push([path, value]); };
  pPos.write(doc); pPos.end();
  t.deepEqual(positionalSegments, [[['a', 'b'], 1]]);

  // options.paths is a LIST of specs: an array of strings are separate paths;
  // a segment-array spec is wrapped one level deeper.
  t.deepEqual(Parser.project(doc, [['a', 'b']]), [[['a', 'b'], 1]]);
  t.deepEqual(Parser.project(doc, ['a', 'list']), [
    [['a'], { b: 1 }],
    [['list'], [{ x: 2 }]]
  ]);
  t.deepEqual(Parser.project(doc, ['a.b', 'list[*].x']), [
    [['a', 'b'], 1],
    [['list', 0, 'x'], 2]
  ]);

  // string / jsonpath path argument formats
  var strings = [];
  var p2 = new Parser({ paths: ['list[*].x'], pathFormat: 'string' });
  p2.onPath = function (path) { strings.push(path); };
  p2.write(doc); p2.end();
  t.deepEqual(strings, ['list[0].x']);

  var jsonpaths = [];
  var p3 = new Parser({ paths: ['list[*].x'], pathFormat: 'jsonpath' });
  p3.onPath = function (path) { jsonpaths.push(path); };
  p3.write(doc); p3.end();
  t.deepEqual(jsonpaths, ['$.list[0].x']);

  // predicate matcher
  var pred = [];
  var p4 = new Parser({ match: function (segments) {
    return segments.length === 3 && segments[0] === 'list' && segments[2] === 'x';
  } });
  p4.onPath = function (path, value) { pred.push([path, value]); };
  p4.write(doc); p4.end();
  t.deepEqual(pred, [[['list', 0, 'x'], 2]]);

  // setPaths / addPath after construction
  var late = [];
  var p5 = new Parser();
  p5.setPaths(['a.b']);
  p5.addPath('list[*].x');
  p5.onPath = function (path, value) { late.push([path, value]); };
  p5.write(doc); p5.end();
  t.deepEqual(late, [
    [['a', 'b'], 1],
    [['list', 0, 'x'], 2]
  ]);

  // fluent p.project(paths, callback)
  var fluent = [];
  var pFluent = new Parser();
  pFluent.project(['a.b'], function (path, value) { fluent.push([path, value]); });
  t.equal(pFluent._pj !== null, true, 'project() enables projection');
  pFluent.write(doc); pFluent.end();
  t.deepEqual(fluent, [[['a', 'b'], 1]]);

  // lazy p.paths assignment
  var lazy = [];
  var p6 = new Parser();
  p6.paths = ['a.b'];
  p6.onPath = function (path, value) { lazy.push([path, value]); };
  p6.write(doc); p6.end();
  t.deepEqual(lazy, [[['a', 'b'], 1]]);

  // root value spellings
  t.deepEqual(Parser.project('42', '$'), [[[], 42]]);
  t.deepEqual(Parser.project('"hi"', ''), [[[], 'hi']]);
  t.deepEqual(Parser.project('{"ok":true}', [[]]), [[[], { ok: true }]]);

  // onValue still receives matches with the classic derivable path
  var classic = [];
  var p7 = new Parser({ paths: ['list[*].x'] });
  p7.onValue = function (value) {
    var keys = this.stack.slice(1).map(function (item) { return item.key; })
      .concat(this.key !== undefined ? this.key : []);
    classic.push([keys, value, this.path]);
  };
  p7.write(doc); p7.end();
  t.deepEqual(classic, [[['list', 0, 'x'], 2, ['list', 0, 'x']]]);

  // Classic derivation for bare array elements exercises index increments.
  var classicArr = [];
  var p8 = new Parser({ paths: ['tags[*]'] });
  p8.onValue = function (value) {
    var keys = this.stack.slice(1).map(function (item) { return item.key; })
      .concat(this.key !== undefined ? this.key : []);
    classicArr.push([keys, value]);
  };
  p8.write('{"tags":["x","y","z"]}'); p8.end();
  t.deepEqual(classicArr, [
    [['tags', 0], 'x'],
    [['tags', 1], 'y'],
    [['tags', 2], 'z']
  ]);

  t.end();
});

test('projection retains only depth frames, not missed array elements', function (t) {
  var N = 30000;
  var pad = new Array(129).join('x');
  var p = new Parser({ paths: ['target'] });
  var hits = 0;
  p.onPath = function () { hits++; };

  p.write('{"target":7,"items":[');
  for (var i = 0; i < N; i++) {
    p.write('{"id":' + i + ',"blob":"' + pad + '"}' + (i === N - 1 ? '' : ','));
  }
  // Close the long array while the root object is still open.
  p.write(']');
  t.equal(p.pjStack.length, 1, 'only the root object frame remains');
  t.equal(p.stack.length, 1, 'classic frame stack also depth-only');
  if (global.gc) { global.gc(); }
  var heapMB = process.memoryUsage().heapUsed / 1048576;
  t.ok(heapMB < 64, 'heap stays small while scanning ' + N + ' missed elements (got ' + heapMB.toFixed(1) + 'MB)');
  p.write('}');
  p.end();
  t.equal(hits, 1, 'only the requested target is delivered');
  t.equal(p.pjStack.length, 0);
  t.end();
});

test('without projection the parser still builds the complete document', function (t) {
  var p = new Parser();
  t.equal(p._pj, null, 'projection is disabled by default');
  var roots = [];
  p.onValue = function (value) {
    if (this.stack.length === 0 && this.key === undefined && this.mode === undefined) {
      roots.push(value);
    }
  };
  p.write('{"a":[1,2,3],"b":{"c":"d"}}');
  t.deepEqual(roots, [{ a: [1, 2, 3], b: { c: 'd' } }]);

  var primitives = [];
  var p2 = new Parser();
  p2.onValue = function (value) { primitives.push(value); };
  p2.write('[1, "two", null, true]');
  t.deepEqual(primitives, [1, 'two', null, true, [1, 'two', null, true]]);
  t.end();
});
