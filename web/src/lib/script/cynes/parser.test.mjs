/**
 * `parser.js` — the donor's grammar, and the places the donor's parser could not parse it.
 *
 * ⚠️ The failure modes these cases are chosen for:
 *
 * - **Skipping what was not understood.** The donor dropped unknown tokens one at a time, so a
 *   script could run having ignored most of itself. Every unrecognised line here is exactly one
 *   diagnostic, with a position, and the lines around it still parse.
 * - **Recovery that eats a good line, or hides a bad one.** A statement that fails on the first
 *   token of the next line must not take that line with it; and resynchronising must not skip
 *   onward past further unrecognised lines without reporting each of them.
 * - **Loops and constants that could not be written.** The donor's `for` consumed token types
 *   that do not exist and its `const` matched the type name against literal token types.
 * - **The README's own example.** `entropy of vibrational into S_local` "parsed" in the donor
 *   by discarding four tokens.
 * - **The README's wrong form.** `accuracy check target 10 m` is not what the parser accepts;
 *   `accuracy check target = 10 m` is.
 *
 * Run: `node --test web/src/lib/script/cynes/parser.test.mjs`
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { MODALITIES, parse } from "./parser.js";

/** Parse, require no diagnostics, return the statements. */
function clean(source) {
  const { program, diagnostics } = parse(source);
  assert.deepEqual(diagnostics, [], source);
  return program.body;
}

const one = (source) => {
  const body = clean(source);
  assert.equal(body.length, 1, source);
  return body[0];
};

const errors = (source) => parse(source).diagnostics.filter((d) => d.severity === "error");

test("an empty script is an empty program", () => {
  const { program, diagnostics } = parse("");
  assert.deepEqual(program.body, []);
  assert.deepEqual(diagnostics, []);
});

test("the donor README example parses whole, with nothing skipped", () => {
  const body = clean(`
    satellite constellation GPS count=32 altitude=20200
    measure vibrational at here
    entropy of vibrational into S_local
    resolve position from S(0.4, 0.5, 0.6)
    triangulate with 8 satellites
    validate circular closure rmse < 0.5 m
    position show
  `);
  assert.deepEqual(
    body.map((s) => [s.type, s.subtype ?? s.action ?? s.validationType ?? null]),
    [
      ["OrbitDecl", null],
      ["MeasurementStmt", "measure"],
      ["MeasurementStmt", "entropy"],
      ["PositionStmt", "resolve"],
      ["PositionStmt", "triangulate"],
      ["ValidationStmt", "circular_closure"],
      ["PositionStmt", "show"],
    ]
  );
  assert.equal(body[2].modality, "vibrational");
  assert.equal(body[2].intoVar, "S_local");
  assert.equal(body[5].threshold, 0.5);
  assert.equal(body[5].thresholdUnit, "m");
});

test("statements carry the line and column they began on", () => {
  const body = clean("log \"a\"\n\n   position show");
  assert.deepEqual(body.map((s) => [s.line, s.column]), [[1, 1], [3, 4]]);
});

test("declare coord takes an S(…) triple of expressions", () => {
  const d = one("declare coord here_ish = S(0.1, 0.2 + 0.1, 0.5)");
  assert.equal(d.type, "CoordinateDecl");
  assert.equal(d.name, "here_ish");
  assert.equal(d.value.type, "SCoord");
  assert.equal(d.value.st.type, "BinaryOp");
});

test("const reads its type as a word — the donor matched it against literal token types", () => {
  for (const type of ["number", "string", "coord", "measurement"]) {
    const d = one(`const c: ${type} = 3`);
    assert.deepEqual([d.type, d.name, d.valueType], ["ConstDecl", "c", type]);
  }
  assert.equal(errors("const c: integer = 3").length, 1);
  // `number` and `string` stay available as names.
  clean("number = 3\nstring = 4");
});

test("a partition is named regions of three intervals", () => {
  const p = one("partition driving { steady in 0:0.3, 0:1, 0:0.2, stopstart in 0.3:1, 0:1, 0.2:1 }");
  assert.equal(p.type, "PartitionDecl");
  assert.deepEqual(
    p.regions.map((r) => [r.name, r.bounds]),
    [
      ["steady", [[0, 0.3], [0, 1], [0, 0.2]]],
      ["stopstart", [[0.3, 1], [0, 1], [0.2, 1]]],
    ]
  );
  // The comma between regions is optional, as in the donor.
  assert.equal(one("partition p { a in 0:1, 0:1, 0:1 b in 0:1, 0:1, 0:1 }").regions.length, 2);
});

