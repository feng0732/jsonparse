// Demonstrates path projection mode: only the requested paths are delivered,
// and the parser never retains the surrounding (potentially huge) document.
//
// Run: node examples/projection.js
var Parser = require('../jsonparse');

// A stream-shaped document: a long array of records where most fields are
// irrelevant to the consumer.
var document = JSON.stringify({
  source: 'events-feed',
  generatedAt: '2026-12-10T00:00:00Z',
  events: [
    { id: 1, type: 'click', payload: { url: '/a', trace: 'x'.repeat(64) } },
    { id: 2, type: 'view',  payload: { url: '/b', trace: 'y'.repeat(64) } },
    { id: 3, type: 'click', payload: { url: '/c', trace: 'z'.repeat(64) } }
  ]
});

var parser = new Parser({
  paths: ['source', 'events[*].id', 'events[*].type', 'events[*].payload.url'],
  onPath: function (path, value) {
    console.log(path.join('.').replace(/\.(\d+)/g, '[$1]'), '=>', JSON.stringify(value));
  }
});

// Feed the document through deliberately tiny, irregular chunks to prove
// chunk-boundary independence (real streams arrive however the network cuts).
var buf = Buffer.from(document, 'utf8');
for (var i = 0; i < buf.length; i += 7) {
  parser.write(buf.slice(i, i + 7));
}
parser.end();

// The one-shot helper returns the same ordered events:
var events = Parser.project(document, ['events[*].id']);
console.log('\nParser.project events:', JSON.stringify(events));
