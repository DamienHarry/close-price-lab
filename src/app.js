// Only the two view names and the language are read from the URL.
// No user input goes into browser storage, the address bar or a request.
function $(id) {
  return document.getElementById(id);
}
const show = (id, yes) => {
  $(id).hidden = !yes;
};
const put = (id, message) => {
  $(id).textContent = message;
};
const number = (bp) => String(bp / 100);
const pc = (bp) => number(bp) + "%";
const labelCap = (bp) => "±" + B.fmtBps(bp);
const cell = (tag, text) => {
  const e = document.createElement(tag);
  e.textContent = text;
  return e;
};
const langNodes = [...document.querySelectorAll("[data-zh]")].map((e) => [e, e.textContent]);
const ariaNodes = [...document.querySelectorAll("[data-label]")].map((e) => [
  e,
  e.getAttribute("aria-label"),
]);
let zh = false,
  showHistory = false;
function T(en, cn) {
  return zh ? cn : en;
}
function errorText(e) {
  return T(e.message, e.zh || "请检查日期、列名和数值。");
}
function translate() {
  document.documentElement.lang = zh ? "zh-CN" : "en";
  document.title =
    "Close Price Lab · " +
    (showHistory ? T("Price history", "历史统计") : T("Drawdown bounds", "回撤上下界"));
  for (const [node, en] of langNodes) node.textContent = T(en, node.dataset.zh);
  for (const [node, en] of ariaNodes) node.setAttribute("aria-label", T(en, node.dataset.label));
  put("language", T("中文", "English"));
  $("language").lang = zh ? "en" : "zh-CN";
}
function download(name, object, feedback) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(object, null, 2) + "\n"], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.download = name;
  a.href = url;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
  put(feedback, T("Requested download of ", "已请求下载 ") + name);
}
function rational(s) {
  const [n, d] = s.split("/").map(BigInt);
  return { n, d };
}
function priceText(q) {
  if (!q) return "—";
  const x = B.chartValue(B.scaleDown(q));
  if (x < 0.0001 || x >= 1e8) return x.toExponential(4);
  return B.formatted(B.scaleDown(q), x < 0.1 ? 6 : x < 1 ? 4 : 2);
}
function changeText({ n, d }) {
  if (n === d) return "0.00%";
  const positive = n > d;
  const delta = { n: positive ? n - d : d - n, d };
  const sign = positive ? "+" : "−";
  if (delta.n > 100000n * d) {
    const a = delta.n.toString(),
      b = delta.d.toString();
    const ratio = Number(a[0] + "." + a.slice(1, 14)) / Number(b[0] + "." + b.slice(1, 14));
    const [fraction, e] = ratio.toExponential(4).split("e");
    return sign + fraction + "e+" + (Number(e) + a.length - b.length + 2) + "%";
  }
  // The same threshold precision as the headline. Invert the inequality
  // when reporting a negative return rather than a positive loss magnitude.
  const text = B.pct(delta, result?.target ?? null);
  if (text[0] === "<" || text[0] === ">") {
    const relation = positive ? text[0] : text[0] === "<" ? ">" : "<";
    return relation + sign + text.slice(1);
  }
  return sign + text;
}
function compareRatios(a, b) {
  return a.n * b.d === a.d * b.n;
}
function pressed(id, on) {
  $(id).setAttribute("aria-pressed", String(on));
}
function preferPair() {
  const worst = result?.maximum;
  if (worst?.peak != null) return [worst.peak, worst.trough];
  const i = Math.max(0, (input.gaps[0]?.start || 1) - 1);
  return [i, i + 1];
}
function pair(i, j) {
  $("fromDay").value = input.rows[i].date;
  $("toDay").value = input.rows[j].date;
  renderPair();
}
function renderPair() {
  $("useWorst").disabled = result?.maximum?.peak == null;
  const i = byDate.get($("fromDay").value),
    j = byDate.get($("toDay").value);
  const msg = (s, w = "") => {
    put("pairResult", s);
    put("pairWhy", w);
  };
  $("pairResult").classList.add("invalid");
  if (i === undefined || j === undefined || i >= j)
    return msg(
      T(
        "Pick two expected sessions in chronological order.",
        "请选择应有交易日内的两个日期，起始日须早于结束日。",
      ),
    );
  const start = input.rows[i].close,
    end = input.rows[j].close;
  if (!result || result.issue)
    return msg(T("Fix the assumptions to compare prices.", "请先修正假设条件。"));
  $("pairResult").classList.remove("invalid");
  if (!result.bands) {
    if (!start || !end)
      return msg(
        T("No finite return range", "收益率无有限范围"),
        T(
          "A missing endpoint can be any positive price. Set a limit to bound the return.",
          "有端点价格未知，可取任意正值。设置波动上限可缩小范围。",
        ),
      );
    return msg(
      changeText({ n: end.n * start.d, d: end.d * start.n }),
      T("Both endpoints were observed.", "两个端点都有已知价格。"),
    );
  }
  const data = B.holdingRange(input, result, i, j);
  const lo = rational(data.minimumRatio),
    hi = rational(data.maximumRatio);
  const { low, high } = result.bands;
  const naiveLow = { n: low[j].n * high[i].d, d: low[j].d * high[i].n };
  const naiveHigh = { n: high[j].n * low[i].d, d: high[j].d * low[i].n };
  let note = T(
    "These are bounds for the selected holding period.",
    "这是所选持有期内可达到的收益率界限。",
  );
  if (!compareRatios(naiveLow, lo) || !compareRatios(naiveHigh, hi)) {
    const wrong = !compareRatios(naiveLow, lo) ? naiveLow : naiveHigh;
    note = T(
      "Combining the two independent price ranges would suggest " +
        changeText(wrong) +
        ". The intervening daily limit rules it out.",
      "把两天的极端价直接拼在一起，会算出 " + changeText(wrong) + "。这条路径违反了单日限制。",
    );
  } else if (start && end) note = T("Both endpoints were observed.", "两个端点都有已知价格。");
  const min = changeText(lo),
    max = changeText(hi);
  msg(compareRatios(lo, hi) ? min : min + "  →  " + max, note);
}
function renderFolds() {
  const { folds: f, unexpected: u, skipOutside: o, rows } = input;
  put("eligible", f.eligible + " / " + f.planned);
  put(
    "windowInfo",
    T(
      "A usable window needs a closing price on the target date and all " +
        f.window +
        " prior sessions.",
      "目标日及之前 " + f.window + " 个交易日都有价格，窗口才可用。",
    ),
  );
  const strip = $("strips");
  strip.replaceChildren();
  show("strips", f.planned > 0 && f.planned <= 72);
  if (!strip.hidden) {
    let previous = -1;
    rows.forEach((r, index) => {
      if (index >= f.window) {
        const e = cell("span", "");
        if (!r.close || previous >= index - f.window) e.className = "dim";
        strip.append(e);
      }
      if (!r.close) previous = index;
    });
  }
  $("folds").replaceChildren();
  for (const [label, count] of [
    [T("Missing target only", "仅目标日缺失"), f.targetOnly],
    [T("Missing history only", "仅历史缺失"), f.historyOnly],
    [T("Both missing", "两者均缺失"), f.both],
  ]) {
    const row = document.createElement("div");
    row.append(cell("span", label), cell("b", count));
    $("folds").append(row);
  }
  put(
    "ignored",
    u || o
      ? T(
          "Ignored " + u + " unexpected dates and " + o + " dates outside the interval.",
          "已略过 " + u + " 个计划外日期及 " + o + " 个区间外日期。",
        )
      : "",
  );
}
let page = 0;
const pageSize = 8;
function renderRows() {
  const list = $("onlyGaps").checked ? missingIndices : allIndices;
  page = Math.max(0, Math.min(page, Math.ceil(list.length / pageSize) - 1));
  const start = page * pageSize,
    end = Math.min(list.length, start + pageSize);
  const body = $("entries");
  body.replaceChildren();
  const paths = result?.paths,
    bands = result?.bands;
  for (const i of list.slice(start, end)) {
    const tr = document.createElement("tr"),
      row = input.rows[i];
    const cells = [
      row.date,
      priceText(row.close),
      priceText(bands?.low[i]),
      priceText(bands?.high[i]),
      priceText(paths?.calm[i]),
      priceText(paths?.adverse[i]),
    ];
    for (const [index, s] of cells.entries()) {
      const td = cell("td", s);
      td.dataset.title = $("rows").tHead.rows[0].cells[index].textContent;
      tr.append(td);
    }
    body.append(tr);
  }
  $("previous").disabled = page === 0;
  $("next").disabled = end >= list.length;
  put("range", start + 1 + "–" + end + " / " + list.length);
  show("pager", list.length > pageSize);
  put(
    "rowNote",
    paths
      ? T(
          "Each interval is attainable for one date. Mixing extremes across dates can break the daily limit. Values are rounded.",
          "每个日期的上下界分别可达。跨日期拼接时须重新检查单日限制。下表数值经四舍五入。",
        )
      : T(
          "Choose a compatible daily limit to see the ranges and paths.",
          "选择与已知价格相容的单日限制，就能查看价格区间与路径。",
        ),
  );
}
function describe() {
  const { rows, missing } = input;
  const date = (i) => rows[i].date;
  if (!result)
    return T("Check the two percentages to resume the calculation.", "请检查输入的两个百分比。");
  if (result.issue) {
    const { a, b } = result.issue;
    return T(
      "No path fits the move from " + date(a) + " to " + date(b) + ". Increase or remove the limit.",
      date(a) + " 至 " + date(b) + " 的已知价格与上限矛盾。请提高上限或取消限制。",
    );
  }
  if (result.open)
    return T(
      "With a gap and no daily limit the loss can get arbitrarily close to 100%. Prices must stay positive.",
      "没有单日涨跌限制时，缺口可以隐藏任意接近 100% 的回撤。正价格使 100% 无法达到。",
    );
  const { peak, trough } = result.maximum;
  if (!missing) {
    if (peak === null)
      return T(
        "Every session is accounted for. No drawdown occurred.",
        "所有交易日都有价格，样本内没有回撤。",
      );
    return T(
      "The observed decline runs from " +
        date(peak) +
        " to " +
        date(trough) +
        ". All sessions are present.",
      "每个交易日都有价格。已知最深回撤出现在 " + date(peak) + " 至 " + date(trough) + "。",
    );
  }
  if (peak === null)
    return T(
      "Every path consistent with this limit is nondecreasing.",
      "此限制下，所有可行路径均单调不减。",
    );
  const pair = date(peak) + " → " + date(trough);
  return T(
    "The largest drop runs from " +
      pair +
      ". The smallest equals the observed depth. Dashed and dotted lines are scenarios.",
    "最深回撤出现在 " + pair + "。最浅回撤等于已知回撤。虚线和点线表示假设路径。",
  );
}
function renderResult() {
  const target = result?.target ?? null;
  const value = pc(target || 0);
  const states = {
    invalid: T("Check your inputs", "请检查输入"),
    possible: T("A " + value + " drawdown is possible", value + " 的回撤有可能发生"),
    observed: T("A drop of at least " + value + " was observed", "已观察到至少 " + value + " 的回撤"),
    "ruled-out": T("A " + value + " drawdown is ruled out", "可排除 " + value + " 的回撤"),
    inconsistent: T("The limit conflicts with known prices", "假设上限与已知价格冲突"),
  };
  const status = result?.status || "invalid";
  put("verdict", states[status]);
  $("verdict").dataset.result = status;
  put("measured", B.pct(input.observed.loss, target));
  put(
    "possible",
    result?.open ? "< 100%" : result?.maximum ? B.pct(result.maximum.loss, target) : "—",
  );
  for (const id of ["measured", "possible"])
    $(id).classList.toggle("long", $(id).textContent.length > 8);
  put("observedCount", input.known.length + " / " + input.rows.length + T(" closes", " 个收盘价"));
  put("narrative", describe());
  for (const node of document.querySelectorAll(".key.calm,.key.adverse"))
    node.hidden = !result?.paths || !input.missing;
  document.querySelector(".key.missing").hidden = !input.missing;
  renderPair();
  renderRows();
  renderInspection();
  renderCutoffs();
  drawGap();
}

