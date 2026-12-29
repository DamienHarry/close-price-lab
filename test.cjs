"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { priceSeries, analyze, quantile } = require("./src/history.js");

const data = (prices) => prices.map((price, i) => ({ date: "day " + i, price }));
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-10);
test("calendar validation, adjusted close preference and chronological order", () => {
  const rows = priceSeries('\uFEFFDate,Close,"Adj Close"\r\n2024-03-01,45,94\r\n2024-02-29,50,100');
  assert.deepEqual(
    Array.from(rows, (r) => r.price),
    [100, 94],
  );
  for (const bad of [
    "Date,Date,Close\n2025-01-01,2025-01-01,9",
    "Date,Close\n2023-02-29,4",
    "Date,Close\n2025-01-01,0xff",
    "Date,Close\n2025-01-01,2\n2025-01-01,3",
    "Date,Adjusted Close,Adj_Close\n2025-01-01,13,20",
  ])
    assert.throws(() => priceSeries(bad));
});
test("the documented example recovers at the last observation", () => {
  const r = analyze(data([100, 80, 120]), 1);
  near(r.totalReturn, 0.2);
  near(r.maxDrawdown, -0.2);
  near(r.median, 0.15);
  assert.deepEqual(
    { ...r.episode },
    {
      peak: "day 0",
      trough: "day 1",
      declineSessions: 1,
      recovered: "day 2",
      recoverySessions: 1,
      observedSessionsSincePeak: 2,
    },
  );
});
test("new equal peak, first tied trough and sample ends early", () => {
  const r = analyze(data([10, 10, 5, 5, 6]), 1);
  assert.equal(r.episode.peak, "day 1");
  assert.equal(r.episode.trough, "day 2");
  assert.equal(r.episode.recovered, null);
  assert.equal(r.episode.recoverySessions, null);
  assert.equal(analyze(data([1, 1, 2, 3]), 2).episode, null);
  assert.throws(() => analyze(data([1, 2]), 2));
  assert.throws(() => analyze(data([1e-299, 1e299]), 1));
});
test("moving average starts with 20 closes", () => {
  const r = analyze(data(Array.from({ length: 21 }, (_, i) => i + 1)), 5);
  assert.equal(r.averages[18], null);
  near(r.averages[19], 10.5);
  near(r.averages[20], 11.5);
});
test("all-pairs drawdowns agree on 500 generated price paths", () => {
  let seed = 405;
  for (let t = 0; t < 500; t++) {
    const p = Array.from({ length: 35 }, () => 1 + ((seed = Math.imul(seed, 48271) >>> 0) % 20));
    let worst = 0,
      high,
      low;
    for (let j = 1; j < p.length; j++)
      for (let i = j - 1; i >= 0; i--) {
        if (p[j] / p[i] - 1 < worst) {
          worst = p[j] / p[i] - 1;
          high = i;
          low = j;
        }
      }
    const r = analyze(data(p), 2);
    near(r.maxDrawdown, worst);
    if (worst === 0) {
      assert.equal(r.episode, null);
      continue;
    }
    assert.equal(r.episode.peak, "day " + high);
    assert.equal(r.episode.trough, "day " + low);
    const next = p.findIndex((v, i) => i > low && v >= p[high]);
    assert.equal(r.episode.recovered, next < 0 ? null : "day " + next);
  }
});
