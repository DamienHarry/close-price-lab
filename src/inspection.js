let inspection = null;
const trialPrices = {
  holiday: ["78", "78.01", "104", "141.33", "141.34"],
  middle: ["94", "95", "100", "105", "107"],
  twins: ["80", "100", "120"],
};
function boundText(x) {
  const q = B.scaleDown(x);
  const reduced = B.fraction(q);
  if (reduced.endsWith("/1") && reduced.length < 14) return reduced.slice(0, -2);
  if ((q.n * 10000n) % q.d === 0n && B.chartValue(q) < 1e8)
    return B.formatted(q, 4).replace(/\.?0+$/, "");
  const v = B.chartValue(q);
  return "≈" + (v >= 1e6 || v < 0.001 ? v.toExponential(5) : String(+v.toPrecision(7)));
}
function shortDecision(status) {
  return {
    observed: T("Confirms the drop", "确认达到"),
    possible: T("Still uncertain", "仍不确定"),
    "ruled-out": T("Rules it out", "可排除"),
  }[status];
}
function testValue() {
  const field = $("found"),
    raw = field.value.trim();
  for (const b of $("trials").children) b.setAttribute("aria-pressed", String(b.textContent === raw));
  for (const li of $("bands").children) li.classList.remove("active");
  field.removeAttribute("aria-invalid");
  if (!inspection || !raw) {
    put("decision", "");
    return;
  }
  let part;
  try {
    part = B.probePart(inspection, raw);
  } catch (e) {
    if (!e.code) throw e;
    $("decision").dataset.result = "invalid";
    put("decision", errorText(e));
    field.setAttribute("aria-invalid", "true");
    return;
  }
  const status = part?.status ?? "inconsistent";
  const goal = pc(result.target);
  const messages = {
    observed: T(
      "This price would confirm a drop of at least " + goal + ".",
      "若价格属实，就能确认回撤至少达到 " + goal + "。",
    ),
    possible: T(
      "A " + goal + " drop would still be possible. Other gaps can change the answer.",
      "仍然可能回撤 " + goal + "。其他缺口的价格会改变结论。",
    ),
    "ruled-out": T(
      "This price would rule out a " + goal + " drop under the chosen limit.",
      "在当前上限下，这个价格可以排除 " + goal + " 的回撤。",
    ),
    inconsistent: T(
      "This price contradicts the daily limit or a known close.",
      "这个价格与单日限制或已知价格冲突。",
    ),
  };
  $("decision").dataset.result = status;
  put("decision", messages[status]);
  if (part) $("bands").children[inspection.parts.indexOf(part)]?.classList.add("active");
}
function renderInspection() {
  inspection = null;
  const enabled = !!input.missing && !!result?.bands;
  show("lookup", !!input.missing);
  show("needLimit", !enabled);
  show("lookupBody", enabled);
  show("saveBands", enabled);
  $("saveBands").disabled = true;
  $("bands").replaceChildren();
  $("trials").replaceChildren();
  put("decision", "");
  if (!enabled) return;
  const index = byDate.get($("lookupDay").value);
  const position = missingIndices.indexOf(index);
  $("backGap").disabled = position === 0;
  $("forwardGap").disabled = position === missingIndices.length - 1;
  const valid = position >= 0;
  $("found").disabled = !valid;
  $("lookupDay").setAttribute("aria-invalid", String(!valid));
  put(
    "bandTitle",
    valid
      ? T("If the close were in this range", "若找回的收盘价在这一范围内")
      : T("Choose a missing session.", "请选择一个有缺口的交易日。"),
  );
  show("roundNote", valid);
  if (!valid) return;
  inspection = B.inspect(input, result, index);
  for (const part of inspection.parts) {
    const lo = boundText(part.from),
      hi = boundText(part.to);
    const line = document.createElement("li");
    const range =
      part.from.n * part.to.d === part.to.n * part.from.d
        ? lo
        : (part.includeFrom ? "[" : "(") + lo + ", " + hi + (part.includeTo ? "]" : ")");
    line.append(cell("span", range), cell("strong", shortDecision(part.status)));
    line.dataset.result = part.status;
    $("bands").append(line);
  }
  $("saveBands").disabled = false;
  const options = trialPrices[sourceKey] ?? [];
  for (const value of options) {
    const b = cell("button", value);
    b.onclick = () => {
      $("found").value = value;
      testValue();
    };
    $("trials").append(b);
  }
  testValue();
}
function stepGap(dir) {
  let index = missingIndices.indexOf(byDate.get($("lookupDay").value));
  if (index < 0) index = dir < 0 ? missingIndices.length : -1;
  $("lookupDay").value = input.rows[missingIndices[index + dir]].date;
  $("found").value = "";
  renderInspection();
}
$("lookupDay").oninput = () => {
  $("found").value = "";
  renderInspection();
};
$("backGap").onclick = () => stepGap(-1);
$("forwardGap").onclick = () => stepGap(1);
$("found").oninput = testValue;
$("saveBands").onclick = () =>
  download("close-ranges.json", B.inspectionReport(input, result, inspection), "exportNote");
