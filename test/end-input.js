var test = require('tape');
var Parser = require('../');

function throws(fn, pattern) {
  var caught = null;
  try { fn(); } catch (e) { caught = e; }
  return !!caught && (!pattern || pattern.test(caught.message));
}

// ---------------------------------------------------------------------------
// Canonical contract from issue #50 / PR #51: an explicit end() signals that
// no more input will arrive and flushes a trailing root number.
// ---------------------------------------------------------------------------

test('number at the end of the input', function (t) {
  t.plan(1);

  var p = new Parser();
  p.onValue = function (value) {
    t.equal(value, 1);
  };

  p.write('1');
  p.end();
});

test('input that ends inside a value', function (t) {
  t.plan(1);

  var p = new Parser();
  p.onError = function (err) {
    t.equal(err.message, 'Unexpected end of input');
  };

  p.write('[1');
  p.end();
});

test('a trailing number is not delivered before end()', function (t) {
  t.plan(2);

  var p = new Parser();
  var delivered = 0;
  p.onValue = function () { delivered++; };

  p.write('42');
  t.equal(delivered, 0);

  p.end();
  t.equal(delivered, 1);
});

test('end() delivers a chunked unsafe-integer root once and repeated end is a no-op', function (t) {
  t.plan(2);

  var p = new Parser();
  var roots = [];
  p.onValue = function (value) {
    if (this.stack.length === 0) roots.push(value);
  };

  var text = '7161093205057351174'; // unsafe integer text -> revived as string
  for (var i = 0; i < text.length; i++) {
    p.write(text.charAt(i));
  }
  p.end();
  p.end();
  p.end();

  t.deepEqual(roots, ['7161093205057351174']);
  t.equal(roots.length, 1);
});

test('complete root values split at every byte boundary deliver one root', function (t) {
  var documents = [
    '"hello"',
    'true',
    'false',
    'null',
    '0',
    '-0',
    '1.5',
    '-1.25e3',
    '{}',
    '[]',
    '[1,2,3]',
    '{"a":1,"b":[true,null,"x"]}',
    '"Aж文𠜱B"'
  ];

  var cuts = 0;
  documents.forEach(function (json) { cuts += Buffer.byteLength(json, 'utf8') - 1; });
  t.plan(cuts * 3);

  documents.forEach(function (json) {
    var bytes = Buffer.from(json, 'utf8');
    for (var cut = 1; cut < bytes.length; cut++) {
      var p = new Parser();
      var roots = [];
      p.onValue = function (value) {
        if (this.stack.length === 0) roots.push(value);
      };
      p.write(bytes.slice(0, cut));
      p.write(bytes.slice(cut));
      p.end();
      t.equal(roots.length, 1, 'one root for ' + json + ' byte cut at ' + cut);
      t.deepEqual(roots[0], JSON.parse(json), 'round-trip for ' + json + ' byte cut at ' + cut);
      p.end();
      t.equal(roots.length, 1, 'repeat end does not redeliver for ' + json + ' byte cut at ' + cut);
    }
  });
});

test('every byte-wise partition of representative ASCII documents completes', function (t) {
  // Exhaustive partitions are limited to ASCII documents: a multibyte UTF-8
  // sequence split across more than two chunks hits a pre-existing tokenizer
  // limitation tracked separately (upstream issue #49); the two-chunk
  // boundary test above covers every split of the Unicode document.
  var documents = ['12345', '"abc"', 'true', '[1,2]', '{"k":-3.5}'];
  var cases = 0;
  documents.forEach(function (json) {
    cases += Math.pow(2, Buffer.byteLength(json, 'utf8') - 1);
  });
  t.plan(cases);

  documents.forEach(function (json) {
    var bytes = Buffer.from(json, 'utf8');
    var n = bytes.length - 1;
    for (var mask = 0; mask < (1 << n); mask++) {
      var p = new Parser();
      var roots = [];
      p.onValue = function (value) {
        if (this.stack.length === 0) roots.push(value);
      };
      var start = 0;
      for (var i = 0; i < n; i++) {
        if (mask & (1 << i)) {
          p.write(bytes.slice(start, i + 1));
          start = i + 1;
        }
      }
      p.write(bytes.slice(start));
      p.end();
      t.deepEqual(roots, [JSON.parse(json)], 'partition mask ' + mask + ' of ' + json);
    }
  });
});

