/*global Buffer*/
// Named constants with unique integer values
var C = {};
// Tokens
var LEFT_BRACE    = C.LEFT_BRACE    = 0x1;
var RIGHT_BRACE   = C.RIGHT_BRACE   = 0x2;
var LEFT_BRACKET  = C.LEFT_BRACKET  = 0x3;
var RIGHT_BRACKET = C.RIGHT_BRACKET = 0x4;
var COLON         = C.COLON         = 0x5;
var COMMA         = C.COMMA         = 0x6;
var TRUE          = C.TRUE          = 0x7;
var FALSE         = C.FALSE         = 0x8;
var NULL          = C.NULL          = 0x9;
var STRING        = C.STRING        = 0xa;
var NUMBER        = C.NUMBER        = 0xb;
// Tokenizer States
var START   = C.START   = 0x11;
var STOP    = C.STOP    = 0x12;
var TRUE1   = C.TRUE1   = 0x21;
var TRUE2   = C.TRUE2   = 0x22;
var TRUE3   = C.TRUE3   = 0x23;
var FALSE1  = C.FALSE1  = 0x31;
var FALSE2  = C.FALSE2  = 0x32;
var FALSE3  = C.FALSE3  = 0x33;
var FALSE4  = C.FALSE4  = 0x34;
var NULL1   = C.NULL1   = 0x41;
var NULL2   = C.NULL2   = 0x42;
var NULL3   = C.NULL3   = 0x43;
var NUMBER1 = C.NUMBER1 = 0x51;
var NUMBER3 = C.NUMBER3 = 0x53;
var STRING1 = C.STRING1 = 0x61;
var STRING2 = C.STRING2 = 0x62;
var STRING3 = C.STRING3 = 0x63;
var STRING4 = C.STRING4 = 0x64;
var STRING5 = C.STRING5 = 0x65;
var STRING6 = C.STRING6 = 0x66;
// Parser States
var VALUE   = C.VALUE   = 0x71;
var KEY     = C.KEY     = 0x72;
// Parser Modes
var OBJECT  = C.OBJECT  = 0x81;
var ARRAY   = C.ARRAY   = 0x82;
// Character constants
var BACK_SLASH =      "\\".charCodeAt(0);
var FORWARD_SLASH =   "\/".charCodeAt(0);
var BACKSPACE =       "\b".charCodeAt(0);
var FORM_FEED =       "\f".charCodeAt(0);
var NEWLINE =         "\n".charCodeAt(0);
var CARRIAGE_RETURN = "\r".charCodeAt(0);
var TAB =             "\t".charCodeAt(0);

var STRING_BUFFER_SIZE = 64 * 1024;

function alloc(size) {
  return Buffer.alloc ? Buffer.alloc(size) : new Buffer(size);
}

function Parser(options) {
  this.tState = START;
  this.value = undefined;

  this.string = undefined; // string data
  this.stringBuffer = alloc(STRING_BUFFER_SIZE);
  this.stringBufferOffset = 0;
  this.unicode = undefined; // unicode escapes
  this.highSurrogate = undefined;

  this.key = undefined;
  this.mode = undefined;
  this.stack = [];
  this.state = VALUE;
  this.bytes_remaining = 0; // number of bytes remaining in multi byte utf8 char to read after split boundary
  this.bytes_in_sequence = 0; // bytes in multi byte utf8 char to read
  this.temp_buffs = { "2": alloc(2), "3": alloc(3), "4": alloc(4) }; // for rebuilding chars split before boundary is reached

  // Stream offset
  this.offset = -1;

  // Path-projection mode.  When null (the default) the parser builds the
  // complete document tree exactly as before.  When configured with path
  // specifications, only matched values are delivered and unmatched subtrees
  // are discarded without materializing them.
  this._pj = null;
  this.pjState = VALUE;
  this.pjStack = [];
  if (options !== undefined) {
    this.configureProjection(options);
  }
}

// Slow code to string converter (only used when throwing syntax errors)
Parser.toknam = function (code) {
  var keys = Object.keys(C);
  for (var i = 0, l = keys.length; i < l; i++) {
    var key = keys[i];
    if (C[key] === code) { return key; }
  }
  return code && ("0x" + code.toString(16));
};

