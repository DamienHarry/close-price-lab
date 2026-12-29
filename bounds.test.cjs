"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const B = require("./src/bounds.js");
const read = (name) =>
  fs.readFileSync(path.join(__dirname, "examples", name), "utf8").replaceAll("\r\n", "\n");
const example = () => B.prepare(read("missing-early-close.csv"), read("plan.json"));
function inputs(prices, window = 2) {
  const dates = prices.map((p, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10));
  const csv = ["date,close", ...prices.flatMap((p, i) => (p === null ? [] : [dates[i] + "," + p]))];
  return [csv.join("\n"), ["date", ...dates].join("\n"), window];
}
const prepare = (...args) => B.prepare(...inputs(...args));
const reason = (code) => (e) => e.code === code;
const loss = (x) => B.fraction(x.maximum.loss);

test("the two closes around a missing early close constrain the gap", () => {
  const a = example(),
    m = B.scenario(a, 3600),
    proof = B.proof(a, m);
  assert.equal(m.status, "possible");
  assert.equal(loss(m), "443/1768");
  assert.deepEqual(proof, JSON.parse(read("proof.json")));
  assert.deepEqual(proof.summary, JSON.parse(read("counts.json")));
  assert.deepEqual(proof.rows[3], {
    date: "2026-12-24",
    observed: null,
    low: "1325/17",
    high: "3536/25",
    minimumPath: "104/1",
    maximumPath: "1325/17",
  });
  assert.deepEqual(a.folds, {
    planned: 5,
    window: 2,
    eligible: 2,
    targetOnly: 1,
    historyOnly: 2,
    both: 0,
  });
  assert.equal(B.fraction(a.observed.loss), "0/1");
});
test("one basis point changes a decision hidden by two-decimal rounding", () => {
  const input = example();
  assert.deepEqual(B.cutoffs(input), { fits: 200, allows: 3590 });
  for (const [cap, status, label] of [
    [3589, "ruled-out", "24.9959%"],
    [3590, "possible", "25.0014%"],
  ]) {
    const s = B.scenario(input, cap);
    assert.equal(s.status, status);
    assert.equal(B.formatted(s.maximum.loss, 2, true), "25.00%");
    assert.equal(B.pct(s.maximum.loss, 2500), label);
  }
  assert.equal(B.scenario(input, 199).status, "inconsistent");
  assert.equal(B.scenario(input, 200).status, "ruled-out");
});
test("restoring 78 closes the gap, changes the cap floor and leaves the endpoints intact", () => {
  const p = B.prepare(read("complete.csv"), read("dates.csv"));
  const s = B.scenario(p, 3600);
  assert.equal(s.status, "observed");
  assert.equal(loss(s), "1/4");
  assert.equal(p.folds.eligible, 5);
  assert.deepEqual(B.cutoffs(p), { fits: 3590, allows: 3590 });
  assert.equal(B.scenario(p, null, 2501).status, "ruled-out");
  assert.deepEqual(B.cutoffs(p, 2501), { fits: 3590, allows: null });
});
test("adjacent gaps cannot independently take their endpoint extremes", () => {
  const p = B.prepare(read("two-missing.csv"), read("four-dates.csv"));
  const s = B.scenario(p, 2000),
    proof = B.proof(p, s);
  assert.equal(proof.rows[1].high, "120/1");
  assert.equal(proof.rows[2].low, "250/3");
  assert.deepEqual(B.holdingRange(p, s, 1, 2), { minimumRatio: "4/5", maximumRatio: "6/5" });
  assert.equal(loss(s), "1/5");
  for (const pair of [
    [2, 2],
    [-1, 1],
    [0, 4],
    [0, 1.5],
  ])
    assert.throws(() => B.holdingRange(p, s, ...pair));
  assert.throws(() => B.holdingRange(p, B.scenario(p), 1, 2), reason("unavailable"));
});
test("separate gaps can jointly determine the worst drop, including endpoints", () => {
  const a = prepare([null, 100, 100, null, 100]);
  const s = B.scenario(a, 1000);
  assert.equal(loss(s), "2/11");
  assert.deepEqual([s.maximum.peak, s.maximum.trough], [0, 3]);
  assert.deepEqual(B.cutoffs(a, 1000), { fits: 0, allows: 527 });
  const w = B.scenario(prepare([null, 100, null]), 1000);
  assert.equal(loss(w), "19/100");
  const fixed = B.scenario(a, 0);
  assert.equal(loss(fixed), "0/1");
  assert.equal(fixed.maximum.peak, null);
});
test("an open end gives a strict positive-price bound and never a 100% loss", () => {
  for (const values of [
    [null, 100],
    [100, null],
    [100, null, 100],
  ]) {
    const a = prepare(values);
    assert.equal(B.scenario(a, null, 9999).status, "possible");
    const r = B.scenario(a, null, 10000);
    assert.equal(r.status, "ruled-out");
    const c = B.counts(a, r);
    assert.equal(c.unattainedSupremum, "1/1");
    assert.equal(c.maximumLoss, null);
    assert.equal(c.firstTargetBps, null);
    assert.equal(c.minimumLoss, "0/1");
  }
  const a = prepare([120, null, 90]);
  assert.equal(B.scenario(a).status, "observed");
});
test("observations that contradict the cap have no scenario or verdict about loss", () => {
  for (const [vals, direction] of [
    [[100, 10], "down"],
    [[100, 201], "up"],
    [[100, null, 400], "up"],
  ]) {
    const a = prepare(vals);
    const s = B.scenario(a, 1000);
    assert.deepEqual(s.issue, { a: 0, b: vals.length - 1, direction });
    assert.equal(s.status, "inconsistent");
    assert.equal(s.minimum, null);
    assert.equal(s.maximum, null);
    assert.equal(s.paths, null);
  }
  assert.deepEqual(B.cutoffs(prepare([100, 201])), { fits: null, allows: null });
});
test("JSON plans are distinct, ordered, date-only and must match every in-range CSV day", () => {
  const csv = read("missing-early-close.csv"),
    raw = read("plan.json"),
    plan = JSON.parse(raw);
  assert.throws(() => B.prepare(read("complete.csv"), raw), reason("stale"));
  assert.throws(() => B.prepare(csv, raw, 3), reason("window"));
  for (const bad of [
    { schema: "other" },
    { expected: ["2025-02-29"] },
    { observed: ["2026-12-31"] },
    { window: 1 },
    { expected: [...plan.expected].reverse() },
    { observed: [...plan.observed, ...plan.observed] },
    { start: "0000-12-12" },
    { end: "2020-01-01" },
    { notes: "unexpected" },
    { window: false },
  ])
    assert.throws(() => B.prepare(csv, JSON.stringify({ ...plan, ...bad })), reason("plan"));
  for (const key of ["window", String.raw`w\u0069ndow`])
    assert.throws(() => B.prepare(csv, raw.replace("{", '{"' + key + '":2,')), reason("plan"));
  for (const dates of [
    "date",
    "date,close\n2026-12-24,88",
    "date\n2026-12-23\n2026-12-23",
    "date\n2026-12-22\n2026-12-21",
    "date\n2026-02-30\n2026-12-21",
  ])
    assert.throws(() => B.prepare(csv, dates), reason("dates"));
  assert.throws(() => B.prepare(csv, read("dates.csv"), 1), reason("window"));
});
test("holidays, outside quotes and adjacent missing windows have distinct counts", () => {
  const csv = read("missing-early-close.csv") + "2026-12-25,2\n2026-12-31,3\n";
  const plan = JSON.parse(read("plan.json"));
  plan.observed.splice(3, 0, "2026-12-25");
  const p = B.prepare(csv, JSON.stringify(plan));
  assert.equal(p.unexpected, 1);
  assert.equal(p.skipOutside, 1);
  assert.equal(loss(B.scenario(p, 3600)), "443/1768");
  assert.deepEqual(prepare([100, 100, null, null, 100, 100, 100]).folds, {
    window: 2,
    planned: 5,
    eligible: 1,
    targetOnly: 1,
    both: 1,
    historyOnly: 2,
  });
  assert.equal(prepare([100, 100], 1000000).folds.planned, 0);
});
test("decimal inputs are exact through twelve places and adjusted closes have priority", () => {
  const a = B.prepare(
    "Date,Close,Adj_Close\n2025-01-02,3,+1.1000000000000e-11\n2025-01-01,1,1e-11",
    inputs([1, 2])[1],
  );
  assert.equal(B.scenario(a, 999).status, "inconsistent");
  assert.equal(B.scenario(a, 1000).status, "ruled-out");
  assert.equal(B.fraction(B.scaleDown(a.rows[0].close)), "1/100000000000");
  for (const v of [
    "1e-13",
    "1000000000000.000000000001",
    "0.9999999999999",
    "0x11",
    "-2",
    "0",
    "1e300",
    "NaN",
  ])
    assert.throws(() => prepare([v, 1]));
  for (const v of ["0.000000000001", "1000000000000", "1.e+12"])
    assert.equal(loss(B.scenario(prepare([v, v]), 0)), "0/1");
});
test("the 96-session guard allows exact long ratios and rejects a longer run", () => {
  const a = prepare([100, ...Array(96).fill(null)]);
  const s = B.scenario(a, 9900);
  assert.equal(B.pct(s.maximum.loss, 9999), ">99.99999999%");
  assert.equal(s.status, "possible");
  assert.equal(B.scenario(a, 9900, 10000).status, "ruled-out");
  assert.equal(B.fraction(B.scaleDown(s.bands.low.at(-1))), "1/" + 10n ** 190n);
  assert.throws(() => prepare([100, ...Array(97).fill(null)]), reason("gap"));
  assert.throws(() => prepare([null, null]), reason("empty"));
  assert.throws(() => B.prepare("x".repeat(B.MAX_BYTES + 1), ""), reason("size"));
});
test("caps, loss thresholds and display precision use different limits", () => {
  assert.equal(B.bps("01.90"), 190);
  assert.equal(B.bps("99", true), 9900);
  assert.equal(B.bps("100"), 10000);
  for (const v of ["-.01", "100.01", "1.200", "1e2", "NaN", "", "1,5", "0"])
    assert.throws(() => B.bps(v));
  assert.throws(() => B.bps("99.01", true));
  assert.throws(() => B.scenario(example(), 1.5));
  assert.throws(() => B.cutoffs(example(), 0));
  assert.equal(B.pct({ n: 1n, d: 10n ** 18n }, 5), "<0.00000001%");
  assert.equal(B.pct({ n: 10n ** 14n - 1n, d: 4n * 10n ** 14n }, 2500), "<25.00%");
});