test("a region whose bounds are not an interval is refused", () => {
  const found = errors("partition p { a in 0.5:0.2, 0:1, 0:1 }");
  assert.equal(found.length, 1);
  assert.match(found[0].message, /not an interval/);
});

test("satellite constellation, and satellites show", () => {
  const o = one("satellite constellation GPS count=32 altitude=20200 km");
  assert.deepEqual([o.type, o.name, o.count.value, o.altitude.value, o.altitude.unit], ["OrbitDecl", "GPS", 32, 20200, "km"]);
  assert.equal(one("satellites show").type, "SatellitesStmt");
  assert.equal(one("satellite show").type, "SatellitesStmt");
  assert.equal(errors("satellites constellation GPS count=1 altitude=1").length, 1);
});

test("an inline track is rows of time, then two coordinates", () => {
  const t = one("track yard {\n 0: 0, 0\n 10: 35, -2\n 20: 71.5, 3 }");
  assert.deepEqual([t.type, t.name, t.frame], ["TrackDecl", "yard", "metres"]);
  assert.deepEqual(t.rows.map((r) => [r.t, r.a, r.b]), [[0, 0, 0], [10, 35, -2], [20, 71.5, 3]]);
  assert.equal(one("track a degrees { 0: -17.8, 31.0  60: -17.79, 31.01 }").frame, "degrees");
  assert.equal(one("track a metres { 0: 0, 0 }").frame, "metres");
  // An empty literal parses; the interpreter is where "needs two points" is said.
  assert.deepEqual(one("track empty { }").rows, []);
});

test("track show takes an optional name, and does not swallow the next assignment", () => {
  assert.equal(one("track show").name, null);
  assert.equal(one("track show yard").name, "yard");
  const body = clean("track show\nx = 3");
  assert.deepEqual(body.map((s) => s.type), ["TrackShowStmt", "AssignmentStmt"]);
  assert.equal(body[0].name, null);
});

test("load position from ledger, and load track with an optional name and source", () => {
  assert.equal(one("load position from ledger").type, "LoadPositionStmt");
  assert.deepEqual([one("load track").name, one("load track").source], [null, null]);
  const l = one('load track haul from "tracks page"');
  assert.deepEqual([l.type, l.name, l.source], ["LoadTrackStmt", "haul", "tracks page"]);
  assert.equal(errors("load weather").length, 1);
  assert.equal(errors("load position").length, 1);
});

test("measure and atmosphere: modality, location, argument, store and into", () => {
  for (const m of MODALITIES) assert.equal(one(`measure ${m}`).modality, m);
  const a = one("atmosphere rotational at here (5) store wx into copy");
  assert.deepEqual(
    [a.subtype, a.modality, a.location, a.param, a.storeAs, a.intoVar],
    ["atmosphere", "rotational", "here", 5, "wx", "copy"]
  );
  // ⚠️ The donor *required* the argument; here it is optional.
  assert.equal(one("atmosphere at here").param, null);
  assert.equal(one("measure at S(0, 0, 0)").location.type, "SCoord");
  assert.equal(one("measure at depot").location, "depot");
});

test("entropy accepts every form the donor wrote and the two this adds", () => {
  const shape = (src) => {
    const e = one(src);
    return [e.modality, e.features, e.trackName, e.intoVar];
  };
  assert.deepEqual(shape("entropy"), [null, false, null, null]);
  assert.deepEqual(shape("entropy vibrational"), ["vibrational", false, null, null]);
  assert.deepEqual(shape("entropy of vibrational into F"), ["vibrational", false, null, "F"]);
  assert.deepEqual(shape("entropy of yard into F"), [null, false, "yard", "F"]);
  assert.deepEqual(shape("entropy features of yard"), [null, true, "yard", null]);
  assert.deepEqual(shape("entropy rotational of yard into F"), ["rotational", false, "yard", "F"]);
  assert.deepEqual(shape("entropy into F"), [null, false, null, "F"]);
});