let input,
  result,
  byDate,
  missingIndices = [],
  allIndices = [],
  cutoffs = null,
  worker = null,
  limitTarget = null,
  sourceKey = "",
  mine = null,
  expanded = false;
const dataKeys = ["holiday", "restore", "twins", "middle", "mine"];
const cases = {
  holiday: [examples["missing-early-close.csv"], examples["plan.json"]],
  restore: [examples["complete.csv"], examples["dates.csv"]],
  twins: [examples["two-missing.csv"], examples["four-dates.csv"]],
  middle: [examples["three-missing.csv"], examples["five-dates.csv"]],
};
function renderCutoffs() {
  $("counts").disabled = !result || !cutoffs;
  $("proof").disabled = !result?.paths || !cutoffs;
  const fit = cutoffs?.fits,
    first = cutoffs?.allows;
  $("fit").disabled = fit == null;
  put(
    "fit",
    !cutoffs
      ? T("Checking…", "计算中…")
      : fit == null
        ? T("No fit up to 99%", "99% 内无解")
        : T("Min. fit ", "最低相容值 ") + B.fmtBps(fit),
  );
  const below = first > 0 ? first - 1 : null;
  show("first", first != null);
  show("below", below !== null);
  let note = "";
  if (!cutoffs)
    note = T("Calculating the first compatible daily limit…", "正在计算首次满足条件的上限…");
  else if (fit === null)
    note = T(
      "Even a 99% limit conflicts with known prices. Check the price units and adjustments.",
      "即使设置 99% 的上限也与已知价格冲突。请核对价格单位和复权口径。",
    );
  else if (first === null)
    note = T(
      "No compatible limit up to 99% allows a " + pc(limitTarget) + " drawdown.",
      "99% 以内的所有相容上限都无法让回撤达到 " + pc(limitTarget) + "。",
    );
  else if (first === fit)
    note = T(
      "Even the tightest compatible limit allows a " + pc(limitTarget) + " drawdown.",
      "在最严格的相容上限下，仍可达到 " + pc(limitTarget) + " 的回撤。",
    );
  else
    note = T(
      "The first limit that allows a " +
        pc(limitTarget) +
        " drop is " +
        B.fmtBps(first) +
        ". Compare either side.",
      "单日上限达到 " +
        B.fmtBps(first) +
        "，才可能出现 " +
        pc(limitTarget) +
        " 的回撤。比较相邻两档。",
    );
  put("edge", note);
  if (first != null) {
    put("first", labelCap(first));
    pressed("first", result?.cap === first);
    if (below !== null) {
      put("below", labelCap(below));
      pressed("below", result?.cap === below);
    }
  }
}
let workerUrl;
function stopWorker() {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  if (workerUrl) {
    URL.revokeObjectURL(workerUrl);
    workerUrl = null;
  }
}
function ensureCutoffs(target) {
  if (limitTarget === target && (cutoffs || worker)) return;
  stopWorker();
  cutoffs = null;
  limitTarget = target;
  if (input.rows.length < 400 || typeof Worker === "undefined") {
    cutoffs = B.cutoffs(input, target);
    return;
  }
  const script =
    '"use strict";const B=(' +
    String(createBounds) +
    ")({});onmessage=e=>postMessage(B.cutoffs(e.data.input,e.data.target));";
  try {
    workerUrl = URL.createObjectURL(new Blob([script], { type: "text/javascript" }));
    const pending = (worker = new Worker(workerUrl));
    pending.onmessage = (e) => {
      if (worker !== pending) return;
      stopWorker();
      cutoffs = e.data;
      renderCutoffs();
    };
    pending.onerror = (e) => {
      e.preventDefault();
      if (worker !== pending) return;
      stopWorker();
      cutoffs = B.cutoffs(input, target);
      renderCutoffs();
    };
    pending.postMessage({ input, target });
  } catch {
    stopWorker();
    cutoffs = B.cutoffs(input, target);
  }
}
function refresh() {
  show("capError", false);
  put("exportNote", "");
  const off = $("uncapped").checked;
  $("cap").disabled = off;
  $("slider").disabled = off;
  $("target").removeAttribute("aria-invalid");
  $("cap").removeAttribute("aria-invalid");
  let invalid = "target";
  try {
    const t = B.bps($("target").value);
    ensureCutoffs(t);
    invalid = "cap";
    const c = off ? null : B.bps($("cap").value, true);
    if (!off) $("slider").value = String(c);
    $("slider").setAttribute("aria-valuetext", labelCap(Number($("slider").value)));
    result = B.scenario(input, c, t);
  } catch (e) {
    if (!e.code) throw e;
    if (invalid === "target") {
      stopWorker();
      limitTarget = null;
      cutoffs = null;
    }
    $(invalid).setAttribute("aria-invalid", "true");
    result = null;
    put("capError", errorText(e));
    show("capError", true);
  }
  show("threshold", limitTarget !== null);
  renderResult();
}
function setLimit(c) {
  if (c === null || c === undefined) return;
  $("uncapped").checked = false;
  $("cap").value = number(c);
  refresh();
}
function intro() {
  let heading, story;
  if (sourceKey === "holiday") {
    heading = T("What could one missing close hide?", "少一行价格，能藏住多大的回撤？");
    story = T(
      "Six closes rise from 100 to 110. The early close on Dec 24 is missing. Dec 25 was a holiday.",
      "6 个收盘价从 100 一路涨到 110。12 月 24 日提前收市，数据缺失。25 日休市。",
    );
  } else if (sourceKey === "restore") {
    heading = T("Same 10% gain. A 25% drawdown.", "同样上涨 10%，中途却回撤了 25%。");
    story = T(
      "Restore the fictional close of 78 on Dec 24. The fall from 104 is now visible in the data.",
      "把 12 月 24 日的虚构收盘价 78 补回表中，就能看见从 104 跌下来的那一段。",
    );
  } else if (sourceKey === "middle") {
    heading = T("What if Wednesday closed at 95?", "如果周三收在 95 呢？");
    story = T(
      "Monday and Friday both closed at 100. Try 94, 95 and 100 below. Each gives a different answer.",
      "周一和周五的收盘价均为 100。试填周三的价格 94、95 和 100，会得到三种不同的判断。",
    );
  } else if (sourceKey === "twins") {
    heading = T("Can both extremes happen together?", "两天的极端价能同时出现吗？");
    story = T(
      "The price starts and ends at 100. Compare the two missing dates below to see what one day's limit rules out.",
      "期初和期末都为 100。对比下方两个缺失日，看单日上限如何约束跨日收益。",
    );
  } else {
    heading = T("How much could this history hide?", "这段历史可能遗漏了多大的回撤？");
    const { rows } = input;
    story =
      rows[0].date +
      " → " +
      rows.at(-1).date +
      "  ·  " +
      input.missing +
      T(" missing sessions", " 个交易日缺失");
  }
  put("question", heading);
  put("story", story);
  show("mine", !!mine);
  show("forget", !!mine);
  put("importLabel", mine ? T("Edit data", "编辑数据") : T("Use my data", "导入数据"));
  for (const id of dataKeys) pressed(id, id === sourceKey);
}
function loadCase(key) {
  const next = key === "mine" ? mine.input : B.prepare(...cases[key]);
  input = next;
  sourceKey = key;
  stopWorker();
  limitTarget = null;
  cutoffs = null;
  expanded = false;
  page = 0;
  byDate = new Map(input.rows.map((r, i) => [r.date, i]));
  allIndices = input.rows.map((r, i) => i);
  missingIndices = allIndices.filter((i) => input.rows[i].close === null);
  $("onlyGaps").disabled = !input.missing;
  $("onlyGaps").checked = !!input.missing;
  $("target").value = key === "middle" ? "6" : "25";
  $("cap").value = key === "middle" ? "5" : key === "twins" ? "20" : "36";
  $("uncapped").checked = key === "mine";
  for (const node of [$("fromDay"), $("toDay")]) {
    node.min = input.rows[0].date;
    node.max = input.rows.at(-1).date;
  }
  $("fromDay").value = input.rows[0].date;
  $("toDay").value = input.rows.at(-1).date;
  $("lookupDay").min = input.rows[0].date;
  $("lookupDay").max = input.rows.at(-1).date;
  $("lookupDay").value = input.rows[key === "middle" ? 2 : missingIndices[0]]?.date ?? "";
  $("found").value = key === "holiday" ? "78" : key === "middle" ? "95" : "";
  intro();
  renderFolds();
  refresh();
  pair(...(key === "twins" ? [1, 2] : preferPair()));
}
for (const id of dataKeys) $(id).onclick = () => loadCase(id);
$("target").oninput = $("cap").oninput = $("uncapped").onchange = refresh;
$("slider").oninput = () => setLimit(Number($("slider").value));
$("fit").onclick = () => setLimit(cutoffs?.fits);
$("below").onclick = () => setLimit(cutoffs?.allows - 1);
$("first").onclick = () => setLimit(cutoffs?.allows);
$("zoom").onclick = () => {
  expanded = !expanded;
  drawGap();
};
$("fromDay").oninput = $("toDay").oninput = renderPair;
$("useWorst").onclick = () => pair(...preferPair());
$("previous").onclick = () => {
  page--;
  renderRows();
};
$("next").onclick = () => {
  page++;
  renderRows();
};
$("onlyGaps").onchange = () => {
  page = 0;
  renderRows();
};
$("counts").onclick = () =>
  download("close-summary.json", B.counts(input, result, cutoffs), "exportNote");
