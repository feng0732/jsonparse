var test = require('tape');
var Parser = require('../');

// Plus a tiny helper that parses the given input split into the given chunk
// sizes, collecting every NUMBER/STRING token exactly as the parser reports it.
function collect(input, chunkSizes) {
  var p = new Parser();
  var values = [];
  p.onToken = function (token, value) {
    if (token === Parser.C.NUMBER || token === Parser.C.STRING) {
      values.push([ Parser.toknam(token), value, typeof value ]);
    }
  };
  if (!chunkSizes) {
    p.write(input);
  } else {
    var pos = 0;
    for (var i = 0; i < chunkSizes.length; i++) {
      p.write(input.slice(pos, pos + chunkSizes[i]));
      pos += chunkSizes[i];
    }
    if (pos < input.length) { p.write(input.slice(pos)); }
  }
  return values;
}

test('negative and positive long integer IDs keep their exact decimal text', function (t) {
  t.plan(8);

  var cases = [
    '-7161093205057351174',
    '7161093205057351174',
    '-9223372036854775808',
    '9223372036854775807',
    '-123456789012345678901234567890',
    '123456789012345678901234567890',
    '-9007199254740993',
    '9007199254740993'
  ];

  cases.forEach(function (id) {
    var tokens = collect('[' + id + ']');
    t.deepEqual(tokens, [ [ 'STRING', id, 'string' ] ], id + ' should be emitted verbatim as a string');
  });
});

test('long integer IDs are identical no matter how the bytes are chunked', function (t) {
  var input = '["-7161093205057351174",-7161093205057351174,7161093205057351174,-9007199254740993]';
  var whole = collect(input);

  // Every possible single split, plus a byte-at-a-time split.
  var mismatches = 0;
  for (var split = 1; split < input.length; split++) {
    if (JSON.stringify(collect(input, [ split ])) !== JSON.stringify(whole)) {
      mismatches++;
    }
  }
  var bytes = [];
  for (var i = 0; i < input.length; i++) { bytes.push(1); }
  if (JSON.stringify(collect(input, bytes)) !== JSON.stringify(whole)) {
    mismatches++;
  }

  t.plan(2);
  t.deepEqual(whole, [
    [ 'STRING', '-7161093205057351174', 'string' ],
    [ 'STRING', '-7161093205057351174', 'string' ],
    [ 'STRING', '7161093205057351174', 'string' ],
    [ 'STRING', '-9007199254740993', 'string' ]
  ], 'whole-input parse');
  t.equal(mismatches, 0, 'no split point changes the emitted tokens');
});

test('safe integers and ordinary floats keep their Number type', function (t) {
  t.plan(1);

  var tokens = collect(
    '[0,-0,1,-1,9007199254740991,-9007199254740991,1.5,-1.5,' +
    '-0.1,6.02e23,-6.02e23,1.0,-1.0,3.14,-1e-7]'
  );

  t.deepEqual(tokens, [
    [ 'NUMBER', 0, 'number' ],
    [ 'NUMBER', -0, 'number' ],
    [ 'NUMBER', 1, 'number' ],
    [ 'NUMBER', -1, 'number' ],
    [ 'NUMBER', 9007199254740991, 'number' ],
    [ 'NUMBER', -9007199254740991, 'number' ],
    [ 'NUMBER', 1.5, 'number' ],
    [ 'NUMBER', -1.5, 'number' ],
    [ 'NUMBER', -0.1, 'number' ],
    [ 'NUMBER', 6.02e23, 'number' ],
    [ 'NUMBER', -6.02e23, 'number' ],
    [ 'NUMBER', 1, 'number' ],
    [ 'NUMBER', -1, 'number' ],
    [ 'NUMBER', 3.14, 'number' ],
    [ 'NUMBER', -1e-7, 'number' ]
  ]);
});

test('long integer identity is preserved as a value inside an object', function (t) {
  t.plan(1);

  var p = new Parser();
  var seen;
  p.onValue = function (value) {
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      if (value.id === undefined) { return; }
      seen = value;
    }
  };
  p.write('{"id":-7161093205057351174}');

  t.deepEqual(seen, { id: '-7161093205057351174' });
});

test('quoted keys and long numeric values are not confused', function (t) {
  t.plan(1);

  var tokens = collect('{"-7161093205057351174":-7161093205057351174}');
  t.deepEqual(tokens, [
    [ 'STRING', '-7161093205057351174', 'string' ], // key
    [ 'STRING', '-7161093205057351174', 'string' ]  // value
  ]);
});
