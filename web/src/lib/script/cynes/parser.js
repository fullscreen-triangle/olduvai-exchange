/**
 * CyneScript parser: tokens to an abstract syntax tree, by recursive descent.
 *
 * # The grammar
 *
 * ```
 * program    := statement*
 * statement  := 'declare' 'coord' NAME '=' scoord
 *             | 'const' NAME ':' ('number'|'string'|'coord'|'measurement') '=' expr
 *             | 'partition' NAME '{' (NAME 'in' num ':' num ',' num ':' num ',' num ':' num ','?)* '}'
 *             | 'satellite' 'constellation' NAME 'count' '=' expr 'altitude' '=' expr
 *             | ('satellite'|'satellites') 'show'
 *             | 'track' NAME ('metres'|'degrees')? '{' (num ':' num ',' num)* '}'
 *             | 'track' 'show' NAME?
 *             | 'load' 'position' 'from' 'ledger'
 *             | 'load' 'track' NAME? ('from' STRING)?
 *             | 'measure' modality? at? ('store' NAME)? ('into' NAME)?
 *             | 'atmosphere' modality? at? ('(' num ')')? ('store' NAME)? ('into' NAME)?
 *             | 'entropy' 'of'? (modality|'features')? ('of' NAME)? at? ('store' NAME)? ('into' NAME)?
 *             | 'resolve' 'position' 'from' (scoord | NAME)
 *             | 'triangulate' 'with' expr ('satellite'|'satellites')
 *             | 'position' 'show'?
 *             | 'accuracy' 'check' 'target' '=' num UNIT?
 *             | 'validate' 'circular' 'closure' 'rmse' '<' num UNIT?
 *             | 'validate' 'position' 'against' 'known'
 *             | 'emit' NAME | 'log' STRING | 'output' expr
 *             | 'if' expr 'do' statement* ('else' statement*)? 'end'
 *             | 'for' NAME '=' expr 'to' expr ('step' expr)? 'do' statement* 'end'
 *             | NAME '=' expr
 * at         := 'at' (scoord | 'here' | NAME)
 * scoord     := 'S' '(' expr ',' expr ',' expr ')'
 * expr       := or ; or := and ('||' and)* ; and := eq ('&&' eq)* ; eq := cmp (('=='|'!=') cmp)*
 * cmp        := add (('<'|'>'|'<='|'>=') add)* ; add := mul (('+'|'-') mul)*
 * mul        := unary (('*'|'/'|'%') unary)* ; unary := ('!'|'-') unary | primary
 * primary    := num UNIT? | STRING | scoord | '(' expr ')'
 *             | NAME '(' (expr (',' expr)*)? ')' | (NAME|'position'|'track') ('.' WORD)?
 * ```
 *
 * # Where this comes from
 *
 * A port of `sighthound/cynegeticus/compiler/src/parser.ts`. Every production the donor has is
 * here with the same shape and the same node names, including the one its own README gets
 * wrong: the README writes `accuracy check target 10 m`, the parser requires
 * `accuracy check target = 10 m`, and this follows the parser.
 *
 * # ⚠️ What the donor parser did that this one does not, and what replaces it
 *
 * 1. **It skipped what it did not understand.** `parseStatement` ends with *"Try to skip
 *    unknown tokens"* and returns nothing, so the README's own example —
 *    `entropy of vibrational into S_local` — "parsed" by discarding `of`, `vibrational`, `into`
 *    and `S_local` one at a time. A script could run having ignored most of itself.
 *    *Replacement:* an unrecognised statement is a diagnostic at its line and column, the rest
 *    of that line is skipped as one unit, and — since any error diagnostic stops the run
 *    (`executor.js`) — nothing executes until the author has seen it.
 * 2. **Its loops could not be written.** `for` consumes `TokenType.TO` and `TokenType.STEP`,
 *    neither of which exists, and no block has a terminator: an `if` body runs to the end of
 *    the file. *Replacement:* `to` and `step` are words, and a block ends at `end`. A block
 *    still open at the end of the script is closed there with a **warning**, so a donor-style
 *    script whose last block runs to the end of the file is still accepted.
 * 3. **`const` could not be written either.** It matched the type name against the *literal*
 *    token types `NUMBER` and `STRING`, so `const n: number = 3` failed on the word `number`.
 *    *Replacement:* the type is read as a word.
 * 4. **Declarations had to come first.** *Replacement:* one ordered list of statements. The
 *    interpreter reports steps in source order, and a declaration is a step like any other.
 *
 * # ⭐ What is added, and only this
 *
 * `load position from ledger`, `load track`, the inline `track NAME { t: e, n … }` literal,
 * `track show`, `satellites show`, and member access (`position.sigma`, `track.mean_speed`).
 * Each exists because a verb in `interpreter.js` reaches real data through it; none is sugar.
 * Three donor forms are loosened rather than changed: `atmosphere` no longer *requires* its
 * `(n)` argument, `entropy` accepts `of`, and `resolve position from` accepts a name as well as
 * a literal — so the natural script `entropy into F` … `resolve position from F` parses, and
 * gets its answer from the interpreter rather than a syntax error.
 *
 * # ⚠️ Pure
 *
 * Tokens in, `{ program, diagnostics }` out. No clock, no RNG, no I/O.
 */

