"use strict";

// Prices use integral trillionths. All comparisons that determine an answer
// use BigInt ratios. Decimal conversion happens only for display and plots.
function createBounds(H) {
  const SCALE = 1000000000000n,
    BP = 10000n,
    MAX_CAP = 9900,
    MAX_GAP = 96,
    MAX_ROWS = 16000,
    MAX_BYTES = 5000000;
  const planSchema = "session-lens.plan.v1";
  const Q = (n, d = 1n) => ({ n, d });
  const one = Q(1n),
    zero = Q(0n);
  const mul = (a, b) => Q(a.n * b.n, a.d * b.d);
  const div = (a, b) => Q(a.n * b.d, a.d * b.n);
  const lt = (a, b) => a.n * b.d < b.n * a.d;
  const eq = (a, b) => a.n * b.d === b.n * a.d;
  const max = (a, b) => (lt(a, b) ? b : a),
    min = (a, b) => (lt(a, b) ? a : b);
  const clamp = (x, l, u) => max(l, min(x, u));
  const complement = (a) => Q(a.d - a.n, a.d);
  const scaleDown = (price) => Q(price.n, price.d * SCALE);
  function gcd(a, b) {
    while (b) [a, b] = [b, a % b];
    return a;
  }
  function fraction(v) {
    const s = gcd(v.n, v.d);
    return (v.n / s).toString() + "/" + (v.d / s).toString();
  }
  // Long exponents can exceed Number's range on both sides of a quotient.
  // Keep only the leading digits for this approximate chart conversion.
  function chartValue(q) {
    const a = q.n.toString(),
      b = q.d.toString();
    return (
      (Number(a.slice(0, 15)) / Number(b.slice(0, 15))) *
      10 ** (Math.max(0, a.length - 15) - Math.max(0, b.length - 15))
    );
  }
  function formatted(q, digits = 2, percent = false) {
    if (!Number.isInteger(digits) || digits < 0 || digits > 16) throw Error("Invalid decimal places");
    const scale = 10n ** BigInt(digits),
      v = (q.n * (percent ? 100n : 1n) * scale * 2n + q.d) / (2n * q.d);
    const parts = digits
      ? (v / scale).toString() + "." + (v % scale).toString().padStart(digits, "0")
      : String(v);
    return parts + (percent ? "%" : "");
  }
  // Never print 100.00% for a loss that is strictly below 100%.
  // Near a decision threshold, increase precision before using an inequality.
  function pct(q, target = null) {
    if (eq(q, zero)) return "0.00%";
    if (eq(q, one)) return "100.00%";
    const threshold = target === null ? null : Q(BigInt(target), BP);
    for (const digits of [2, 4, 6, 8]) {
      const text = formatted(q, digits, true);
      if (text === formatted(one, digits, true) || text === formatted(zero, digits, true)) continue;
      if (!threshold || eq(q, threshold) || text !== formatted(threshold, digits, true)) return text;
    }
    if (formatted(q, 8, true) === formatted(zero, 8, true)) return "<0.00000001%";
    if (formatted(q, 8, true) === formatted(one, 8, true)) return ">99.99999999%";
    return (lt(q, threshold) ? "<" : ">") + formatted(threshold, 2, true);
  }
  const fmtBps = (n) => (n === null ? null : (n / 100).toFixed(2) + "%");
  function fail(code, en, zh) {
    throw Object.assign(Error(en), { zh, code });
  }
  function check(ok, code, en, zh) {
    if (!ok) fail(code, en, zh);
  }
  function price(raw) {
    const bad = () =>
      fail(
        "precision",
        "Gap analysis needs prices from 10⁻¹² through 10¹² with at most 12 decimal places.",
        "缺口分析需使用 10⁻¹² 至 10¹² 之间的价格，最多 12 位小数。",
      );
    if (typeof raw !== "string" || raw.length > 96) bad();
    const m = /^\+?(\d*)(?:\.(\d*))?(?:e([+-]?\d{1,3}))?$/i.exec(raw);
    if (!m) bad();
    let digits = m[1] + (m[2] || "");
    let power = 12 + Number(m[3] || 0) - (m[2] || "").length;
    digits = digits.replace(/^0+/, "");
    if (!digits) bad();
    while (digits.endsWith("0")) {
      digits = digits.slice(0, -1);
      power++;
    }
    if (power < 0 || power + digits.length > 25) bad();
    const value = BigInt(digits) * 10n ** BigInt(power);
    if (value > SCALE * SCALE) bad();
    return Q(value);
  }
  function bps(text, cap = false) {
    const s = String(text).trim();
    const invalid = () =>
      fail(
        "percent",
        cap ? "Use 0–99 percent in steps of 0.01." : "Use a threshold from 0.01 to 100 percent.",
        cap ? "单日波动上限须为 0–99%，最多两位小数。" : "回撤阈值须为 0.01–100%，最多两位小数。",
      );
    if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(s)) invalid();
    const [a, b = ""] = s.split(".");
    const value = Number(a) * 100 + Number(b.padEnd(2, "0"));
    if (cap ? value > MAX_CAP : value < 1 || value > 10000) invalid();
    return value;
  }
  function validDate(x) {
    if (typeof x !== "string" || !/^\d{4}-\d\d-\d\d$/.test(x) || x < "0001-01-01") return false;
    const value = new Date(x + "T00:00:00Z");
    return Number.isFinite(+value) && value.toISOString().slice(0, 10) === x;
  }
  function size(input) {
    check(
      typeof input === "string" &&
        input.length <= MAX_BYTES &&
        new TextEncoder().encode(input).length <= MAX_BYTES,
      "size",
      "Use a UTF-8 file up to 5 MB.",
      "请使用不超过 5 MB 的 UTF-8 文件。",
    );
  }
  function ordered(values) {
    return Array.isArray(values) && values.every((d, i) => validDate(d) && (!i || values[i - 1] < d));
  }
  function document(raw) {
    const bad = () =>
      fail(
        "plan",
        "Use a Session Lens v1 plan with distinct fields.",
        "请使用字段不重复的 Session Lens v1 日期计划。",
      );
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      bad();
    }
    // A v1 plan has one flat object with six keys and two arrays of strings.
    let members = 0;
    for (const m of raw.matchAll(/"(?:[^"\\]|\\.)*"\s*:?/g)) {
      if (m[0].endsWith(":") && ++members > 6) bad();
    }
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      Object.keys(value).length !== 6 ||
      members !== 6 ||
      value.schema !== planSchema
    )
      bad();
    const { start, end, expected, observed, window } = value;
    if (
      !validDate(start) ||
      !validDate(end) ||
      start > end ||
      !Number.isInteger(window) ||
      window < 2 ||
      window > 1000000 ||
      !ordered(expected) ||
      !ordered(observed) ||
      [expected, observed].some((v) => v.length && (v[0] < start || v.at(-1) > end))
    )
      bad();
    return value;
  }
  function readPlan(source, dates, lookback) {
    size(source);
    const raw = source.trim();
    const json = raw.startsWith("{");
    if (json) {
      const plan = document(raw);
      check(
        lookback === undefined || lookback === plan.window,
        "window",
        "The window differs from the saved plan.",
        "窗口长度与已有日期计划不一致。",
      );
      const selected = dates.filter((d) => d >= plan.start && d <= plan.end);
      check(
        selected.length === plan.observed.length && selected.every((d, i) => d === plan.observed[i]),
        "stale",
        "These CSV dates no longer match the plan. Rebuild it from the same extract.",
        "CSV 日期和计划不符，请用这份价格表重新生成计划。",
      );
      return plan;
    }
    const window = lookback === undefined ? 2 : lookback;
    let rows;
    try {
      rows = H.readTable(raw, ",", MAX_ROWS + 1);
    } catch {
      rows = [];
    }
    const [head, ...rest] = rows,
      expected = rest.map((r) => r[0].trim());
    check(
      head?.length === 1 &&
        head[0].trim().toLowerCase() === "date" &&
        ordered(expected) &&
        expected.length >= 2,
      "dates",
      "Use a Session Lens plan or an ascending one-column CSV headed date.",
      "请用 Session Lens 日期计划，或仅含 date 一列且日期严格递增的 CSV。",
    );
    check(
      Number.isInteger(window) && window >= 2 && window <= 1000000,
      "window",
      "Use a window of 2–1,000,000 sessions.",
      "回看窗口须为 2–1,000,000 个交易日。",
    );
    const start = expected[0],
      end = expected.at(-1);
    return {
      schema: planSchema,
      start,
      end,
      window,
      expected,
      observed: dates.filter((d) => d >= start && d <= end),
    };
  }
  function coverage(rows, window) {
    let consecutive = 0,
      eligible = 0,
      historyOnly = 0,
      targetOnly = 0,
      both = 0;
    for (const [i, r] of rows.entries()) {
      if (i >= window) {
        const history = consecutive < window;
        if (!r.close && history) both++;
        else if (!r.close) targetOnly++;
        else if (history) historyOnly++;
        else eligible++;
      }
      consecutive = r.close ? consecutive + 1 : 0;
    }
    return {
      window,
      planned: Math.max(0, rows.length - window),
      eligible,
      targetOnly,
      historyOnly,
      both,
    };
  }
  function prepare(csv, schedule, lookback) {
    size(csv);
    let fields;
    try {
      fields = H.priceFields(csv, MAX_ROWS);
    } catch {
      fail(
        "csv",
        "Use a valid price CSV with unique Date and Close or Adj Close columns, up to 16,000 rows.",
        "请提供最多 16,000 行的有效价格表，日期不能重复，使用 Date 和 Close 或 Adj Close 列。",
      );
    }
    check(
      fields.length <= MAX_ROWS && fields.every((r) => validDate(r.date)),
      "rows",
      "Use at most 16,000 dated prices.",
      "请使用有效日期，价格最多 16,000 行。",
    );
    const dates = fields.map((r) => r.date);
    const plan = readPlan(schedule, dates, lookback);
    check(
      plan.expected.length >= 2 && plan.expected.length <= MAX_ROWS,
      "expected",
      "Choose 2–16,000 expected sessions.",
      "请选择 2–16,000 个应有交易日。",
    );
    const byDate = new Map(fields.map((r) => [r.date, r]));
    const rows = [],
      gaps = [],
      known = [];
    let gap = null,
      missing = 0,
      longest = 0;
    for (const [i, date] of plan.expected.entries()) {
      const entry = byDate.get(date);
      if (!entry) {
        if (!gap) {
          gap = { index: gaps.length, start: i, end: i };
          gaps.push(gap);
        }
        gap.end = i;
        missing++;
        longest = Math.max(longest, gap.end - gap.start + 1);
      } else {
        gap = null;
        known.push(i);
      }
      rows.push({ date, close: entry ? price(entry.raw) : null, gap: gap?.index ?? null });
    }
    check(
      known.length,
      "empty",
      "At least one scheduled close must be observed.",
      "应有交易日中至少需要一个已知价格。",
    );
    check(
      longest <= MAX_GAP,
      "gap",
      "Use an interval with at most 96 consecutive missing sessions.",
      "请选择连续缺失不超过 96 个交易日的区间。",
    );
    const skipOutside = fields.length - plan.observed.length;
    const unexpected = plan.observed.length - known.length;
    const folds = coverage(rows, plan.window);
    const observed = episode(rows.map((r) => r.close));
    return { plan, rows, gaps, known, missing, longest, skipOutside, unexpected, folds, observed };
  }
  function episode(values) {
    let hi = -1,
      peak = null,
      trough = null,
      ratio = one;
    for (const [i, value] of values.entries()) {
      if (!value) continue;
      if (hi === -1 || !lt(value, values[hi])) hi = i;
      else {
        const r = div(value, values[hi]);
        if (lt(r, ratio)) {
          ratio = r;
          peak = hi;
          trough = i;
        }
      }
    }
    return { loss: complement(ratio), peak, trough };
  }

  function powers(cap, n) {
    const down = [one],
      up = [one],
      low = Q(BP - BigInt(cap), BP),
      high = Q(BP + BigInt(cap), BP);
    for (let i = 1; i <= n; i++) {
      down.push(mul(down[i - 1], low));
      up.push(mul(up[i - 1], high));
    }
    return { down, up };
  }
  function violation(input, p) {
    const { known, rows } = input;
    for (let j = 1; j < known.length; j++) {
      const a = known[j - 1],
        b = known[j],
        left = rows[a].close,
        right = rows[b].close;
      if (lt(right, mul(left, p.down[b - a]))) return { a, b, direction: "down" };
      if (lt(mul(left, p.up[b - a]), right)) return { a, b, direction: "up" };
    }
    return null;
  }
  // Intersect reachability from the two nearest fixed observations.
  // At an open end only the side with an anchor contributes.
  function intervals(input, p) {
    const { rows, gaps } = input;
    const low = rows.map((r) => r.close),
      high = low.slice();
    for (const gap of gaps) {
      const a = gap.start - 1,
        b = gap.end + 1;
      for (let i = gap.start; i <= gap.end; i++) {
        if (a >= 0) {
          low[i] = mul(rows[a].close, p.down[i - a]);
          high[i] = mul(rows[a].close, p.up[i - a]);
        }
        if (b < rows.length) {
          const floor = div(rows[b].close, p.up[b - i]);
          const ceil = div(rows[b].close, p.down[b - i]);
          low[i] = a < 0 ? floor : max(low[i], floor);
          high[i] = a < 0 ? ceil : min(high[i], ceil);
        }
      }
    }
    return { low, high };
  }
  // For i < j, the smallest possible trough/peak ratio is
  // max(low[j]/high[i], down^(j-i)). Taking unrelated pointwise
  // extremes would allow a physically impossible one-session jump.
  function worst(input, bands, p, skip = null) {
    const { low, high } = bands;
    let next = 0,
      highest = -1,
      ratio = one,
      peak = null,
      trough = null;
    function consider(i, j, r) {
      if (lt(r, ratio) || (eq(r, ratio) && j === trough && i > peak)) {
        ratio = r;
        peak = i;
        trough = j;
      }
    }
    for (let j = 1; j < high.length; j++) {
      if (skip && j >= skip.start && j <= skip.end) continue;
      // high[i] / down^i and low[j] / down^j are nondecreasing.
      // A measured anchor between indices makes the drop constraint redundant.
      while (next < j) {
        if (skip && next === skip.start) {
          next = skip.end + 1;
          continue;
        }
        const sameGap = input.rows[j].gap !== null && input.rows[j].gap === input.rows[next].gap;
        if (sameGap && lt(low[j], mul(high[next], p.down[j - next]))) break;
        if (highest < 0 || !lt(high[next], high[highest])) highest = next;
        next++;
      }
      // Left of the boundary use the highest peak. To its right,
      // the earliest peak leaves the greatest number of downward steps.
      if (highest >= 0) consider(highest, j, div(low[j], high[highest]));
      if (next < j) consider(next, j, p.down[j - next]);
    }
    return { loss: complement(ratio), peak, trough };
  }
  function pairRange(input, bands, p, i, j) {
    if (!Number.isInteger(i) || !Number.isInteger(j) || i < 0 || i >= j || j >= input.rows.length)
      throw Error("Invalid date pair");
    const { low, high } = bands;
    let minRatio = div(low[j], high[i]),
      maxRatio = div(high[j], low[i]);
    if (input.rows[j].gap !== null && input.rows[j].gap === input.rows[i].gap) {
      minRatio = max(minRatio, p.down[j - i]);
      maxRatio = min(maxRatio, p.up[j - i]);
    }
    return { minRatio, maxRatio };
  }
  // A monotone completion in each gap realizes the observed maximum
  // drawdown. Before the first observation use that same first value.
  function calmPath(input, bands) {
    let previous = input.rows[input.known[0]].close;
    return input.rows.map((r, i) => {
      previous = r.close || clamp(previous, bands.low[i], bands.high[i]);
      return previous;
    });
  }
  function adversePath(input, bands, p, calm, extreme) {
    const result = calm.slice(),
      { peak, trough } = extreme;
    if (peak === null) return result;
    const touched = new Set([input.rows[peak].gap, input.rows[trough].gap]);
    // Only change missing runs that contain one of the two extremal dates.
    // Each other run keeps the monotone completion.
    for (const gap of input.gaps) {
      if (!touched.has(gap.index)) continue;
      for (let i = gap.start; i <= gap.end; i++) {
        if (i <= peak) result[i] = bands.high[i];
        else if (i === gap.start) result[i] = bands.low[i];
        else result[i] = max(bands.low[i], mul(result[i - 1], p.down[1]));
      }
    }
    return result;
  }
  function validatePath(input, p, path, expected) {
    for (const [i, v] of path.entries()) {
      if (v.n <= 0n || v.d <= 0n || (input.rows[i].close && !eq(v, input.rows[i].close)))
        throw Error("Anchor check failed");
      if (i && (lt(v, mul(path[i - 1], p.down[1])) || lt(mul(path[i - 1], p.up[1]), v)))
        throw Error("Step check failed");
    }
    if (!eq(episode(path).loss, expected)) throw Error("Drawdown check failed");
  }
  const canReach = (loss, target) => !lt(loss, Q(BigInt(target), BP));
  function verifyBps(n, cap) {
    if (!Number.isInteger(n) || n < (cap ? 0 : 1) || n > (cap ? MAX_CAP : 10000))
      fail("bps", "A percentage is outside the supported range.", "百分比超出取值范围。");
  }
  function scenario(input, cap = null, target = 2500) {
    verifyBps(target, false);
    const { observed, missing } = input;
    const proven = canReach(observed.loss, target);
    if (cap === null) {
      const open = !!missing;
      return {
        cap,
        target,
        issue: null,
        minimum: observed,
        maximum: open ? null : observed,
        status: proven ? "observed" : open && target < 10000 ? "possible" : "ruled-out",
        open,
        paths: null,
        bands: null,
      };
    }
    verifyBps(cap, true);
    const p = powers(cap, input.longest + 1);
    const issue = violation(input, p);
    if (issue)
      return {
        cap,
        target,
        issue,
        minimum: null,
        maximum: null,
        status: "inconsistent",
        open: false,
        paths: null,
        bands: null,
      };
    const bands = intervals(input, p);
    const maximum = worst(input, bands, p);
    const calm = calmPath(input, bands);
    const adverse = adversePath(input, bands, p, calm, maximum);
    validatePath(input, p, calm, observed.loss);
    validatePath(input, p, adverse, maximum.loss);
    return {
      cap,
      target,
      issue: null,
      minimum: observed,
      maximum,
      open: false,
      status: proven ? "observed" : canReach(maximum.loss, target) ? "possible" : "ruled-out",
      paths: { calm, adverse },
      bands,
    };
  }
  function firstTrue(check, lo = 0) {
    let hi = MAX_CAP + 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (check(mid)) hi = mid;
      else lo = mid + 1;
    }
    return lo === MAX_CAP + 1 ? null : lo;
  }
  function cutoffs(input, target = 2500) {
    verifyBps(target, false);
    const powersFor = (n) => powers(n, input.longest + 1);
    const fits = firstTrue((cap) => !violation(input, powersFor(cap)));
    if (fits === null || target === 10000) return { fits, allows: null };
    if (canReach(input.observed.loss, target)) return { fits, allows: fits };
    if (!input.missing) return { fits, allows: null };
    const allows = firstTrue((cap) => {
      const p = powersFor(cap);
      return canReach(worst(input, intervals(input, p), p).loss, target);
    }, fits);
    return { fits, allows };
  }
  function counts(input, result, limits = cutoffs(input, result.target)) {
    const { observed, missing, known, rows, gaps, longest, unexpected, skipOutside, folds } = input;
    const { minimum, maximum, cap, target, status, open } = result;
    return {
      schema: "close-price-lab/bounds-v1",
      expected: rows.length,
      measured: known.length,
      missing,
      gaps: gaps.length,
      longest,
      unexpected,
      outside: skipOutside,
      folds: { ...folds },
      capBps: cap,
      targetBps: target,
      status,
      observedLoss: fraction(observed.loss),
      minimumLoss: minimum ? fraction(minimum.loss) : null,
      maximumLoss: maximum ? fraction(maximum.loss) : null,
      unattainedSupremum: open ? "1/1" : null,
      firstFeasibleBps: limits.fits,
      firstTargetBps: limits.allows,
    };
  }
  function proof(input, result, limits) {
    const { rows } = input;
    function episodeDates(x) {
      return x && x.peak !== null ? { peak: rows[x.peak].date, trough: rows[x.trough].date } : null;
    }
    const serialize = (x) => (x ? fraction(scaleDown(x)) : null);
    const { issue, paths, bands } = result;
    return {
      schema: "close-price-lab/scenarios-v1",
      summary: counts(input, result, limits),
      observedEpisode: episodeDates(input.observed),
      maxEpisode: episodeDates(result.maximum),
      inconsistency: issue
        ? { from: rows[issue.a].date, to: rows[issue.b].date, direction: issue.direction }
        : null,
      priceUnits: "rational",
      syntheticFields: ["low", "high", "minimumPath", "maximumPath"],
      rows: rows.map((r, i) => ({
        date: r.date,
        observed: serialize(r.close),
        low: serialize(bands?.low[i]),
        high: serialize(bands?.high[i]),
        minimumPath: serialize(paths?.calm[i]),
        maximumPath: serialize(paths?.adverse[i]),
      })),
    };
  }
  function holdingRange(input, result, i, j) {
    if (!result.bands)
      fail(
        "unavailable",
        "Choose a feasible step limit first.",
        "请先设置与现有价格一致的波动上限。",
      );
    const data = pairRange(input, result.bands, powers(result.cap, input.longest + 1), i, j);
    return { minimumRatio: fraction(data.minRatio), maximumRatio: fraction(data.maxRatio) };
  }
  // Inspect a single missing date without filling the series. Partition its
  // reachable closes by the answer after that ONE value becomes known.
  function inspect(input, result, index) {
    check(
      result.bands,
      "unavailable",
      "Choose a compatible daily limit first.",
      "请先设置与已知价格相容的波动上限。",
    );
    check(
      Number.isInteger(index) && index >= 0 && index < input.rows.length && !input.rows[index].close,
      "inspect",
      "Choose a missing expected date.",
      "请选择一个缺少收盘价的应有交易日。",
    );
    const { low, high } = result.bands,
      L = low[index],
      U = high[index];
    const full = (status) => ({
      index,
      parts: [{ from: L, to: U, includeFrom: true, includeTo: true, status }],
    });
    if (result.status !== "possible") return full(result.status);
    const gap = input.gaps[input.rows[index].gap],
      p = powers(result.cap, input.longest + 1);
    const ratio = Q(BP - BigInt(result.target), BP);
    const known = [],
      potential = [];
    function add(collection, left, right) {
      const a = max(L, left),
        b = min(U, right);
      if (!lt(b, a)) collection.push([a, b]);
    }
    let earlier = null,
      later = null,
      earlierKnown = null,
      laterKnown = null;
    for (let i = 0; i < gap.start; i++) {
      earlier = earlier ? max(earlier, high[i]) : high[i];
      const close = input.rows[i].close;
      if (close) earlierKnown = earlierKnown ? max(earlierKnown, close) : close;
    }
    for (let j = gap.end + 1; j < input.rows.length; j++) {
      later = later ? min(later, low[j]) : low[j];
      const close = input.rows[j].close;
      if (close) laterKnown = laterKnown ? min(laterKnown, close) : close;
    }
    // A new fixed price can prove the threshold either as a trough or a peak.
    if (earlierKnown) add(known, L, mul(earlierKnown, ratio));
    if (laterKnown) add(known, div(laterKnown, ratio), U);
    // All dates outside this run retain their original feasible intervals.
    const other = worst(input, result.bands, p, gap);
    if (canReach(other.loss, result.target)) add(potential, L, U);
    else {
      const alpha = [],
        beta = [];
      for (let k = gap.start; k <= gap.end; k++) {
        const a = k < index ? div(one, p.up[index - k]) : p.down[k - index];
        const b = k < index ? div(one, p.down[index - k]) : p.up[k - index];
        alpha.push(a);
        beta.push(b);
        // After a price x is fixed here, the interval at k becomes
        // [max(low[k], a*x), min(high[k], b*x)].
        if (earlier && !lt(mul(ratio, earlier), low[k]))
          add(potential, L, div(mul(ratio, earlier), a));
        if (later && !lt(mul(ratio, high[k]), later)) add(potential, div(later, mul(ratio, b)), U);
      }
      for (let i = gap.start; i < gap.end; i++)
        for (let j = i + 1; j <= gap.end; j++) {
          if (lt(ratio, p.down[j - i]) || lt(mul(ratio, high[i]), low[j])) continue;
          const a = alpha[j - gap.start],
            b = beta[i - gap.start];
          if (lt(mul(ratio, b), a)) continue;
          add(potential, div(low[j], mul(ratio, b)), div(mul(ratio, high[i]), a));
        }
    }
    const order = (a, b) => (lt(a, b) ? -1 : lt(b, a) ? 1 : 0);
    function union(intervals) {
      const out = [];
      for (const [a, b] of intervals.sort((x, y) => order(x[0], y[0]))) {
        const last = out.at(-1);
        if (!last || lt(last[1], a)) out.push([a, b]);
        else last[1] = max(last[1], b);
      }
      return out;
    }
    const certain = union(known),
      possible = union(potential);
    const cuts = [L, U, ...certain.flat(), ...possible.flat()]
      .sort(order)
      .filter((v, i, all) => !i || !eq(v, all[i - 1]));
    const parts = [];
    function cursor(ranges) {
      let next = 0;
      return (x, y) => {
        while (next < ranges.length && lt(ranges[next][1], y)) next++;
        return next < ranges.length && !lt(x, ranges[next][0]);
      };
    }
    const confirmed = cursor(certain),
      attainable = cursor(possible);
    function piece(from, to, closed) {
      const yes = confirmed(from, to),
        maybe = attainable(from, to);
      if (yes && !maybe) throw Error("Inspection coverage check failed");
      const status = yes ? "observed" : maybe ? "possible" : "ruled-out";
      const previous = parts.at(-1);
      if (previous?.status === status) {
        previous.to = to;
        previous.includeTo = closed;
      } else parts.push({ from, to, includeFrom: closed, includeTo: closed, status });
    }
    // Test each endpoint separately so exact ties are never rounded away.
    for (const [i, q] of cuts.entries()) {
      if (i) piece(cuts[i - 1], q, false);
      piece(q, q, true);
    }
    return { index, parts };
  }
  function probePart(inspection, raw) {
    const q = price(String(raw).trim());
    for (const p of inspection.parts) {
      if (
        (lt(p.from, q) || (p.includeFrom && eq(q, p.from))) &&
        (lt(q, p.to) || (p.includeTo && eq(q, p.to)))
      )
        return p;
    }
    return null;
  }
  function probe(inspection, raw) {
    return probePart(inspection, raw)?.status ?? "inconsistent";
  }
  function inspectionReport(input, result, inspection) {
    return {
      schema: "close-price-lab/inspection-v1",
      date: input.rows[inspection.index].date,
      capBps: result.cap,
      targetBps: result.target,
      parts: inspection.parts.map(({ from, to, ...fields }) => ({
        from: fraction(scaleDown(from)),
        to: fraction(scaleDown(to)),
        ...fields,
      })),
    };
  }
  return {
    inspect,
    probe,
    probePart,
    inspectionReport,
    MAX_CAP,
    MAX_GAP,
    MAX_ROWS,
    MAX_BYTES,
    planSchema,
    prepare,
    scenario,
    cutoffs,
    counts,
    proof,
    holdingRange,
    pct,
    bps,
    fmtBps,
    fraction,
    formatted,
    chartValue,
    scaleDown,
    episode,
  };
}
if (typeof module === "object" && module.exports)
  module.exports = createBounds(require("./history.js"));