// Slow reference. Enumerate every ordered pair and combine exact endpoint
// prices and the full step product. This does not use the fast scan.
test("a quadratic search checks every ordered pair on 240 seeded histories", () => {
  let seed = 1604;
  const rand = (n) => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) % n;
  for (let trial = 0; trial < 240; trial++) {
    const cap = [1000, 1500, 2400, 3750, 4701, 6600, 8200, 9900][rand(8)];
    const values = Array.from({ length: 3 + rand(16) }, () => (rand(3) ? null : 96 + rand(9)));
    values[rand(values.length)] = 100;
    const a = prepare(values),
      s = B.scenario(a, cap);
    const { low, high } = s.bands;
    let bestN = 1n,
      bestD = 1n;
    for (let i = 0; i < values.length; i++)
      for (let j = i + 1; j < values.length; j++) {
        const length = BigInt(j - i);
        const dn = BigInt(10000 - cap) ** length,
          dd = 10000n ** length;
        let n = low[j].n * high[i].d,
          d = low[j].d * high[i].n;
        if (n * dd < dn * d) {
          n = dn;
          d = dd;
        }
        if (n * bestD < bestN * d) {
          bestN = n;
          bestD = d;
        }
      }
    const q = s.maximum.loss;
    assert.equal(q.n * bestD, (bestD - bestN) * q.d);
    for (const [key, wanted] of [
      ["calm", s.minimum.loss],
      ["adverse", s.maximum.loss],
    ]) {
      const path = s.paths[key];
      for (const i of a.known) assert.equal(path[i].n, a.rows[i].close.n * path[i].d);
      const observed = B.episode(path).loss;
      assert.equal(B.fraction(observed), B.fraction(wanted));
    }
  }
});
const cli = (...args) =>
  spawnSync(process.execPath, ["bounds.cjs", ...args], { cwd: __dirname, encoding: "utf8" });
