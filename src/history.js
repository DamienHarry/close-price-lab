"use strict";

// CSV reader and historic metrics shared by the two views.
function readTable(source, delimiter = ",", maxRows = 250001) {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!text.trim()) throw Error("Enter a table with a header row.");
  const rows = [];
  let row = [],
    cell = "",
    quoted = false,
    closed = false;
  let fields = 0;
  function finishCell() {
    if (rows.length >= maxRows || ++fields > 1200000) throw Error("Table is too large.");
    row.push(cell);
    cell = "";
    closed = false;
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
        closed = true;
      } else cell += ch;
    } else if (ch === delimiter) finishCell();
    else if (ch === "\n") {
      finishCell();
      rows.push(row);
      row = [];
    } else if (ch === '"' && cell === "" && !closed) quoted = true;
    else if (closed || ch === '"')
      throw Error("Unexpected character around row " + (rows.length + 1) + ".");
    else cell += ch;
  }
  if (quoted) throw Error("A quoted field is missing its closing quote.");
  if (cell || row.length || closed || !text.endsWith("\n")) {
    finishCell();
    rows.push(row);
  }
  if (rows.some((r) => r.length !== rows[0].length))
    throw Error("Rows have different column counts.");
  return rows;
}
function priceFields(source, maxRows = 250000) {
  if (source.length > 5000000) throw Error("Use at most 5 million CSV characters.");
  const [head, ...data] = readTable(source.trim(), ",", maxRows + 1);
  const names = head.map((x) => x.trim().toLowerCase().replace(/[\s_]/g, ""));
  const relevant = names
    .filter((x) => ["adjclose", "adjustedclose", "date", "close"].includes(x))
    .map((x) => (x === "adjustedclose" ? "adjclose" : x));
  if (new Set(relevant).size !== relevant.length) throw Error("Ambiguous date or close columns.");
  const di = names.indexOf("date");
  const pi = names.includes("adjclose")
    ? names.indexOf("adjclose")
    : names.includes("adjustedclose")
      ? names.indexOf("adjustedclose")
      : names.indexOf("close");
  if (di < 0 || pi < 0) throw Error("Expected Date and Close or Adj Close columns.");
  const rows = data
    .map((r, i) => {
      const date = r[di].trim(),
        d = new Date(date + "T12:00:00Z"),
        price = Number(r[pi]);
      if (
        !/^\d{4}-\d\d-\d\d$/.test(date) ||
        !Number.isFinite(+d) ||
        d.toISOString().slice(0, 10) !== date ||
        !/^[+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(r[pi].trim()) ||
        !Number.isFinite(price) ||
        price <= 0
      )
        throw Error("Invalid date or price at row " + (i + 2) + ".");
      return { date, price, raw: r[pi].trim() };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  if (rows.some((r, i) => i > 0 && rows[i - 1].date === r.date))
    throw Error("Duplicate dates found.");
  return rows;
}
function quantile(sorted, p) {
  const pos = (sorted.length - 1) * p,
    low = Math.floor(pos);
  return sorted[low] + (sorted[Math.ceil(pos)] - sorted[low]) * (pos - low);
}
function analyze(rows, h) {
  if (!Number.isInteger(h) || h < 1 || h > 252 || rows.length <= h)
    throw Error("Use a horizon of 1–252 with more rows than the horizon.");
  let peak = 0,
    worst = 0,
    high = 0,
    low = 0;
  function change(end, start) {
    const value = end / start - 1;
    if (!Number.isFinite(value * 100))
      throw Error("Price range is too wide for reliable percentages.");
    return value;
  }
  const returns = [],
    averages = [];
  for (let i = 0; i < rows.length; i++) {
    const p = rows[i].price;
    if (p >= rows[peak].price) peak = i;
    const drawdown = change(p, rows[peak].price);
    if (drawdown < worst) {
      worst = drawdown;
      high = peak;
      low = i;
    }
    if (i >= h) returns.push(change(p, rows[i - h].price));
    averages.push(
      i < 19 ? null : rows.slice(i - 19, i + 1).reduce((s, r, n) => s + (r.price - s) / (n + 1), 0),
    );
  }
  returns.sort((a, b) => a - b);
  const recovery =
    worst === 0 ? -1 : rows.findIndex((r, i) => i > low && r.price >= rows[high].price);
  const episode =
    worst === 0
      ? null
      : {
          peak: rows[high].date,
          trough: rows[low].date,
          declineSessions: low - high,
          recovered: recovery < 0 ? null : rows[recovery].date,
          recoverySessions: recovery < 0 ? null : recovery - low,
          observedSessionsSincePeak: (recovery < 0 ? rows.length - 1 : recovery) - high,
        };
  return {
    first: rows[0].date,
    last: rows.at(-1).date,
    rows: rows.length,
    horizon: h,
    windows: returns.length,
    episode,
    totalReturn: change(rows.at(-1).price, rows[0].price),
    maxDrawdown: worst,
    p10: quantile(returns, 0.1),
    median: quantile(returns, 0.5),
    p90: quantile(returns, 0.9),
    positiveShare: returns.filter((x) => x > 0).length / returns.length,
    averages,
  };
}

function priceSeries(source) {
  return priceFields(source).map(({ date, price }) => ({ date, price }));
}
if (typeof module === "object" && module.exports)
  module.exports = { readTable, priceFields, priceSeries, quantile, analyze };