test("entropy does not mistake a following assignment to `features` for its own word", () => {
  const body = clean("entropy\nfeatures = 3");
  assert.deepEqual(body.map((s) => s.type), ["MeasurementStmt", "AssignmentStmt"]);
  assert.equal(body[0].features, false);
});

test("resolve position from takes a literal or a name", () => {
  assert.equal(one("resolve position from S(0.4, 0.5, 0.6)").from.type, "SCoord");
  const r = one("resolve position from state");
  assert.deepEqual([r.from.type, r.from.name], ["VariableRef", "state"]);
});

test("triangulate takes an expression and either spelling of satellites", () => {
  assert.equal(one("triangulate with 8 satellites").satelliteCount.value, 8);
  assert.equal(one("triangulate with n + 1 satellite").satelliteCount.type, "BinaryOp");
  assert.equal(errors("triangulate with 8").length, 1);
});

test("accuracy check requires the equals sign, as the donor parser does", () => {
  const a = one("accuracy check target = 10 m");
  assert.deepEqual([a.action, a.targetAccuracy, a.unit], ["accuracy_check", 10, "m"]);
  assert.equal(one("accuracy check target = 2.5").unit, null);
  // ⚠️ The form the donor README prints. It was never accepted.
  const found = errors("accuracy check target 10 m");
  assert.equal(found.length, 1);
  assert.match(found[0].message, /accuracy check target = 10 m/);
});

test("both validations", () => {
  const v = one("validate circular closure rmse < 0.5 m");
  assert.deepEqual([v.validationType, v.threshold, v.thresholdUnit], ["circular_closure", 0.5, "m"]);
  assert.equal(one("validate position against known").validationType, "position_against_known");
  assert.equal(errors("validate everything").length, 1);
});

test("emit a name, log a string, output an expression", () => {
  assert.deepEqual([one("emit F").emitType, one("emit F").identifier], ["emit", "F"]);
  assert.deepEqual([one('log "hi"').emitType, one('log "hi"').message], ["log", "hi"]);
  assert.equal(one("output 1 + 2").value.type, "BinaryOp");
  assert.equal(errors("log 3").length, 1);
});

test("if / else / end nests, and closes where it says", () => {
  const body = clean(`
    if a > 1 do
      log "then"
      if b do
        log "inner"
      end
    else
      log "else"
    end
    log "after"
  `);
  assert.deepEqual(body.map((s) => s.type), ["IfStmt", "EmitStmt"]);
  assert.deepEqual(body[0].thenBranch.map((s) => s.type), ["EmitStmt", "IfStmt"]);
  assert.deepEqual(body[0].elseBranch.map((s) => s.message), ["else"]);
  assert.equal(one("if a do end").elseBranch, null);
});

test("for … to … step … do … end — which the donor could not parse at all", () => {
  const f = one("for i = 0 to n - 1 step 2 do\n output i\nend");
  assert.deepEqual([f.type, f.variable, f.start.value, f.end.type, f.step.value], ["ForLoopStmt", "i", 0, "BinaryOp", 2]);
  assert.equal(f.body.length, 1);
  assert.equal(one("for i = 3 to 1 do end").step, null);
});

test("a block left open is closed at the end of the script, with a warning", () => {
  const { program, diagnostics } = parse('if a do\n  log "x"');
  assert.equal(program.body[0].thenBranch.length, 1);
  assert.deepEqual(diagnostics.map((d) => [d.severity, d.line]), [["warning", 1]]);
});

test("an end or else with no block open is an error, not ignored", () => {
  assert.equal(errors("end").length, 1);
  assert.equal(errors('log "a"\nelse\nlog "b"').length, 1);
  assert.deepEqual(parse('log "a"\nend\nlog "b"').program.body.map((s) => s.message), ["a", "b"]);
});

test("the precedence chain: or, and, equality, comparison, sum, product, unary", () => {
  const shape = (n) =>
    n.type === "BinaryOp"
      ? `(${shape(n.left)} ${n.operator} ${shape(n.right)})`
      : n.type === "UnaryOp"
        ? `(${n.operator}${shape(n.operand)})`
        : n.type === "NumberLiteral"
          ? String(n.value)
          : n.name;
  const expr = (src) => shape(one(`output ${src}`).value);
  assert.equal(expr("1 + 2 * 3"), "(1 + (2 * 3))");
  assert.equal(expr("(1 + 2) * 3"), "((1 + 2) * 3)");
  assert.equal(expr("1 - 2 - 3"), "((1 - 2) - 3)");
  assert.equal(expr("a < b && c == d || e"), "(((a < b) && (c == d)) || e)");
  assert.equal(expr("-a * b"), "((-a) * b)");
  assert.equal(expr("!a || b"), "((!a) || b)");
  assert.equal(expr("8 / 4 % 3"), "((8 / 4) % 3)");
});