var proto = Parser.prototype;
proto.onError = function (err) { throw err; };
proto.charError = function (buffer, i) {
  this.tState = STOP;
  this.onError(new Error("Unexpected " + JSON.stringify(String.fromCharCode(buffer[i])) + " at position " + i + " in state " + Parser.toknam(this.tState)));
};
proto.appendStringChar = function (char) {
  if (this.stringBufferOffset >= STRING_BUFFER_SIZE) {
    this.string += this.stringBuffer.toString('utf8');
    this.stringBufferOffset = 0;
  }

  this.stringBuffer[this.stringBufferOffset++] = char;
};
proto.appendStringBuf = function (buf, start, end) {
  var size = buf.length;
  if (typeof start === 'number') {
    if (typeof end === 'number') {
      if (end < 0) {
        // adding a negative end decreeses the size
        size = buf.length - start + end;
      } else {
        size = end - start;
      }
    } else {
      size = buf.length - start;
    }
  }

  if (size < 0) {
    size = 0;
  }

  if (this.stringBufferOffset + size > STRING_BUFFER_SIZE) {
    this.string += this.stringBuffer.toString('utf8', 0, this.stringBufferOffset);
    this.stringBufferOffset = 0;
  }

  buf.copy(this.stringBuffer, this.stringBufferOffset, start, end);
  this.stringBufferOffset += size;
};
proto.write = function (buffer) {
  if (typeof buffer === "string") buffer = new Buffer(buffer);
  var n;
  for (var i = 0, l = buffer.length; i < l; i++) {
    if (this.tState === START){
      n = buffer[i];
      this.offset++;
      if(n === 0x7b){ this.onToken(LEFT_BRACE, "{"); // {
      }else if(n === 0x7d){ this.onToken(RIGHT_BRACE, "}"); // }
      }else if(n === 0x5b){ this.onToken(LEFT_BRACKET, "["); // [
      }else if(n === 0x5d){ this.onToken(RIGHT_BRACKET, "]"); // ]
      }else if(n === 0x3a){ this.onToken(COLON, ":");  // :
      }else if(n === 0x2c){ this.onToken(COMMA, ","); // ,
      }else if(n === 0x74){ this.tState = TRUE1;  // t
      }else if(n === 0x66){ this.tState = FALSE1;  // f
      }else if(n === 0x6e){ this.tState = NULL1; // n
      }else if(n === 0x22){ // "
        this.string = "";
        this.stringBufferOffset = 0;
        this.tState = STRING1;
      }else if(n === 0x2d){ this.string = "-"; this.tState = NUMBER1; // -
      }else{
        if (n >= 0x30 && n < 0x40) { // 1-9
          this.string = String.fromCharCode(n); this.tState = NUMBER3;
        } else if (n === 0x20 || n === 0x09 || n === 0x0a || n === 0x0d) {
          // whitespace
        } else {
          return this.charError(buffer, i);
        }
      }
    }else if (this.tState === STRING1){ // After open quote
      n = buffer[i]; // get current byte from buffer
      // Carry over a multi-byte UTF-8 sequence split between data chunks.
      // Each loop iteration consumes exactly one stream byte, staging it into
      // the sequence's temp buffer; the sequence is appended once its last
      // byte arrives.  This tolerates splits into arbitrarily small chunks
      // (including one byte per write), unlike a bulk copy that assumed the
      // whole remainder of the sequence was present in the next chunk.
      if (this.bytes_remaining > 0) {
        var utf8Collected = this.bytes_in_sequence - this.bytes_remaining;
        this.temp_buffs[this.bytes_in_sequence][utf8Collected] = n;
        this.bytes_remaining--;
        if (this.bytes_remaining === 0) {
          this.appendStringBuf(this.temp_buffs[this.bytes_in_sequence]);
          this.bytes_in_sequence = 0;
        }
      } else if (this.bytes_remaining === 0 && n >= 128) { // else if no remainder bytes carried over, parse multi byte (>=128) chars one at a time
        if (n <= 193 || n > 244) {
          return this.onError(new Error("Invalid UTF-8 character at position " + i + " in state " + Parser.toknam(this.tState)));
        }
        if ((n >= 194) && (n <= 223)) this.bytes_in_sequence = 2;
        if ((n >= 224) && (n <= 239)) this.bytes_in_sequence = 3;
        if ((n >= 240) && (n <= 244)) this.bytes_in_sequence = 4;
        if ((this.bytes_in_sequence + i) > buffer.length) { // if bytes needed to complete char fall outside buffer length, we have a boundary split
          for (var k = 0; k <= (buffer.length - 1 - i); k++) {
            this.temp_buffs[this.bytes_in_sequence][k] = buffer[i + k]; // fill temp buffer of correct size with bytes available in this chunk
          }
          this.bytes_remaining = (i + this.bytes_in_sequence) - buffer.length;
          i = buffer.length - 1;
        } else {
          this.appendStringBuf(buffer, i, i + this.bytes_in_sequence);
          i = i + this.bytes_in_sequence - 1;
        }
      } else if (n === 0x22) {
        this.tState = START;
        this.string += this.stringBuffer.toString('utf8', 0, this.stringBufferOffset);
        this.stringBufferOffset = 0;
        this.onToken(STRING, this.string);
        this.offset += Buffer.byteLength(this.string, 'utf8') + 1;
        this.string = undefined;
      }
      else if (n === 0x5c) {
        this.tState = STRING2;
      }
      else if (n >= 0x20) { this.appendStringChar(n); }
      else {
          return this.charError(buffer, i);
      }
    }else if (this.tState === STRING2){ // After backslash
      n = buffer[i];
      if(n === 0x22){ this.appendStringChar(n); this.tState = STRING1;
      }else if(n === 0x5c){ this.appendStringChar(BACK_SLASH); this.tState = STRING1;
      }else if(n === 0x2f){ this.appendStringChar(FORWARD_SLASH); this.tState = STRING1;
      }else if(n === 0x62){ this.appendStringChar(BACKSPACE); this.tState = STRING1;
      }else if(n === 0x66){ this.appendStringChar(FORM_FEED); this.tState = STRING1;
      }else if(n === 0x6e){ this.appendStringChar(NEWLINE); this.tState = STRING1;
      }else if(n === 0x72){ this.appendStringChar(CARRIAGE_RETURN); this.tState = STRING1;
      }else if(n === 0x74){ this.appendStringChar(TAB); this.tState = STRING1;
      }else if(n === 0x75){ this.unicode = ""; this.tState = STRING3;
      }else{
        return this.charError(buffer, i);
      }
    }else if (this.tState === STRING3 || this.tState === STRING4 || this.tState === STRING5 || this.tState === STRING6){ // unicode hex codes
      n = buffer[i];
      // 0-9 A-F a-f
      if ((n >= 0x30 && n < 0x40) || (n > 0x40 && n <= 0x46) || (n > 0x60 && n <= 0x66)) {
        this.unicode += String.fromCharCode(n);
        if (this.tState++ === STRING6) {
          var intVal = parseInt(this.unicode, 16);
          this.unicode = undefined;
          if (this.highSurrogate !== undefined && intVal >= 0xDC00 && intVal < (0xDFFF + 1)) { //<56320,57343> - lowSurrogate
            this.appendStringBuf(new Buffer(String.fromCharCode(this.highSurrogate, intVal)));
            this.highSurrogate = undefined;
          } else if (this.highSurrogate === undefined && intVal >= 0xD800 && intVal < (0xDBFF + 1)) { //<55296,56319> - highSurrogate
            this.highSurrogate = intVal;
          } else {
            if (this.highSurrogate !== undefined) {
              this.appendStringBuf(new Buffer(String.fromCharCode(this.highSurrogate)));
              this.highSurrogate = undefined;
            }
            this.appendStringBuf(new Buffer(String.fromCharCode(intVal)));
          }
          this.tState = STRING1;
        }
      } else {
        return this.charError(buffer, i);
      }
    } else if (this.tState === NUMBER1 || this.tState === NUMBER3) {
        n = buffer[i];

        switch (n) {
          case 0x30: // 0
          case 0x31: // 1
          case 0x32: // 2
          case 0x33: // 3
          case 0x34: // 4
          case 0x35: // 5
          case 0x36: // 6
          case 0x37: // 7
          case 0x38: // 8
          case 0x39: // 9
          case 0x2e: // .
          case 0x65: // e
          case 0x45: // E
          case 0x2b: // +
          case 0x2d: // -
            this.string += String.fromCharCode(n);
            this.tState = NUMBER3;
            break;
          default:
            this.tState = START;
            var error = this.numberReviver(this.string);
            if (error){
              return error;
            }

            this.offset += this.string.length - 1;
            this.string = undefined;
            i--;
            break;
        }
    }else if (this.tState === TRUE1){ // r
      if (buffer[i] === 0x72) { this.tState = TRUE2; }
      else { return this.charError(buffer, i); }
    }else if (this.tState === TRUE2){ // u
      if (buffer[i] === 0x75) { this.tState = TRUE3; }
      else { return this.charError(buffer, i); }
    }else if (this.tState === TRUE3){ // e
      if (buffer[i] === 0x65) { this.tState = START; this.onToken(TRUE, true); this.offset+= 3; }
      else { return this.charError(buffer, i); }
    }else if (this.tState === FALSE1){ // a
      if (buffer[i] === 0x61) { this.tState = FALSE2; }
      else { return this.charError(buffer, i); }
    }else if (this.tState === FALSE2){ // l
      if (buffer[i] === 0x6c) { this.tState = FALSE3; }
      else { return this.charError(buffer, i); }
    }else if (this.tState === FALSE3){ // s
      if (buffer[i] === 0x73) { this.tState = FALSE4; }
      else { return this.charError(buffer, i); }
    }else if (this.tState === FALSE4){ // e
      if (buffer[i] === 0x65) { this.tState = START; this.onToken(FALSE, false); this.offset+= 4; }
      else { return this.charError(buffer, i); }
    }else if (this.tState === NULL1){ // u
      if (buffer[i] === 0x75) { this.tState = NULL2; }
      else { return this.charError(buffer, i); }
    }else if (this.tState === NULL2){ // l
      if (buffer[i] === 0x6c) { this.tState = NULL3; }
      else { return this.charError(buffer, i); }
    }else if (this.tState === NULL3){ // l
      if (buffer[i] === 0x6c) { this.tState = START; this.onToken(NULL, null); this.offset += 3; }
      else { return this.charError(buffer, i); }
    }
  }
};
// Signal the end of the input stream.  The byte tokenizer finalizes a number
// only when the byte following it is processed (the first non-number byte
// acts as its terminator), so a number that is the final token of the whole
// document (for example a bare root number) would otherwise never be
// delivered.  Call once after the last write(); documents ending in `}`,
// `]`, a closing quote or a complete keyword already terminate themselves.
proto.end = function () {
  if (this.tState === NUMBER1 || this.tState === NUMBER3) {
    var text = this.string;
    this.tState = START;
    var error = this.numberReviver(text);
    if (error) { return error; }
    this.string = undefined;
  }
  return this;
};
proto.onToken = function (token, value) {
  // Override this to get events
};