$("proof").onclick = () =>
  download("close-proof.json", B.proof(input, result, cutoffs), "exportNote");

// A paste, a second selection or closing the dialog invalidates pending reads.
const pendingReads = new Map();
function cancelRead(id) {
  pendingReads.delete(id);
  $("apply").disabled = pendingReads.has("prices") || pendingReads.has("schedule");
  $("analyze").disabled = pendingReads.has("source");
}
function suggestWindow() {
  const text = $("schedule").value.trim(),
    json = text.startsWith("{");
  $("window").disabled = json;
  if (json) {
    let n = null;
    try {
      n = JSON.parse(text).window;
    } catch {}
    $("window").value = Number.isInteger(n) && n >= 2 && n <= 1000000 ? String(n) : "";
  } else if (!$("window").value) $("window").value = "2";
}
function onEdit(id) {
  cancelRead(id);
  if (id === "source") invalidate();
  else {
    if (id === "schedule") suggestWindow();
    put("inputError", "");
  }
}
async function readInto(id, file) {
  if (!file) return;
  onEdit(id);
  const key = Symbol(id);
  pendingReads.set(id, key);
  const classic = id === "source";
  $(classic ? "analyze" : "apply").disabled = true;
  $(id).value = "";
  if (id === "schedule") suggestWindow();
  const status = classic ? "status" : "inputError";
  try {
    if (file.size > B.MAX_BYTES) throw Error();
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    if (pendingReads.get(id) !== key) return;
    $(id).value = text;
    onEdit(id);
    if (classic) runHistory();
  } catch {
    if (pendingReads.get(id) !== key) return;
    cancelRead(id);
    put(status, T("Choose a UTF-8 file up to 5 MB.", "请选择不超过 5 MB 的 UTF-8 文件。"));
  }
}
function fileControl(id, picker, button) {
  if (button) $(button).onclick = () => $(picker).click();
  $(picker).onchange = (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    readInto(id, f);
  };
  $(id).oninput = () => onEdit(id);
  $(id).ondragover = (e) => {
    e.preventDefault();
    $(id).classList.add("dragging");
  };
  $(id).ondragleave = () => $(id).classList.remove("dragging");
  $(id).ondrop = (e) => {
    e.preventDefault();
    $(id).classList.remove("dragging");
    if (e.dataTransfer.files.length === 1) readInto(id, e.dataTransfer.files[0]);
    else {
      onEdit(id);
      put(
        id === "source" ? "status" : "inputError",
        T("Drop one file at a time.", "请每次拖入一个文件。"),
      );
    }
  };
}
fileControl("prices", "priceFile", "pickPrices");
fileControl("schedule", "scheduleFile", "pickSchedule");
fileControl("source", "file");
function editData(prices = "", schedule = "", n = 2) {
  $("prices").value = prices;
  $("schedule").value = schedule;
  $("window").value = String(n);
  onEdit("prices");
  onEdit("schedule");
}
$("openInputs").onclick = () => {
  if (mine) editData(mine.prices, mine.schedule, mine.input.plan.window);
  else editData();
  $("inputs").showModal();
  $("inputs").scrollTop = 0;
};
$("inputs").onclose = () => editData();
$("cancel").onclick = () => $("inputs").close();
$("example").onclick = () => editData(...cases.holiday);
$("apply").onclick = () => {
  const prices = $("prices").value,
    schedule = $("schedule").value;
  const n = schedule.trim().startsWith("{") ? undefined : Number($("window").value);
  try {
    const prepared = B.prepare(prices, schedule, n);
    mine = { input: prepared, prices, schedule };
  } catch (err) {
    if (!err.code) throw err;
    put("inputError", errorText(err));
    return;
  }
  $("inputs").close();
  loadCase("mine");
};
$("forget").onclick = () => {
  mine = null;
  editData();
  if (sourceKey === "mine") loadCase("holiday");
  else intro();
  $("openInputs").focus();
};
let series = [],
  report = null;
