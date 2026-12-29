#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const B = require("./src/bounds.js");

const usage = [
  "Usage",
  "  node bounds.cjs prices.csv --plan sessions.json [options]",
  "  node bounds.cjs prices.csv --dates dates.csv [--window N] [options]",
  "",
  "Give a Session Lens v1 plan or one ascending date column of expected sessions.",
  "  --cap P        Optional symmetric one-session move limit in percent (0–99).",
  "  --target P     Loss to test, from 0.01 through 100 percent (default 25).",
  "  --counts       JSON with counts, ratios and thresholds. No dates or prices.",
  "  --proof FILE   New private .json file with exact paths. Needs a feasible cap.",
  "  --inspect DAY  JSON price ranges if one missing YYYY-MM-DD close is found.",
  "                 Requires a compatible cap. Output includes the date and prices.",
  "  --check        Exit 1 unless the target is ruled out under these assumptions.",
  "  --zh           Chinese short report and diagnostics.",
  "",
  "A cap is a hypothetical assumption. Neither synthetic path is market data.",
  "Exit 0 on success, 1 on failed check or blocked proof, 2 on input or file errors.",
].join("\n");
function fail(code) {
  const table = {
    usage: ["Check options with --help.", "请用 --help 查看参数。"],
    output: [
      "Choose a writable location and an unused .json name.",
      "请选择可写位置和未使用的 .json 文件名。",
    ],
    input: ["Choose a regular UTF-8 file up to 5 MB.", "请选择不超过 5 MB 的 UTF-8 普通文件。"],
  };
  const [en, zh] = table[code];
  throw Object.assign(Error(en), { code, zh });
}
function parse(args) {
  const opts = {};
  let input = null,
    positional = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!positional && arg === "--") {
      positional = true;
      continue;
    }
    if (positional || !arg.startsWith("-")) {
      if (input || !arg) fail("usage");
      input = arg;
      continue;
    }
    if (!/^--(plan|dates|window|cap|target|counts|proof|inspect|check|zh)$/.test(arg)) fail("usage");
    const name = arg.slice(2);
    if (Object.hasOwn(opts, name)) fail("usage");
    if (["counts", "zh", "check"].includes(name)) {
      opts[name] = true;
      continue;
    }
    const s = args[++i];
    if (!s || s.startsWith("-")) fail("usage");
    if (name === "window") {
      if (!/^[1-9]\d{0,6}$/.test(s)) fail("usage");
      opts.window = Number(s);
    } else if (name === "cap" || name === "target") opts[name] = B.bps(s, name === "cap");
    else if (name === "proof" && !/\.json$/i.test(s)) fail("usage");
    else opts[name] = s;
  }
  if (
    !input ||
    Boolean(opts.plan) === Boolean(opts.dates) ||
    (opts.plan && opts.window !== undefined) ||
    (opts.proof && opts.cap === undefined)
  )
    fail("usage");
  if (opts.inspect && (opts.cap === undefined || opts.counts || opts.proof || opts.check))
    fail("usage");
  return { input, target: 2500, cap: null, ...opts };
}
function read(name) {
  let fd;
  try {
    const stat = fs.statSync(name);
    if (!stat.isFile() || stat.size > B.MAX_BYTES) fail("input");
    fd = fs.openSync(name, "r");
    const b = Buffer.alloc(Math.min(B.MAX_BYTES + 1, stat.size + 1));
    let n = 0;
    while (n < b.length) {
      const count = fs.readSync(fd, b, n, b.length - n, null);
      if (!count) break;
      n += count;
    }
    if (n !== stat.size) fail("input");
    return new TextDecoder("utf-8", { fatal: true }).decode(b.subarray(0, n));
  } catch {
    fail("input");
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
function printSummary(input, result, limits, zh) {
  const t = (a, b) => (zh ? b : a),
    f = B.fmtBps;
  const s = B.counts(input, result, limits),
    m = result.maximum;
  const lines = [
    t("Sessions with a close", "有收盘价的交易日") + "  " + s.measured + " / " + s.expected,
    t("Unexpected / outside dates ignored", "略过计划外日期 / 区间外日期") +
      "  " +
      s.unexpected +
      " / " +
      s.outside,
    t("Usable lookback windows", "可用回看窗口") + "  " + s.folds.eligible + " / " + s.folds.planned,
    t("Observed drawdown depth", "已观察到的回撤深度") +
      "  " +
      B.pct(input.observed.loss, s.targetBps),
  ];
  lines.push(
    t("Assumed daily limit", "假设单日波动上限") +
      "  " +
      (s.capBps === null ? t("none", "未设") : "±" + f(s.capBps)),
  );
  if (result.issue)
    lines.push(
      t(
        "Known closes contradict this cap. No feasible paths.",
        "已知价格与波动上限矛盾，无法构造可行路径。",
      ),
    );
  else {
    lines.push(
      t("Largest possible depth", "最大可能深度") +
        "  " +
        (m
          ? B.pct(m.loss, s.targetBps)
          : t("approaches 100%, never attained", "可接近 100%，但不能达到")),
    );
    const states = {
      observed: t("already observed", "已观察到"),
      possible: t("possible", "可能达到"),
      "ruled-out": t("ruled out", "可排除"),
    };
    lines.push(t("Target ", "目标 ") + f(s.targetBps) + "  " + states[s.status]);
  }
  const none = t("none up to 99%", "不超过 99% 时无解");
  lines.push(
    t("Smallest feasible cap", "符合已知价格的最小上限") + "  " + (f(limits.fits) ?? none),
    t("Smallest cap allowing the target", "允许达到阈值的最小上限") +
      "  " +
      (f(limits.allows) ?? none),
  );
  return lines.join("\n");
}
function main(args) {
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return 0;
  }
  const opts = parse(args);
  const prices = read(opts.input),
    plan = read(opts.plan || opts.dates);
  if (opts.plan ? !plan.trimStart().startsWith("{") : plan.trimStart().startsWith("{")) fail("usage");
  const input = B.prepare(prices, plan, opts.window);
  const result = B.scenario(input, opts.cap, opts.target);
  if (opts.inspect) {
    const inspection = B.inspect(
      input,
      result,
      input.rows.findIndex((r) => r.date === opts.inspect),
    );
    console.log(JSON.stringify(B.inspectionReport(input, result, inspection), null, 2));
    return 0;
  }
  const limits = B.cutoffs(input, opts.target);
  if (opts.proof) {
    if (result.issue)
      console.error(
        opts.zh ? "假设与观测矛盾，未写入文件。" : "Inconsistent limit. No proof written.",
      );
    else {
      const text = JSON.stringify(B.proof(input, result, limits), null, 2) + "\n";
      try {
        fs.writeFileSync(opts.proof, text, { flag: "wx", mode: 0o600 });
      } catch {
        fail("output");
      }
      console.error(
        opts.zh
          ? "含原始价格、日期和两条假设路径，请保存在本机。"
          : "Keep this proof private. It contains prices, dates and two hypothetical paths.",
      );
    }
  }
  console.log(
    opts.counts
      ? JSON.stringify(B.counts(input, result, limits), null, 2)
      : printSummary(input, result, limits, opts.zh),
  );
  return (opts.check && result.status !== "ruled-out") || (opts.proof && result.issue) ? 1 : 0;
}
if (require.main === module) {
  const args = process.argv.slice(2);
  try {
    process.exitCode = main(args);
  } catch (e) {
    const zh = args.includes("--zh");
    console.error(
      e.zh
        ? zh
          ? e.zh
          : e.message
        : zh
          ? "无法完成，请检查输入和存储空间。"
          : "Cannot finish. Check inputs and storage.",
    );
    process.exitCode = 2;
  }
}
module.exports = { main, parse, printSummary };
