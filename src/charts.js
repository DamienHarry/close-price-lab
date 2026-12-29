// Only label formatting, pixel positions and the legacy history view use floats.
function surface(node) {
  const w = node.clientWidth,
    h = node.clientHeight;
  if (!w || !h) return null;
  const scale = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
  node.width = Math.round(w * scale);
  node.height = Math.round(h * scale);
  const ctx = node.getContext("2d");
  ctx.scale(scale, scale);
  ctx.font = "12px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  return { w, h, ctx };
}
function axisNumber(number) {
  const a = Math.abs(number);
  if (a > 99999 || (a > 0 && a < 0.001)) return number.toExponential(1);
  if (a > 0 && a < 1) return +number.toPrecision(3) + "";
  return String(+number.toFixed(2));
}
function grid(surface, values, dates, { beforeGrid, short = false, afterGrid } = {}) {
  const { ctx, w, h } = surface;
  const n = dates.length;
  let min = Infinity,
    max = -Infinity;
  for (const line of values)
    for (const v of line)
      if (v != null) {
        min = Math.min(min, v);
        max = Math.max(max, v);
      }
  if (!Number.isFinite(min)) {
    min = 0;
    max = 1;
  }
  const step = max === min ? 0 : (max - min) / 4;
  const small = w < 450;
  let ticks = [min];
  if (step > 0 && Number.isFinite(step)) {
    const unit = 10 ** Math.floor(Math.log10(step));
    const stride = unit * [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((k) => k * unit >= step);
    const initial = Math.ceil(min / stride - 1e-12) * stride;
    ticks = Array.from({ length: 6 }, (_, idx) => initial + stride * idx).filter(
      (v) => v >= min - step * 1e-6 && v <= max + step * 1e-6,
    );
    if (!ticks.length) ticks = [min, max];
  }
  let labels = ticks.map(axisNumber);
  if (new Set(labels).size !== ticks.length) {
    const unit = 10 ** Math.floor(Math.log10(step || 1));
    labels = ticks.map((v) => axisNumber((v - min) / unit) + "×" + axisNumber(unit));
    if (labels.some((s) => s.length > 9)) {
      ticks = [min, max];
      labels = [T("Low", "低"), T("High", "高")];
    } else labels = labels.map((s) => "+" + s);
  }
  const left =
      10 + Math.min(w * 0.21, Math.max(...labels.map((str) => ctx.measureText(str).width))) + 5,
    right = w - (small ? 16 : 26);
  const top = 29,
    bottom = h - 49;
  const x = (i) => left + ((right - left) * i) / (n - 1);
  const y = (v) =>
    min === max ? (top + bottom) / 2 : bottom - ((v - min) / (max - min)) * (bottom - top);
  const axes = { x, y, top, bottom, left, right, ctx, w, h };
  beforeGrid?.(axes);
  ctx.textAlign = "left";
  ctx.fillStyle = "#556961";
  for (let i = 0; i < ticks.length; i++) {
    const pos = y(ticks[i]);
    ctx.strokeStyle = "#dce1d9";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left - 4, pos + 0.5);
    ctx.lineTo(right + 4, pos + 0.5);
    ctx.stroke();
    ctx.fillText(labels[i], 0, pos, left - 10);
  }
  ctx.textAlign = "center";
  const showShort = short && dates[0].slice(0, 4) === dates.at(-1).slice(0, 4);
  const maxLabels = Math.max(2, Math.floor((right - left) / (showShort ? 56 : 96)) + 1);
  const count = n > maxLabels && showShort && small ? Math.min(3, maxLabels) : Math.min(n, maxLabels);
  const useAll = count === n;
  for (let k = 0; k < count; k++) {
    const i = Math.round(((n - 1) * k) / (count - 1));
    const label = showShort ? dates[i].slice(5).replace("-", "/") : dates[i];
    const half = ctx.measureText(label).width / 2;
    const pos = Math.min(w - half - 1, Math.max(half + 1, x(i)));
    if (!useAll && k > 0 && k < count - 1 && w - x(i) < half * 3.2) continue;
    ctx.fillStyle = "#506561";
    ctx.fillText(label, pos, h - 11, Math.max(42, w / 2 - 10));
  }
  afterGrid?.(axes);
  return axes;
}
function seriesLine(axes, points, color, { dash = [], width = 2.8, include = () => true } = {}) {
  const { ctx, x, y } = axes;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.setLineDash(dash);
  ctx.beginPath();
  let active = false;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    if (a == null || b == null || !include(i)) {
      active = false;
      continue;
    }
    if (!active) ctx.moveTo(x(i - 1), y(a));
    ctx.lineTo(x(i), y(b));
    active = true;
  }
  ctx.stroke();
  ctx.restore();
}
function mark(axes, i, v, color, { hollow = false, r = 4.4 } = {}) {
  const { ctx, x, y } = axes;
  ctx.fillStyle = hollow ? "#fffef9" : color;
  ctx.strokeStyle = hollow ? color : "#fffef9";
  ctx.lineWidth = r < 3 ? 0.7 : 2;
  ctx.beginPath();
  ctx.arc(x(i), y(v), r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}
function pointLabel(axes, i, v, str, color, under = false) {
  const { ctx, x, y, w } = axes;
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = "600 12px system-ui, sans-serif";
  const half = ctx.measureText(str).width / 2;
  ctx.fillText(str, Math.max(half + 1, Math.min(w - half - 1, x(i))), y(v) + (under ? 18 : -17));
  ctx.restore();
}
function drawGap() {
  if (!input || showHistory) return;
  const surf = surface($("chart"));
  if (!surf) return;
  const rows = input.rows;
  const { peak, trough } = result?.maximum ?? {};
  const important = [peak, trough].filter((i) => i != null && !rows[i].close);
  const focus = important[0] ?? input.gaps[0]?.start;
  const canZoom = rows.length > 48 && focus != null;
  show("zoom", canZoom);
  put("zoom", expanded ? T("Focus on gap", "聚焦缺口") : T("Show all", "查看全部"));
  const zoom = canZoom && !expanded;
  const n = zoom ? Math.min(29, rows.length) : rows.length;
  const offset = zoom ? Math.min(rows.length - n, Math.max(0, focus - Math.floor(n / 2))) : 0;
  const group = rows.slice(offset, offset + n);
  const observed = group.map((r) => (r.close ? B.chartValue(B.scaleDown(r.close)) : null));
  const scenarios = result?.paths && input.missing > 0;
  const toPrice = (q) => B.chartValue(B.scaleDown(q));
  const low = scenarios ? result.paths.calm.slice(offset, offset + n).map(toPrice) : [];
  const high = scenarios ? result.paths.adverse.slice(offset, offset + n).map(toPrice) : [];
  const dates = group.map((row) => row.date);
  const axes = grid(surf, [observed, low, high], dates, {
    short: true,
    beforeGrid({ ctx, x, top, bottom }) {
      ctx.fillStyle = "#fff1df";
      const dx = Math.max(1, Math.min(74, (x(1) - x(0)) * 0.84));
      observed.forEach((v, i) => {
        if (v == null) ctx.fillRect(x(i) - dx / 2, top - 20, dx, bottom - top + 44);
      });
    },
  });
  const { ctx } = axes;
  if (scenarios) {
    const include = (i) => !observed[i - 1] || !observed[i];
    seriesLine(axes, low, "#17668d", { include, width: 2.5, dash: [1, 5] });
    seriesLine(axes, high, "#b44a1b", { include, width: 2.6, dash: [7, 6] });
  }
  seriesLine(axes, observed, "#0b6954", { width: n > 200 ? 1.5 : 3 });
  observed.forEach((v, i) => {
    const r = n < 16 ? 5 : n < 60 ? 3.5 : 2;
    if (v !== null) {
      if (n < 180 || !observed[i - 1] || !observed[i + 1])
        mark(axes, i, v, "#086752", { r: r + 0.3 });
      if (n <= 8 && axes.x(1) - axes.x(0) >= 55) pointLabel(axes, i, v, axisNumber(v), "#12584b");
    } else if (scenarios && n < 160) {
      mark(axes, i, low[i], "#1c6283", { hollow: true, r });
      mark(axes, i, high[i], "#b44616", { hollow: true, r });
      if (n < 12 && axes.x(1) - axes.x(0) > 34) {
        const below = high[i] <= low[i];
        pointLabel(axes, i, high[i], axisNumber(high[i]), "#96350f", below);
      }
    }
  });
  if (zoom) {
    ctx.textAlign = "right";
    ctx.fillStyle = "#485e58";
    ctx.font = "11px system-ui, sans-serif";
    ctx.fillText(offset + 1 + "–" + (offset + n) + " / " + rows.length, surf.w - 3, 9);
  }
}
function drawHistory() {
  if (!showHistory) return;
  const surf = surface($("plot"));
  if (!report || !surf) return;
  const prices = series.map((r) => r.price),
    dates = series.map((r) => r.date);
  const ep = report.episode;
  const axes = grid(surf, [prices], dates, {
    beforeGrid({ ctx, x, top, bottom, right }) {
      if (!ep) return;
      const start = x(dates.indexOf(ep.peak)),
        trough = x(dates.indexOf(ep.trough));
      ctx.fillStyle = "#ffe6dc";
      ctx.fillRect(start, top - 7, trough - start, bottom - top + 14);
      ctx.fillStyle = "#e0efe2";
      ctx.fillRect(
        trough,
        top - 7,
        (ep.recovered ? x(dates.indexOf(ep.recovered)) : right) - trough,
        bottom - top + 14,
      );
    },
  });
  seriesLine(axes, prices, "#096450", { width: 2.4 });
  seriesLine(axes, report.averages, "#b44717", { width: 2 });
  if (prices.length < 15) prices.forEach((value, i) => mark(axes, i, value, "#096450"));
}