const base = ["examples/missing-early-close.csv", "--plan", "examples/plan.json"];
test("CLI checks use three distinct exits and JSON never mixes with diagnostic output", () => {
  for (const [flag, code, status] of [
    [["--cap", "35.89"], 0, "ruled-out"],
    [["--cap", "35.90"], 1, "possible"],
    [["--cap", "1"], 1, "inconsistent"],
    [[], 1, "possible"],
  ]) {
    const out = cli(...base, ...flag, "--counts", "--check");
    assert.equal(out.status, code);
    assert.equal(JSON.parse(out.stdout).status, status);
    assert.doesNotMatch(out.stdout, /2026-12|2026-01|minimumPath|maximumPath/);
  }
  const bad = cli("DO-NOT-ECHO-private", ...base.slice(1));
  assert.equal(bad.status, 2);
  assert.doesNotMatch(bad.stderr, /DO-NOT-ECHO/);
  const cn = cli(base[0], "--dates", "examples/dates.csv", "--window", "2", "--cap", "35.9", "--zh");
  assert.equal(cn.status, 0);
  assert.match(cn.stdout, /25\.0014%/);
  assert.match(cn.stdout, /回撤/);
});
test("a private proof requires a compatible cap and a fresh JSON path", (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "close-lab-test-"));
  const file = path.join(folder, "proof.json");
  t.after(() => fs.rmSync(folder, { force: true, recursive: true }));
  const out = cli(...base, "--cap", "36", "--counts", "--proof", file);
  assert.equal(out.status, 0);
  assert.deepEqual(JSON.parse(out.stdout), JSON.parse(read("counts.json")));
  const actual = fs.readFileSync(file, "utf8");
  assert.deepEqual(JSON.parse(actual), JSON.parse(read("proof.json")));
  assert.equal(cli(...base, "--cap", "23", "--proof", file).status, 2);
  assert.equal(fs.readFileSync(file, "utf8"), actual);
  for (const [opts, code] of [
    [[], 2],
    [["--cap", "0"], 1],
  ]) {
    const fresh = path.join(folder, "missing.json");
    assert.equal(cli(...base, ...opts, "--proof", fresh).status, code);
    assert.ok(!fs.existsSync(fresh));
  }
});
test("conflicting CLI options, duplicate flags and malformed values are rejected", () => {
  const { parse } = require("./bounds.cjs");
  for (const tail of [
    ["--plan", "bad"],
    ["--window", "4"],
    ["--dates", "dates.csv"],
    ["--target", "1e3"],
    ["--check", "--check"],
    ["--cap", "1.234"],
    ["--foo"],
    ["other"],
    ["--cap", "2", "--proof", "notes.csv"],
  ]) {
    assert.throws(() => parse([...base, ...tail]));
  }
  assert.equal(parse(["--dates", "dates.csv", "--", "-prices.csv"]).input, "-prices.csv");
});
test("the HTML is rebuilt byte-for-byte and both inline assets match their CSP pins", () => {
  const html = require("./build.cjs")();
  assert.equal(
    fs.readFileSync(path.join(__dirname, "index.html"), "utf8").replaceAll("\r\n", "\n"),
    html,
  );
  for (const tag of ["script", "style"]) {
    const text = html.split("<" + tag + ">")[1].split("</" + tag + ">")[0];
    const hash = require("node:crypto").createHash("sha256").update(text).digest("base64");
    assert.ok(html.includes(tag + "-src 'sha256-" + hash + "'"));
  }
  assert.ok(html.includes("connect-src 'none'"));
});