proto.parseError = function (token, value) {
  this.tState = STOP;
  this.onError(new Error("Unexpected " + Parser.toknam(token) + (value ? ("(" + JSON.stringify(value) + ")") : "") + " in state " + Parser.toknam(this.state)));
};
proto.push = function () {
  this.stack.push({value: this.value, key: this.key, mode: this.mode});
};
proto.pop = function () {
  var value = this.value;
  var parent = this.stack.pop();
  this.value = parent.value;
  this.key = parent.key;
  this.mode = parent.mode;
  this.emit(value);
  if (!this.mode) { this.state = VALUE; }
};
proto.emit = function (value) {
  if (this.mode) { this.state = COMMA; }
  this.onValue(value);
};
proto.onValue = function (value) {
  // Override me
};
proto.onPath = function (path, value, pathString, segments) {
  // Override me in path-projection mode.  `path` is a plain array of object
  // keys (strings) and array indices (numbers); the third argument is the
  // canonical "$.a[0].b" form and the fourth is the same segment array.
  // In projection mode `onValue(value, path)` is also invoked for every
  // match and `this.path` holds the segment array.
};
proto.treeToken = function (token, value) {
  if(this.state === VALUE){
    if(token === STRING || token === NUMBER || token === TRUE || token === FALSE || token === NULL){
      if (this.value) {
        this.value[this.key] = value;
      }
      this.emit(value);
    }else if(token === LEFT_BRACE){
      this.push();
      if (this.value) {
        this.value = this.value[this.key] = {};
      } else {
        this.value = {};
      }
      this.key = undefined;
      this.state = KEY;
      this.mode = OBJECT;
    }else if(token === LEFT_BRACKET){
      this.push();
      if (this.value) {
        this.value = this.value[this.key] = [];
      } else {
        this.value = [];
      }
      this.key = 0;
      this.mode = ARRAY;
      this.state = VALUE;
    }else if(token === RIGHT_BRACE){
      if (this.mode === OBJECT) {
        this.pop();
      } else {
        return this.parseError(token, value);
      }
    }else if(token === RIGHT_BRACKET){
      if (this.mode === ARRAY) {
        this.pop();
      } else {
        return this.parseError(token, value);
      }
    }else{
      return this.parseError(token, value);
    }
  }else if(this.state === KEY){
    if (token === STRING) {
      this.key = value;
      this.state = COLON;
    } else if (token === RIGHT_BRACE) {
      this.pop();
    } else {
      return this.parseError(token, value);
    }
  }else if(this.state === COLON){
    if (token === COLON) { this.state = VALUE; }
    else { return this.parseError(token, value); }
  }else if(this.state === COMMA){
    if (token === COMMA) {
      if (this.mode === ARRAY) { this.key++; this.state = VALUE; }
      else if (this.mode === OBJECT) { this.state = KEY; }

    } else if (token === RIGHT_BRACKET && this.mode === ARRAY || token === RIGHT_BRACE && this.mode === OBJECT) {
      this.pop();
    } else {
      return this.parseError(token, value);
    }
  }else{
    return this.parseError(token, value);
  }
};