function invalidate() {
  report = null;
  series = [];
  $("stats").replaceChildren();
  put("note", "");
  $("save").disabled = true;
  drawHistory();
  put("status", "");
  $("status").classList.remove("error");
}
function renderHistory() {
  if (!report) return;
  const r = report,
    ep = r.episode;
  const add = (name, value) => {
    const tr = document.createElement("tr");
    tr.append(cell("td", name), cell("td", value));
    $("stats").append(tr);
  };
  $("stats").replaceChildren();
  for (const [en, cn, key] of [
    ["Period return", "累计收益", "totalReturn"],
    ["Maximum drawdown", "最大回撤", "maxDrawdown"],
    ["10th percentile", "第 10 百分位", "p10"],
    ["Median holding return", "持有期收益中位数", "median"],
    ["90th percentile", "第 90 百分位", "p90"],
    ["Positive windows", "正收益窗口占比", "positiveShare"],
  ])
    add(T(en, cn), (100 * r[key]).toFixed(2) + "%");
  if (ep) {
    add(
      T("Peak → trough", "峰值 → 谷底"),
      ep.peak + " → " + ep.trough + " (" + ep.declineSessions + T(" steps)", " 步)"),
    );
    add(
      T("Back to peak", "收复前高"),
      ep.recovered
        ? ep.recovered + " (+" + ep.recoverySessions + T(" steps)", " 步)")
        : T("Not observed", "样本内未收复"),
    );
  }
  put(
    "note",
    (ep
      ? T(
          "Rose marks the fall. Green runs from the trough to recovery or the last close. ",
          "浅红色标记下跌。绿色从谷底延伸至收复前高或样本末尾。",
        )
      : T("No drawdown in this sample. ", "样本内没有回撤。")) +
      T(
        r.windows + " overlapping windows. The orange line begins at row 20.",
        "共 " + r.windows + " 个重叠窗口。橙色均线自第 20 行开始。",
      ),
  );
  put("status", r.rows + T(" rows · ", " 行 · ") + r.first + " → " + r.last);
  $("save").disabled = false;
  drawHistory();
}
function runHistory() {
  invalidate();
  try {
    series = priceSeries($("source").value);
    report = analyze(series, Number($("horizon").value));
  } catch (e) {
    $("status").classList.add("error");
    put(
      "status",
      T(e.message, "请检查有效日期、正价格、列名和持有期。持有期须为 1–252，且小于总行数。"),
    );
    return;
  }
  renderHistory();
}
function sample() {
  const lines = ["Date,Close"];
  const d = new Date("2025-01-06T12:00:00Z");
  while (lines.length <= 42) {
    if (d.getUTCDay() % 6 !== 0) {
      const i = lines.length;
      lines.push(
        d.toISOString().slice(0, 10) +
          "," +
          (100 + i * 0.28 + Math.sin(i * 0.33) * 4 + Math.cos(i * 0.7) * 0.8).toFixed(2),
      );
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  cancelRead("source");
  $("source").value = lines.join("\n");
  $("horizon").value = "5";
  runHistory();
}
$("horizon").oninput = () => {
  cancelRead("source");
  invalidate();
};
$("analyze").onclick = runHistory;
$("sample").onclick = sample;
$("save").onclick = () => download("price-report.json", report, "status");
function navigate() {
  const parts = location.hash.slice(1).toLowerCase().split("-");
  zh = parts.includes("zh");
  showHistory = parts.includes("history");
  translate();
  show("gapView", !showHistory);
  show("historyView", showHistory);
  pressed("history", showHistory);
  pressed("gaps", !showHistory);
  const direct = parts.includes("wednesday")
    ? "middle"
    : parts.includes("pair")
      ? "twins"
      : parts.includes("reveal")
        ? "restore"
        : null;
  if (!input) {
    loadCase(direct || "holiday");
    sample();
  } else if (direct && sourceKey !== direct) {
    loadCase(direct);
    renderHistory();
  } else {
    intro();
    renderFolds();
    refresh();
    renderHistory();
  }
}
function route(history, cn) {
  location.hash = (history ? "history" : "gaps") + (cn ? "-zh" : "");
}
$("gaps").onclick = () => route(false, zh);
$("history").onclick = () => route(true, zh);
$("language").onclick = () => route(showHistory, !zh);
window.addEventListener("hashchange", navigate);
window.addEventListener("resize", () => {
  if (showHistory) drawHistory();
  else drawGap();
});
if (typeof ResizeObserver !== "undefined") {
  const redraw = new ResizeObserver(() => {
    if (showHistory) drawHistory();
    else drawGap();
  });
  redraw.observe($("chart"));
  redraw.observe($("plot"));
}
navigate();