import { T, tokenize } from "./lexer.js";

export const MODALITIES = Object.freeze([
  "vibrational",
  "rotational",
  "translational",
  "collisional",
  "energy",
]);

const MODALITY_TYPES = MODALITIES.map((m) => m.toUpperCase());

const CONST_TYPES = Object.freeze(["number", "string", "coord", "measurement"]);

/** The donor's precedence chain, lowest-binding first. */
const LEVELS = Object.freeze([
  [T.OR],
  [T.AND],
  [T.EQ, T.NEQ],
  [T.LT, T.GT, T.LTE, T.GTE],
  [T.PLUS, T.MINUS],
  [T.STAR, T.SLASH, T.PERCENT],
]);

/** Internal: unwinds one statement. Never escapes [`parse`]. */
class ParseError extends Error {}

const describeToken = (t) => (t.type === T.EOF ? "the end of the script" : `"${t.text}"`);

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.current = 0;
    this.diagnostics = [];
    /** True between the `{` and `}` of a partition or track literal. See `recover`. */
    this.inBraces = false;
  }

  // -- token helpers --------------------------------------------------------

  peek(k = 0) {
    return this.tokens[Math.min(this.current + k, this.tokens.length - 1)];
  }

  previous() {
    return this.tokens[this.current - 1];
  }

  atEnd() {
    return this.peek().type === T.EOF;
  }

  check(...types) {
    return types.includes(this.peek().type);
  }

  advance() {
    if (!this.atEnd()) this.current += 1;
    return this.previous();
  }

  match(...types) {
    if (this.check(...types)) {
      this.advance();
      return true;
    }
    return false;
  }

  /** Is the next token the plain word `word`? For words read contextually, not reserved. */
  checkWord(word) {
    const t = this.peek();
    return t.type === T.IDENTIFIER && t.text.toLowerCase() === word;
  }

  fail(message, token = this.peek()) {
    this.diagnostics.push({
      severity: "error",
      message,
      line: token.line,
      column: token.column,
      length: token.length,
    });
    throw new ParseError(message);
  }

  consume(type, what) {
    if (this.check(type)) return this.advance();
    return this.fail(`Expected ${what}, found ${describeToken(this.peek())}.`);
  }

  name(what) {
    if (this.check(T.IDENTIFIER)) return this.advance().text;
    return this.fail(`Expected ${what}, found ${describeToken(this.peek())}.`);
  }

  /** A number with an optional leading minus, as the donor's `parseFloat` reads one. */
  number(what = "a number") {
    let sign = 1;
    while (this.match(T.MINUS)) sign = -sign;
    if (this.check(T.NUMBER)) return sign * this.advance().value;
    return this.fail(`Expected ${what}, found ${describeToken(this.peek())}.`);
  }

  unit() {
    return this.check(T.UNIT) ? this.advance().text : null;
  }

  // -- program --------------------------------------------------------------

  /**
   * Resynchronise after a statement failed.
   *
   * ⚠️ **Skip as little as possible, and never past something unreported.** Three cases:
   *
   * - The failure is inside a `{ … }` literal: skip to its closing brace. The rows of a broken
   *   track are not statements, and reporting each one as "does not begin a statement" would
   *   bury the one real error under a line of noise per row.
   * - The failure is still on the line the statement began on: skip the rest of that line, as
   *   one unit. Skipping a token at a time, as the donor does, turns one wrong line into a
   *   diagnostic per word.
   * - The failure is on a *later* line — `emit` at the end of a line fails on whatever opens
   *   the next: skip nothing. That next line is usually a perfectly good statement.
   *
   * ⚠️ What this deliberately does **not** do is skip onward to the next keyword. That was the
   * first version, and it swallowed every unrecognised line after the first without a word —
   * the donor's silent skip, reintroduced by the recovery code. Each bad line now reaches
   * `statement()` and gets its own diagnostic.
   */
  recover(startLine) {
    if (this.inBraces) {
      while (!this.atEnd() && !this.check(T.RBRACE)) this.advance();
      this.match(T.RBRACE);
      this.inBraces = false;
      return;
    }
    if (this.peek().line === startLine) {
      while (!this.atEnd() && this.peek().line === startLine) this.advance();
    }
  }

  program() {
    const body = [];
    while (!this.atEnd()) {
      if (this.check("END", "ELSE")) {
        const t = this.advance();
        this.diagnostics.push({
          severity: "error",
          message: `"${t.text}" here does not close anything: no block is open.`,
          line: t.line,
          column: t.column,
          length: t.length,
        });
        continue;
      }
      const stmt = this.guarded();
      if (stmt) body.push(stmt);
    }
    return { type: "Program", body, line: 1, column: 1 };
  }

  /** One statement, or `null` after recording a diagnostic and resynchronising. */
  guarded() {
    const start = this.peek();
    const before = this.current;
    try {
      return this.statement();
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      this.recover(start.line);
      // ⚠️ Guarantee progress. A failure on a token that itself starts a statement would
      // otherwise be retried for ever.
      if (this.current === before) this.advance();
      return null;
    }
  }

  block(opener, ...terminators) {
    const body = [];
    while (!this.atEnd() && !this.check(...terminators)) {
      const stmt = this.guarded();
      if (stmt) body.push(stmt);
    }
    if (this.atEnd()) {
      this.diagnostics.push({
        severity: "warning",
        message: `This "${opener.text}" block is not closed with "end"; it was closed at the end of the script.`,
        line: opener.line,
        column: opener.column,
        length: opener.length,
      });
    }
    return body;
  }

  // -- statements -----------------------------------------------------------

  statement() {
    const t = this.peek();
    const at = { line: t.line, column: t.column };

    switch (t.type) {
      case "DECLARE":
        this.advance();
        this.consume("COORD", '"coord"');
        return this.coordinateDecl(at);
      case "CONST":
        this.advance();
        return this.constDecl(at);
      case "PARTITION":
        this.advance();
        return this.partitionDecl(at);
      case "SATELLITE":
      case "SATELLITES":
        this.advance();
        if (this.match("SHOW")) return { type: "SatellitesStmt", ...at };
        if (t.type === "SATELLITE") return this.orbitDecl(at);
        return this.fail(`Expected "show" after "${t.text}", found ${describeToken(this.peek())}.`);
      case "TRACK":
        this.advance();
        return this.trackStatement(at);
      case "LOAD":
        this.advance();
        return this.loadStatement(at);
      case "MEASURE":
      case "ATMOSPHERE":
      case "ENTROPY":
        return this.measurementStmt(at);
      case "RESOLVE":
      case "TRIANGULATE":
      case "POSITION":
      case "ACCURACY":
        return this.positionStmt(at);
      case "VALIDATE":
        return this.validationStmt(at);
      case "EMIT":
      case "LOG":
      case "OUTPUT":
        return this.emitStmt(at);
      case "IF":
        return this.ifStmt(at);
      case "FOR":
        return this.forStmt(at);
      default:
        break;
    }

    if (t.type === T.IDENTIFIER && this.peek(1).type === T.EQUALS) {
      const target = this.advance().text;
      this.advance();
      return { type: "AssignmentStmt", target, value: this.expression(), ...at };
    }

    return this.fail(`${describeToken(t)} does not begin a statement.`);
  }

  coordinateDecl(at) {
    const name = this.name("a coordinate name");
    this.consume(T.EQUALS, '"="');
    return { type: "CoordinateDecl", name, value: this.scoord(), ...at };
  }

  constDecl(at) {
    const name = this.name("a constant name");
    this.consume(T.COLON, '":"');
    const word = this.peek();
    const text = word.text.toLowerCase();
    if (!(word.type === T.IDENTIFIER || word.type === "COORD" || word.type === "MEASUREMENT") || !CONST_TYPES.includes(text)) {
      return this.fail(`Expected a type (${CONST_TYPES.join(", ")}), found ${describeToken(word)}.`);
    }
    this.advance();
    this.consume(T.EQUALS, '"="');
    return { type: "ConstDecl", name, valueType: text, value: this.expression(), ...at };
  }

  partitionDecl(at) {
    const name = this.name("a partition name");
    this.consume(T.LBRACE, '"{"');
    this.inBraces = true;
    const regions = [];
    while (!this.check(T.RBRACE) && !this.atEnd()) {
      const first = this.peek();
      const regionName = this.name("a region name");
      this.consume("IN", '"in"');
      const bounds = [];
      for (let i = 0; i < 3; i += 1) {
        if (i > 0) this.consume(T.COMMA, '","');
        const lo = this.number("a lower bound");
        this.consume(T.COLON, '":"');
        const hi = this.number("an upper bound");
        if (!(hi >= lo)) {
          this.fail(`Region "${regionName}": ${lo}:${hi} is not an interval.`, first);
        }
        bounds.push([lo, hi]);
      }
      regions.push({ name: regionName, bounds, line: first.line, column: first.column });
      this.match(T.COMMA);
    }
    this.consume(T.RBRACE, '"}"');
    this.inBraces = false;
    return { type: "PartitionDecl", name, regions, ...at };
  }

  orbitDecl(at) {
    this.consume("CONSTELLATION", '"constellation" or "show"');
    const name = this.name("a constellation name");
    this.consume("COUNT", '"count"');
    this.consume(T.EQUALS, '"="');
    const count = this.expression();
    this.consume("ALTITUDE", '"altitude"');
    this.consume(T.EQUALS, '"="');
    const altitude = this.expression();
    return { type: "OrbitDecl", name, count, altitude, ...at };
  }

  /**
   * `track show NAME?`, or the inline literal `track NAME frame? { t: a, b … }`.
   *
   * ⭐ The literal exists so a tutorial can carry its own data. The donor's tutorials open with
   * `load geojson from "user_trajectory.geojson"` — a file the reader does not have — so not
   * one of them could be run as written. A track typed into the script is small, visible, and
   * exactly what the features are then computed from.
   *
   * Rows are `t: e, n` in metres east and north (the default, or `metres`), or `t: lat, lon`
   * after `degrees`. Newlines are not significant; each row is three numbers and two marks.
   */
  trackStatement(at) {
    if (this.match("SHOW")) {
      const name = this.check(T.IDENTIFIER) && this.peek(1).type !== T.EQUALS ? this.advance().text : null;
      return { type: "TrackShowStmt", name, ...at };
    }
    const name = this.name('a track name, or "show"');
    let frame = "metres";
    if (this.checkWord("metres") || this.checkWord("degrees")) {
      frame = this.advance().text.toLowerCase();
    }
    this.consume(T.LBRACE, '"{"');
    this.inBraces = true;
    const rows = [];
    while (!this.check(T.RBRACE) && !this.atEnd()) {
      const first = this.peek();
      const t = this.number("a time");
      this.consume(T.COLON, '":" after the time');
      const a = this.number(frame === "degrees" ? "a latitude" : "an easting");
      this.consume(T.COMMA, '","');
      const b = this.number(frame === "degrees" ? "a longitude" : "a northing");
      rows.push({ t, a, b, line: first.line, column: first.column });
      this.match(T.COMMA);
    }
    this.consume(T.RBRACE, '"}"');
    this.inBraces = false;
    return { type: "TrackDecl", name, frame, rows, ...at };
  }

  loadStatement(at) {
    if (this.match("POSITION")) {
      this.consume("FROM", '"from"');
      this.consume("LEDGER", '"ledger"');
      return { type: "LoadPositionStmt", ...at };
    }
    if (this.match("TRACK")) {
      const name = this.check(T.IDENTIFIER) && this.peek(1).type !== T.EQUALS ? this.advance().text : null;
      let source = null;
      if (this.match("FROM")) source = this.consume(T.STRING, "a quoted source").value;
      return { type: "LoadTrackStmt", name, source, ...at };
    }
    return this.fail(`Expected "position" or "track" after "load", found ${describeToken(this.peek())}.`);
  }

  atClause() {
    if (!this.match("AT")) return null;
    if (this.check(T.S)) return this.scoord();
    if (this.match("HERE")) return "here";
    return this.name('a location: "here", a name, or S(…)');
  }

  measurementStmt(at) {
    const subtype = this.advance().text.toLowerCase();
    let modality = null;
    let features = false;
    let trackName = null;
    let param = null;

    if (subtype === "entropy") {
      // `entropy of vibrational`, `entropy of yard`, `entropy features of yard`.
      const sawOf = this.match("OF");
      if (this.check(...MODALITY_TYPES)) {
        modality = this.advance().text.toLowerCase();
      } else if (this.checkWord("features") && this.peek(1).type !== T.EQUALS) {
        this.advance();
        features = true;
      } else if (sawOf) {
        trackName = this.name("a modality, \"features\", or a track name");
      }
      if (trackName === null && this.match("OF")) trackName = this.name("a track name");
    } else if (this.check(...MODALITY_TYPES)) {
      modality = this.advance().text.toLowerCase();
    }

    const location = this.atClause();

    if (subtype === "atmosphere" && this.match(T.LPAREN)) {
      param = this.number("a number");
      this.consume(T.RPAREN, '")"');
    }

    let storeAs = null;
    let intoVar = null;
    if (this.match("STORE")) storeAs = this.name("a name to store under");
    if (this.match("INTO")) intoVar = this.name("a name to put the result into");

    return {
      type: "MeasurementStmt",
      subtype,
      modality,
      features,
      trackName,
      location,
      param,
      storeAs,
      intoVar,
      ...at,
    };
  }

  positionStmt(at) {
    if (this.match("RESOLVE")) {
      this.consume("POSITION", '"position"');
      this.consume("FROM", '"from"');
      const from = this.check(T.S) ? this.scoord() : { type: "VariableRef", name: this.name("S(…) or a name"), ...at };
      return { type: "PositionStmt", action: "resolve", from, ...at };
    }
    if (this.match("TRIANGULATE")) {
      this.consume("WITH", '"with"');
      const satelliteCount = this.expression();
      if (!this.match("SATELLITE", "SATELLITES")) {
        this.fail(`Expected "satellites", found ${describeToken(this.peek())}.`);
      }
      return { type: "PositionStmt", action: "triangulate", satelliteCount, ...at };
    }
    if (this.match("POSITION")) {
      this.match("SHOW");
      return { type: "PositionStmt", action: "show", ...at };
    }
    this.consume("ACCURACY", '"accuracy"');
    this.consume("CHECK", '"check"');
    this.consume("TARGET", '"target"');
    this.consume(T.EQUALS, '"=" — the form is: accuracy check target = 10 m');
    const targetAccuracy = this.number("a target");
    return { type: "PositionStmt", action: "accuracy_check", targetAccuracy, unit: this.unit(), ...at };
  }

  validationStmt(at) {
    this.consume("VALIDATE", '"validate"');
    if (this.match("CIRCULAR")) {
      this.consume("CLOSURE", '"closure"');
      this.consume("RMSE", '"rmse"');
      this.consume(T.LT, '"<"');
      const threshold = this.number("a threshold");
      return {
        type: "ValidationStmt",
        validationType: "circular_closure",
        threshold,
        thresholdUnit: this.unit(),
        ...at,
      };
    }
    if (this.match("POSITION")) {
      this.consume("AGAINST", '"against"');
      this.consume("KNOWN", '"known"');
      return { type: "ValidationStmt", validationType: "position_against_known", ...at };
    }
    return this.fail(`Expected "circular closure" or "position against known", found ${describeToken(this.peek())}.`);
  }

  emitStmt(at) {
    if (this.match("EMIT")) {
      return { type: "EmitStmt", emitType: "emit", identifier: this.name("a name to emit"), ...at };
    }
    if (this.match("LOG")) {
      return { type: "EmitStmt", emitType: "log", message: this.consume(T.STRING, "a quoted message").value, ...at };
    }
    this.consume("OUTPUT", '"output"');
    return { type: "EmitStmt", emitType: "output", value: this.expression(), ...at };
  }

  ifStmt(at) {
    const opener = this.consume("IF", '"if"');
    const condition = this.expression();
    this.consume("DO", '"do"');
    const thenBranch = this.block(opener, "ELSE", "END");
    let elseBranch = null;
    if (this.match("ELSE")) elseBranch = this.block(opener, "END");
    this.match("END");
    return { type: "IfStmt", condition, thenBranch, elseBranch, ...at };
  }

  forStmt(at) {
    const opener = this.consume("FOR", '"for"');
    const variable = this.name("a loop variable");
    this.consume(T.EQUALS, '"="');
    const start = this.expression();
    this.consume("TO", '"to"');
    const end = this.expression();
    const stepExpr = this.match("STEP") ? this.expression() : null;
    this.consume("DO", '"do"');
    const body = this.block(opener, "END");
    this.match("END");
    return { type: "ForLoopStmt", variable, start, end, step: stepExpr, body, ...at };
  }

  // -- expressions ----------------------------------------------------------

  expression() {
    return this.binary(0);
  }

  binary(level) {
    if (level === LEVELS.length) return this.unary();
    let expr = this.binary(level + 1);
    while (this.check(...LEVELS[level])) {
      const op = this.advance();
      const right = this.binary(level + 1);
      expr = { type: "BinaryOp", operator: op.text, left: expr, right, line: op.line, column: op.column };
    }
    return expr;
  }

  unary() {
    if (this.check(T.NOT, T.MINUS)) {
      const op = this.advance();
      return { type: "UnaryOp", operator: op.text, operand: this.unary(), line: op.line, column: op.column };
    }
    return this.primary();
  }

  primary() {
    const t = this.peek();
    const at = { line: t.line, column: t.column };

    if (this.match(T.NUMBER)) {
      return { type: "NumberLiteral", value: t.value, unit: this.unit(), ...at };
    }
    if (this.match(T.STRING)) return { type: "StringLiteral", value: t.value, ...at };
    if (this.check(T.S)) return this.scoord();
    if (this.match(T.LPAREN)) {
      const expr = this.expression();
      this.consume(T.RPAREN, '")"');
      return expr;
    }

    if (this.check(T.IDENTIFIER, "POSITION", "TRACK")) {
      this.advance();
      const isWord = t.type !== T.IDENTIFIER;

      if (!isWord && this.match(T.LPAREN)) {
        const args = [];
        if (!this.check(T.RPAREN)) {
          do {
            args.push(this.expression());
          } while (this.match(T.COMMA));
        }
        this.consume(T.RPAREN, '")"');
        return { type: "CallExpr", function: t.text, arguments: args, ...at };
      }

      if (this.match(T.DOT)) {
        // ⚠️ Any word may follow the dot, reserved or not: `track.count` must work although
        // `count` is a keyword the donor reserved for the constellation declaration.
        const field = this.peek();
        if (field.type === T.EOF || !/^[A-Za-z_]/.test(field.text)) {
          return this.fail(`Expected a field name after ".", found ${describeToken(field)}.`);
        }
        this.advance();
        return { type: "MemberRef", object: isWord ? t.type.toLowerCase() : t.text, field: field.text, ...at };
      }

      if (isWord) {
        return this.fail(`"${t.text}" is not a value on its own; read a field of it, such as ${t.text}.${t.type === "POSITION" ? "sigma" : "count"}.`, t);
      }
      return { type: "VariableRef", name: t.text, ...at };
    }

    return this.fail(`Expected a value, found ${describeToken(t)}.`);
  }

  scoord() {
    const t = this.consume(T.S, '"S("');
    this.consume(T.LPAREN, '"("');
    const sk = this.expression();
    this.consume(T.COMMA, '","');
    const st = this.expression();
    this.consume(T.COMMA, '","');
    const se = this.expression();
    this.consume(T.RPAREN, '")"');
    return { type: "SCoord", sk, st, se, line: t.line, column: t.column };
  }
}

/**
 * Parse source text.
 *
 * Returns `{ program, diagnostics }`. `program` is always present — with whatever statements
 * parsed — and `diagnostics` carries the lexer's and the parser's together, sorted by position,
 * each `{ severity, message, line, column, length }`.
 *
 * ⚠️ A program is returned even when there are errors, so an editor can still show structure.
 * It must not be *run*: `executor.js` refuses any parse with an error-severity diagnostic, and
 * that refusal is the replacement for the donor's skip-and-carry-on.
 */
export function parse(source) {
  const lexed = tokenize(source);
  const parser = new Parser(lexed.tokens);
  const program = parser.program();
  const diagnostics = [...lexed.diagnostics, ...parser.diagnostics].sort(
    (a, b) => a.line - b.line || a.column - b.column
  );
  return { program, diagnostics };
}