// Dispatch token events to the path-projection engine when projection is
// configured, otherwise to the original full-document tree grammar.  Users
// may still replace `p.onToken` with their own raw-token handler after
// construction, which takes precedence exactly as in previous releases.
proto.onToken = function (token, value) {
  if (!this._pj) {
    // Allow configuration after construction via `p.paths = [...]` or
    // `p.projection = [...]` (the constructor option path is the normal
    // route).
    var configured = this.paths != null ? this.paths : this.projection;
    if (configured != null) {
      this.configureProjection({ paths: configured, match: this.match });
    }
  }
  if (this._pj) {
    return this.projectionToken(token, value);
  }
  return this.treeToken(token, value);
};

// ===========================================================================
// Path projection mode
//
// A path is an ordered list of segments: object keys are strings, array
// indices are numbers, and the single-segment wildcard `*` matches either.
// Path specifications accepted by configureProjection:
//   * a path string:        "a.b", "a[0].b", "a[*].id", "$.a.b", "$" (root)
//   * a segment array:      ["a", 0, "b"]  (the string "*" is a wildcard)
//   * a predicate function: function (segments) { ... }
//   * a RegExp tested against the canonical "$.a[0]" path string
//   * an array of any of the above (the requested path set)
//
// The engine keeps one tiny frame per open container (mode + slot segment +
// handling kind).  Containers that no requested path can reach are tracked
// only for bracket/grammar balance and never built.  A container that is
// itself an exact match is captured with the ordinary tree grammar into a
// single value which is emitted once (with all overlapping descendant
// matches) when the container closes.  Retained parser state is therefore
// O(current nesting depth + the largest single captured value).
// ===========================================================================