test('incomplete text fails explicitly exactly once with the canonical message', function (t) {
  var incomplete = [
    '[1',
    '[1,',
    '{"a":1',
    '{"a":',
    '{',
    '[',
    '"abc',
    '"\\uD8',
    '"\\uD83D',
    'tru',
    'tr',
    'fals',
    'nul',
    '-',
    '1e',
    '1E+',
    '12.',
    '2.',
    '1.2e'
  ];

  t.plan(incomplete.length * 3 + 1);

  incomplete.forEach(function (text) {
    var p = new Parser();
    var errors = [];
    p.onError = function (err) { errors.push(err); };

    p.write(text);
    p.end();

    t.equal(errors.length, 1, 'one error for ' + JSON.stringify(text));
    t.equal(errors[0] && errors[0].message, 'Unexpected end of input',
      'canonical message for ' + JSON.stringify(text));
    p.end();
    t.equal(errors.length, 1, 'repeated end reports no second error for ' + JSON.stringify(text));
  });

  // Truncated multi-byte UTF-8 sequence split at the chunk boundary.
  var p = new Parser();
  var errors = [];
  p.onError = function (err) { errors.push(err); };
  p.write('"');
  p.write(new Buffer([0xe6, 0x88])); // first two bytes of a 3-byte sequence
  p.end();
  t.equal(errors.length === 1 && errors[0].message === 'Unexpected end of input', true,
    'truncated UTF-8 sequence fails at end');
});

test('default onError throws Unexpected end of input', function (t) {
  t.plan(2);
  var p = new Parser();
  p.write('[1');
  t.equal(throws(function () { p.end(); }, /Unexpected end of input/), true);

  var p2 = new Parser();
  p2.write('1e');
  t.equal(throws(function () { p2.end(); }, /Unexpected end of input/), true);
});

test('empty input ends cleanly and end is idempotent', function (t) {
  t.plan(2);
  var p = new Parser();
  var errors = 0;
  p.onError = function () { errors++; };
  p.end();
  p.end();
  t.equal(errors, 0);
  t.equal(p.ended, true);
});

test('concatenated top-level documents are all delivered before/at end', function (t) {
  t.plan(2);
  var p = new Parser();
  var roots = [];
  p.onValue = function (value) {
    if (this.stack.length === 0) roots.push(value);
  };
  p.write('1 ');    // terminated number -> delivered during write
  p.write('"two"'); // closed string -> delivered during write
  p.write('3');     // trailing number -> flushed by end
  p.end();
  t.deepEqual(roots, [1, 'two', 3]);
  p.end();
  t.deepEqual(roots, [1, 'two', 3]);
});

test('write after end is rejected through onError and stays terminal', function (t) {
  t.plan(4);
  var p = new Parser();
  var errors = [];
  p.onError = function (err) { errors.push(err); };

  p.write('1');
  p.end();
  p.write('2');
  t.equal(errors.length, 1);
  t.equal(/end/i.test(errors[0].message), true);

  // Further end() calls remain no-ops and do not deliver the rejected chunk.
  var roots = [];
  p.onValue = function (value) { if (this.stack.length === 0) roots.push(value); };
  p.end();
  t.equal(errors.length, 1);
  t.deepEqual(roots, []);
});

test('write after end with the default handler throws', function (t) {
  t.plan(1);
  var p = new Parser();
  p.end();
  t.equal(throws(function () { p.write('{}'); }, /end of input/i), true);
});

test('end() preserves the numberReviver hook for the flushed number', function (t) {
  t.plan(2);
  var p = new Parser();
  var revived = [];
  p.numberReviver = function (text) {
    revived.push(text);
    return Parser.prototype.numberReviver.call(this, text);
  };
  var roots = [];
  p.onValue = function (value) { if (this.stack.length === 0) roots.push(value); };

  p.write('42');
  p.end();
  t.deepEqual(revived, ['42']);
  t.deepEqual(roots, [42]);
});

test('offset reported during the end-flushed number event is its token start', function (t) {
  t.plan(1);
  var p = new Parser();
  var offset = -1;
  p.onValue = function (value) {
    if (this.stack.length === 0) offset = p.offset;
  };
  p.write('123');
  p.end();
  t.equal(offset, 0);
});