test("a recovered close could reveal the hidden drop on either side of the same date", () => {
  const input = example(),
    s = B.scenario(input, 3600);
  const inspection = B.inspect(input, s, 3);
  assert.deepEqual(B.inspectionReport(input, s, inspection), JSON.parse(read("inspection.json")));
  for (const [q, state] of [
    ["77.9", "inconsistent"],
    ["78", "observed"],
    ["78.01", "ruled-out"],
    ["104", "ruled-out"],
    ["141.333333333333", "ruled-out"],
    ["141.333333333334", "observed"],
    ["141.44", "observed"],
    ["141.45", "inconsistent"],
  ]) {
    assert.equal(B.probe(inspection, q), state);
  }
  assert.equal(input.rows[3].close, null);
  assert.equal(s.status, "possible");
  assert.throws(() => B.probe(inspection, "1/0"), reason("precision"));
  assert.throws(() => B.inspect(input, s, 1), reason("inspect"));
  assert.throws(() => B.inspect(input, B.scenario(input), 3), reason("unavailable"));
});
test("a single newly recovered price can give five alternating decision bands", () => {
  const a = B.prepare(read("three-missing.csv"), read("five-dates.csv"));
  const s = B.scenario(a, 500, 600);
  const view = B.inspect(a, s, 2);
  assert.deepEqual(B.inspectionReport(a, s, view), JSON.parse(read("five-bands.json")));
  const statuses = [94, 95, 100, 105, 107].map((p) => B.probe(view, p));
  assert.deepEqual(statuses, ["observed", "ruled-out", "possible", "ruled-out", "observed"]);
  assert.equal(loss(s), "41/441");
});
test("re-running the entire model after pinning a price agrees with the range partition", () => {
  let state = 73511;
  const rand = (n) => (state = Math.imul(state, 48271) >>> 0) % n;
  for (let i = 0; i < 80; i++) {
    const cap = 1000 + rand(6000),
      target = 1 + rand(9500);
    const vals = Array.from({ length: 3 + rand(8) }, () => (rand(3) === 1 ? 96 + rand(9) : null));
    const k = rand(vals.length);
    vals[k] = null;
    vals[(k + 1) % vals.length] = 100;
    const a = prepare(vals);
    const s = B.scenario(a, cap, target);
    const parts = B.inspect(a, s, k);
    for (const price of [37, 50, 71, 79, 85, 93, 96, 99, 100, 104, 111, 127, 155, 220]) {
      const pinned = vals.slice();
      pinned[k] = price;
      assert.equal(B.probe(parts, price), B.scenario(prepare(pinned), cap, target).status);
    }
  }
});
test("the range command is explicit about exposing the missing date and price boundaries", () => {
  const args = [...base, "--cap", "36", "--inspect", "2026-12-24"];
  const ok = cli(...args);
  assert.equal(ok.status, 0);
  assert.deepEqual(JSON.parse(ok.stdout), JSON.parse(read("inspection.json")));
  const parse = require("./bounds.cjs").parse;
  for (const flag of ["--counts", "--check", "--proof"])
    assert.throws(() => parse([...args, flag, ...(flag === "--proof" ? ["x.json"] : [])]));
  assert.throws(() => parse([...base, "--inspect", "2026-12-24"]));
  assert.equal(cli(...base, "--cap", "36", "--inspect", "2026-12-23").status, 2);
});