// Internal matcher marker for a wildcard segment (distinct from the literal
// object key "*", which compiles to the plain string "*").
var PJ_WILDCARD = { pjWildcard: true };

function pjWildcard(m) { return m === PJ_WILDCARD; }

// Parse a path string into an array of compiled segment matchers.
function parsePathString(spec) {
  var s = String(spec);
  var i = 0;
  var n = s.length;
  var out = [];

  // Optional leading JSONPath root marker "$" (and the dot that follows it).
  if (s.charAt(0) === "$") {
    i = 1;
    if (s.charAt(i) === ".") { i++; }
  }

  while (i < n) {
    var ch = s.charAt(i);

    if (ch === ".") {
      i++;
      var start = i;
      while (i < n && s.charAt(i) !== "." && s.charAt(i) !== "[") { i++; }
      var seg = s.slice(start, i);
      if (seg === "*") { out.push(PJ_WILDCARD); }
      else if (seg.length) { out.push(seg); }
    } else if (ch === "[") {
      i++;
      if (s.charAt(i) === "*" && s.charAt(i + 1) === "]") {
        out.push(PJ_WILDCARD);
        i += 2;
      } else if (s.charAt(i) === '"' || s.charAt(i) === "'") {
        var quote = s.charAt(i);
        i++;
        var buf = "";
        while (i < n && s.charAt(i) !== quote) {
          var c = s.charAt(i);
          if (c === "\\" && i + 1 < n) {
            var e = s.charAt(i + 1);
            if (e === "u" && i + 5 < n) {
              buf += String.fromCharCode(parseInt(s.slice(i + 2, i + 6), 16));
              i += 6;
              continue;
            }
            var escapes = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f",
                            "/": "/", "\\": "\\", '"': '"', "'": "'" };
            buf += Object.prototype.hasOwnProperty.call(escapes, e) ? escapes[e] : e;
            i += 2;
          } else {
            buf += c;
            i++;
          }
        }
        if (s.charAt(i) !== quote) {
          throw new Error("Unterminated quoted path segment in " + spec);
        }
        i++; // closing quote
        if (s.charAt(i) !== "]") {
          throw new Error("Missing closing ] in path " + spec);
        }
        i++; // closing bracket
        out.push(buf);
      } else {
        var j = i;
        while (j < n && s.charAt(j) !== "]") { j++; }
        if (j >= n) { throw new Error("Missing closing ] in path " + spec); }
        var raw = s.slice(i, j);
        if (/^[0-9]+$/.test(raw)) {
          out.push(parseInt(raw, 10));
        } else if (raw === "*") {
          out.push(PJ_WILDCARD);
        } else {
          out.push(raw);
        }
        i = j + 1;
      }
    } else {
      // Bare leading segment, e.g. "a.b" without a leading dot/$.
      var bareStart = i;
      while (i < n && s.charAt(i) !== "." && s.charAt(i) !== "[") { i++; }
      var bare = s.slice(bareStart, i);
      if (bare === "*") { out.push(PJ_WILDCARD); }
      else if (bare.length) { out.push(bare); }
    }
  }
  return out;
}

// Render a runtime segment path (strings for keys, numbers for indices).
function formatPath(path, style) {
  var s = style === "jsonpath" ? "$" : "";
  for (var i = 0; i < path.length; i++) {
    var seg = path[i];
    if (typeof seg === "number") {
      s += "[" + seg + "]";
    } else if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(seg)) {
      if (s === "") { s = seg; }
      else { s += "." + seg; }
    } else {
      var quoted = String(seg).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      s += '["' + quoted + '"]';
    }
  }
  return s;
}