test("primaries: units, strings, calls and member access", () => {
  assert.deepEqual([one("output 10 km").value.value, one("output 10 km").value.unit], [10, "km"]);
  assert.equal(one('output "s"').value.type, "StringLiteral");
  const call = one("output max(a, 2, b + 1)").value;
  assert.deepEqual([call.type, call.function, call.arguments.length], ["CallExpr", "max", 3]);
  assert.equal(one("output f()").value.arguments.length, 0);
  const m = one("output position.sigma").value;
  assert.deepEqual([m.type, m.object, m.field], ["MemberRef", "position", "sigma"]);
  // ⚠️ `count` is a reserved word, and must still be readable as a field.
  assert.deepEqual([one("output track.count").value.object, one("output track.count").value.field], ["track", "count"]);
  assert.deepEqual([one("output wx.wind_ms").value.object, one("output wx.wind_ms").value.field], ["wx", "wind_ms"]);
});

test("position and track are not values on their own", () => {
  assert.equal(errors("output position").length, 1);
  assert.equal(errors("output track + 1").length, 1);
});

test("an unrecognised line is one diagnostic, and the lines around it still parse", () => {
  const { program, diagnostics } = parse('log "before"\nshow all points with coordinates\nlog "after"');
  assert.equal(diagnostics.length, 1);
  assert.deepEqual([diagnostics[0].line, diagnostics[0].column, diagnostics[0].severity], [2, 1, "error"]);
  assert.match(diagnostics[0].message, /"show" does not begin a statement/);
  assert.deepEqual(program.body.map((s) => s.message), ["before", "after"]);
});

test("a donor tutorial in its own dialect is refused line by line, not half-run", () => {
  const { diagnostics } = parse(
    'load geojson from "user_trajectory.geojson"\nshow all points\ncount positions\nshow metadata'
  );
  assert.deepEqual(diagnostics.map((d) => d.line), [1, 2, 3, 4]);
  for (const d of diagnostics) assert.equal(d.severity, "error");
});

test("a statement that fails on the next line's first word does not swallow that line", () => {
  const { program, diagnostics } = parse('emit\nlog "kept"\nposition show');
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].line, 2);
  assert.deepEqual(program.body.map((s) => s.type), ["EmitStmt", "PositionStmt"]);
});

test("an error inside a block leaves the block's structure intact", () => {
  const { program, diagnostics } = parse('if a do\n  show nonsense\n  log "ok"\nend\nlog "after"');
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].line, 2);
  assert.deepEqual(program.body.map((s) => s.type), ["IfStmt", "EmitStmt"]);
  assert.deepEqual(program.body[0].thenBranch.map((s) => s.message), ["ok"]);
});

test("a broken row inside a literal is one diagnostic, and parsing resumes after the brace", () => {
  const { program, diagnostics } = parse(
    'track yard {\n 0: 0, 0\n 10 35, 2\n 20: 71, 3\n 30: 90, 4\n}\nlog "after"\npartition p { a in 0:1, 0:1 }\nlog "end"'
  );
  // ⚠️ Not one per remaining row: the rows of a broken track are not statements.
  assert.deepEqual(diagnostics.map((d) => d.line), [3, 8]);
  assert.deepEqual(program.body.map((s) => s.message), ["after", "end"]);
});

test("lexer and parser diagnostics come back together, in source order", () => {
  const { diagnostics } = parse('show x\nlog "a" @\nemit');
  assert.deepEqual(diagnostics.map((d) => d.line), [1, 2, 3]);
});

test("parsing never throws, whatever it is given", () => {
  for (const src of ["{", "}", "((((", "S(", "for", "if do", "track {", "partition p {", "const", "= = =", "\"", null, undefined]) {
    const { program, diagnostics } = parse(src);
    assert.equal(program.type, "Program");
    assert.ok(Array.isArray(diagnostics));
  }
});