function compileSpecs(specs) {
  var patterns = [];
  var predicates = [];
  for (var k = 0; k < specs.length; k++) {
    var spec = specs[k];
    if (typeof spec === "function") {
      predicates.push(spec);
    } else if (spec instanceof RegExp) {
      (function (re) {
        predicates.push(function (segments) {
          return re.test(formatPath(segments, "jsonpath"));
        });
      })(spec);
    } else if (Array.isArray(spec)) {
      patterns.push(spec.map(function (seg) {
        if (seg === PJ_WILDCARD || seg === Parser.WILDCARD || seg === "*") {
          return PJ_WILDCARD;
        }
        return seg;
      }));
    } else {
      patterns.push(parsePathString(spec));
    }
  }
  return { patterns: patterns, predicates: predicates };
}

// Normalize the many accepted constructor/config shapes into a matcher.
// Returns null when no projection was requested (full-document mode).
function compileProjection(options) {
  if (options == null) { return null; }
  var specs;
  var pathFormat = "array";
  var onPath = null;

  if (typeof options === "string" || Array.isArray(options) ||
      typeof options === "function" || options instanceof RegExp) {
    // Positional shorthand: one path specification (a segment array is a
    // single path, e.g. ["a", 0] means a -> 0).
    specs = [options];
  } else if (typeof options === "object") {
    if (options.pathFormat) { pathFormat = options.pathFormat; }
    if (typeof options.onPath === "function") { onPath = options.onPath; }

    var raw = options.paths;
    if (raw == null) {
      raw = options.path != null ? options.path : options.projection;
    }
    if (raw == null) {
      if (typeof options.match === "function") {
        specs = [options.match];
      } else {
        return null;
      }
    } else {
      specs = Array.isArray(raw) ? raw : [raw];
    }
    if (typeof options.match === "function" &&
        (!Array.isArray(raw) || raw.indexOf(options.match) === -1)) {
      specs.push(options.match);
    }
  } else {
    return null;
  }

  var compiled = compileSpecs(specs);
  compiled.pathFormat = pathFormat;
  compiled.onPath = onPath;
  compiled.specs = specs;
  return compiled;
}

function segmentMatches(matcher, actual) {
  if (pjWildcard(matcher)) { return true; }
  return matcher === actual;
}

// Does any requested path match the given absolute runtime path exactly?
function pathMatches(pj, path) {
  var i, j, p;
  for (i = 0; i < pj.patterns.length; i++) {
    p = pj.patterns[i];
    if (p.length !== path.length) { continue; }
    var ok = true;
    for (j = 0; j < p.length; j++) {
      if (!segmentMatches(p[j], path[j])) { ok = false; break; }
    }
    if (ok) { return true; }
  }
  for (i = 0; i < pj.predicates.length; i++) {
    if (pj.predicates[i](path.slice())) { return true; }
  }
  return false;
}

// Could a requested path match this container itself or one of its
// descendants?  Used to decide whether a subtree must be tracked at all.
// Custom predicates can inspect arbitrary paths, so they force full tracking.
function pathCanLead(pj, path) {
  var i, j, p;
  for (i = 0; i < pj.patterns.length; i++) {
    p = pj.patterns[i];
    if (p.length <= path.length) { continue; }
    var ok = true;
    for (j = 0; j < path.length; j++) {
      if (!segmentMatches(p[j], path[j])) { ok = false; break; }
    }
    if (ok) { return true; }
  }
  return pj.predicates.length > 0;
}

// Minimal tree builder used only for a container that is itself a requested
// value.  It drives the proven tree grammar with a lightweight context so a
// matched value is materialized exactly as JSON.parse would produce it.
function CaptureBuilder(parser) {
  this.state = VALUE;
  this.value = undefined;
  this.key = undefined;
  this.mode = undefined;
  this.stack = [];
  this.root = undefined;
  this.parser = parser;
}
// Reuse the grammar's push/pop/emit/parseError machinery.
CaptureBuilder.prototype = Object.create(Parser.prototype);
CaptureBuilder.prototype.constructor = CaptureBuilder;
CaptureBuilder.prototype.token = function (token, value) {
  Parser.prototype.treeToken.call(this, token, value);
};
CaptureBuilder.prototype.onValue = function (value) {
  // The tree grammar emits every completed node; only the root emission
  // happens after its frame has been popped (empty stack).
  if (this.stack.length === 0) { this.root = value; }
};
CaptureBuilder.prototype.onError = function (err) {
  this.parser.onError(err);
};

proto.configureProjection = function (options) {
  var pj = compileProjection(options);
  this._pj = pj;
  this.pjState = VALUE;
  this.pjStack = [];
  if (pj && pj.onPath) { this.onPath = pj.onPath; }
  return !!pj;
};

// Replace the requested path set after construction.
proto.setPaths = function (paths) {
  return this.configureProjection({ paths: paths });
};

// Fluent entry point: enable projection on this parser and optionally
// register the delivery callback, e.g.
//   var p = new Parser();
//   p.project(['items[*].id'], function (path, value) { ... });
//   stream.pipe? ... p.write(chunk)
proto.project = function (paths, onPath) {
  this.configureProjection({ paths: paths });
  if (typeof onPath === "function") { this.onPath = onPath; }
  return this;
};

// Add one path specification to an active projection (call before write()).
proto.addPath = function (spec) {
  if (!this._pj) {
    this.configureProjection({ paths: [spec] });
    return this;
  }
  this._pj.specs.push(spec);
  var recompiled = compileSpecs(this._pj.specs);
  this._pj.patterns = recompiled.patterns;
  this._pj.predicates = recompiled.predicates;
  return this;
};

proto._pjParseError = function (token, value) {
  // Report against the projection grammar state for accurate messages.
  this.state = this.pjState;
  return this.parseError(token, value);
};

proto._pjCaptureFrame = function () {
  for (var i = this.pjStack.length - 1; i >= 0; i--) {
    if (this.pjStack[i].kind === "capture") { return this.pjStack[i]; }
  }
  return null;
};

// Absolute path of the value currently sitting in the parser's value slot
// (the scalar about to complete, or the container about to open).
proto._pjCurrentPath = function () {
  var stack = this.pjStack;
  var path = [];
  var i, f;
  for (i = 0; i < stack.length; i++) {
    f = stack[i];
    if (f.seg !== null && f.seg !== undefined) { path.push(f.seg); }
  }
  var top = stack[stack.length - 1];
  if (top) {
    path.push(top.mode === OBJECT ? top.key : top.index);
  }
  return path;
};

proto._pjDeliver = function (path, value) {
  var pj = this._pj;
  this.path = path;

  var pathArg = path;
  if (pj.pathFormat === "string") {
    pathArg = formatPath(path, "dot");
  } else if (pj.pathFormat === "jsonpath") {
    pathArg = formatPath(path, "jsonpath");
  }

  if (typeof this.onPath === "function") {
    this.onPath(pathArg, value, formatPath(path, "jsonpath"), path);
  }
  // Also feed the classic onValue extension point with the explicit path so
  // consumers built around the original event API keep working.
  if (typeof this.onValue === "function") {
    this.onValue(value, path);
  }
};

// After a captured container completes, walk the materialized value in
// post-order (children before parents) and deliver every matching node.
// This reproduces the parser's natural completion order while keeping the
// captured subtree as the only retained hit value.
proto._pjDeliverTree = function (basePath, root) {
  var self = this;
  (function walk(path, value) {
    if (Array.isArray(value)) {
      for (var i = 0; i < value.length; i++) {
        walk(path.concat(i), value[i]);
      }
    } else if (value !== null && typeof value === "object") {
      for (var key in value) {
        if (Object.prototype.hasOwnProperty.call(value, key)) {
          walk(path.concat(key), value[key]);
        }
      }
    }
    if (pathMatches(self._pj, path)) {
      self._pjDeliver(path, value);
    }
  })(basePath, root);
};

proto._pjOpenContainer = function (token, value) {
  var stack = this.pjStack;
  var parent = stack[stack.length - 1];
  var path = this._pjCurrentPath();
  var isObject = token === LEFT_BRACE;
  var enclosingCapture = this._pjCaptureFrame();

  // Mirror the classic grammar's stack/key/mode bookkeeping (without
  // retaining any container values) so onValue-based path derivation and
  // error reporting behave exactly as in full-document mode.
  this.stack.push({ value: this.value, key: this.key, mode: this.mode });
  if (isObject) {
    this.key = undefined;
    this.mode = OBJECT;
    this.state = KEY;
    this.pjState = KEY;
  } else {
    this.key = 0;
    this.mode = ARRAY;
    this.state = VALUE;
    this.pjState = VALUE;
  }

  var kind;
  var cap = null;
  if (enclosingCapture) {
    // Nested inside a captured hit: the enclosing CaptureBuilder builds it.
    kind = "inner";
  } else if (pathMatches(this._pj, path)) {
    kind = "capture";
    cap = new CaptureBuilder(this);
  } else if (pathCanLead(this._pj, path)) {
    kind = "track";
  } else {
    kind = "skip";
  }

  var frame = {
    mode: isObject ? OBJECT : ARRAY,
    seg: path.length ? path[path.length - 1] : null,
    key: undefined,
    index: 0,
    kind: kind,
    cap: cap,
    path: path
  };
  stack.push(frame);

  // Feed the opening token to the new capture builder (tokens are otherwise
  // forwarded by projectionToken for frames already inside a capture).
  if (cap) { cap.token(token, value); }
};

proto._pjCloseContainer = function () {
  var stack = this.pjStack;
  var frame = stack.pop();

  // Restore classic grammar context, mirroring proto.pop minus emission.
  var parentFrame = this.stack.pop();
  if (parentFrame) {
    this.key = parentFrame.key;
    this.mode = parentFrame.mode;
  } else {
    this.key = undefined;
    this.mode = undefined;
  }

  var parentPj = stack[stack.length - 1];
  this.pjState = parentPj ? COMMA : VALUE;
  this.state = this.pjState;

  if (frame.kind === "capture" && frame.cap) {
    this._pjDeliverTree(frame.path, frame.cap.root);
  }
};

proto.projectionToken = function (token, value) {
  var stack = this.pjStack;

  // Keep the legacy parser state field in sync so error reporting and
  // onValue consumers inspecting `this.state` see the same grammar position.
  this.state = this.pjState;

  // Forward every token belonging to a captured subtree to its builder.
  var capFrame = this._pjCaptureFrame();
  if (capFrame) { capFrame.cap.token(token, value); }

  if (this.pjState === VALUE) {
    if (token === STRING || token === NUMBER || token === TRUE ||
        token === FALSE || token === NULL) {
      if (!capFrame) {
        var path = this._pjCurrentPath();
        if (pathMatches(this._pj, path)) {
          this._pjDeliver(path, value);
        }
      }
      // A completed value leaves the current container expecting a comma
      // or the closing bracket/brace (root values stay in VALUE state).
      if (stack.length) { this.pjState = COMMA; }
    } else if (token === LEFT_BRACE || token === LEFT_BRACKET) {
      this._pjOpenContainer(token, value);
    } else if (token === RIGHT_BRACE) {
      if (!stack.length || stack[stack.length - 1].mode !== OBJECT) {
        return this._pjParseError(token, value);
      }
      this._pjCloseContainer();
    } else if (token === RIGHT_BRACKET) {
      if (!stack.length || stack[stack.length - 1].mode !== ARRAY) {
        return this._pjParseError(token, value);
      }
      this._pjCloseContainer();
    } else {
      return this._pjParseError(token, value);
    }
  } else if (this.pjState === KEY) {
    if (token === STRING) {
      stack[stack.length - 1].key = value;
      // Mirror the classic grammar's key slot so the legacy onValue path
      // derivation (this.stack + this.key) stays accurate in projection mode.
      this.key = value;
      this.pjState = COLON;
    } else if (token === RIGHT_BRACE) {
      if (!stack.length || stack[stack.length - 1].mode !== OBJECT) {
        return this._pjParseError(token, value);
      }
      this._pjCloseContainer();
    } else {
      return this._pjParseError(token, value);
    }
  } else if (this.pjState === COLON) {
    if (token === COLON) {
      this.pjState = VALUE;
    } else {
      return this._pjParseError(token, value);
    }
  } else if (this.pjState === COMMA) {
    var topFrame = stack[stack.length - 1];
    if (token === COMMA) {
      if (!topFrame) { return this._pjParseError(token, value); }
      if (topFrame.mode === ARRAY) {
        topFrame.index++;
        // The classic grammar reuses `this.key` as the array index.
        this.key++;
        this.pjState = VALUE;
      } else if (topFrame.mode === OBJECT) {
        this.pjState = KEY;
      } else {
        return this._pjParseError(token, value);
      }
    } else if ((token === RIGHT_BRACKET && topFrame && topFrame.mode === ARRAY) ||
               (token === RIGHT_BRACE && topFrame && topFrame.mode === OBJECT)) {
      this._pjCloseContainer();
    } else {
      return this._pjParseError(token, value);
    }
  } else {
    return this._pjParseError(token, value);
  }
};

// Convenience helper: project a complete input (string, Buffer, or an array
// of chunks) against `paths` and return the ordered [[pathSegments, value],
// ...] events.  `paths` uses the same specification forms as the Parser
// constructor option (an array of specs; a single spec may be passed too).
Parser.project = function (input, paths, onMatch) {
  var parser = new Parser({ paths: paths });
  var events = [];
  parser.onPath = function (path, value) {
    var event = [path, value];
    events.push(event);
    if (typeof onMatch === "function") { onMatch(path, value); }
  };
  var chunks;
  if (input == null) {
    chunks = [];
  } else if (Array.isArray(input)) {
    chunks = input;
  } else {
    chunks = [input];
  }
  for (var i = 0; i < chunks.length; i++) {
    parser.write(chunks[i]);
  }
  parser.end();
  return events;
};

// Path helpers for users building or inspecting specifications.
Parser.Path = {
  parse: parsePathString,
  format: formatPath,
  wildcard: PJ_WILDCARD
};
Parser.WILDCARD = PJ_WILDCARD;

// Override to implement your own number reviver.
// Any value returned is treated as error and will interrupt parsing.
proto.numberReviver = function (text) {
  var result = Number(text);

  if (isNaN(result)) {
    return this.charError(buffer, i);
  }

  if ((text.match(/[0-9]+/) == text) && (result.toString() != text)) {
    // Long string of digits which is an ID string and not valid and/or safe JavaScript integer Number
    this.onToken(STRING, text);
  } else {
    this.onToken(NUMBER, result);
  }
}

Parser.C = C;

module.exports = Parser;
