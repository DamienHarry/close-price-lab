#!/usr/bin/env python3
"""Independently check an exported drawdown proof using exact fractions."""

import argparse
import csv
import json
import re
import sys
from datetime import date
from fractions import Fraction as F
from io import StringIO
from pathlib import Path

MAX_FILE = 5_000_000
MAX_PROOF = 96 * 1024 * 1024
MAX_ROWS = 16_000
MAX_CAP = 9900
MAX_GAP = 96
FIELDS = ["low", "high", "minimumPath", "maximumPath"]


class Invalid(ValueError):
    """A check failed. Messages contain no input values."""


def need(condition, message):
    if not condition:
        raise Invalid(message)


def integer(n, low, high):
    need(type(n) is int and low <= n <= high, "integer outside model limits")
    return n


def unique(pairs):
    out = dict(pairs)
    need(len(out) == len(pairs), "duplicate JSON member")
    return out


def read(path, limit=MAX_FILE):
    need(path.is_file(), "input is not a file")
    with path.open("rb") as file:
        data = file.read(limit + 1)
    need(len(data) <= limit, "input exceeds size limit")
    return data.decode("utf-8-sig")


def day(s):
    need(
        type(s) is str and len(s) == 10 and date.fromisoformat(s).isoformat() == s,
        "invalid session date",
    )
    return s


def value(s, price=True):
    need(
        isinstance(s, str)
        and re.fullmatch(r"(?:0|[1-9][0-9]{0,1199})/[1-9][0-9]{0,1199}", s),
        "invalid rational",
    )
    result = F(s)
    need(
        result > 0 if price else 0 <= result < 1,
        "nonpositive price or invalid drawdown",
    )
    return result


def limits(cap):
    rate = F(cap, 10000)
    return 1 - rate, 1 + rate


def intervals(observed, cap):
    """Propagate allowed intervals in both directions. None means impossible."""
    down, up = limits(cap)
    lo, hi = observed.copy(), observed.copy()
    for i in range(1, len(observed)):
        if lo[i - 1] is None:
            continue
        a, b = lo[i - 1] * down, hi[i - 1] * up
        if observed[i] is None:
            lo[i], hi[i] = a, b
        elif not a <= observed[i] <= b:
            return None
    for i in range(len(observed) - 2, -1, -1):
        if observed[i] is not None:
            continue
        a, b = lo[i + 1] / up, hi[i + 1] / down
        lo[i] = a if lo[i] is None else max(lo[i], a)
        hi[i] = b if hi[i] is None else min(hi[i], b)
        need(lo[i] <= hi[i], "empty price interval")
    return lo, hi


def possible(bands, cap, loss, longest, strict=False):
    """Test for a drawdown at least 'loss', or strictly greater.

    A crossing needs enough downward steps AND endpoints far enough apart.
    Past the longest gap an anchor separates the endpoints, so the endpoint
    inequality implies the step condition. This caps exponent growth.
    """
    if bands is None:
        return False
    low, high = bands
    limit = 1 - loss
    down = limits(cap)[0]

    def ok(ratio):
        return ratio < limit if strict else ratio <= limit

    age, factor = 1, down
    while age < longest and not ok(factor):
        age += 1
        factor *= down
    peak = F(0)
    for j in range(age, len(low)):
        peak = max(peak, high[j - age])
        if ok(low[j] / peak):
            return True
    return False


def depth(values):
    peak = F(0)
    worst = F(0)
    for v in values:
        if v is not None:
            peak = max(peak, v)
            worst = max(worst, 1 - v / peak)
    return worst


def check_episode(event, dates, path, loss):
    if loss == 0:
        need(event is None, "an episode was claimed for a flat result")
        return
    need(
        isinstance(event, dict) and set(event) == {"peak", "trough"}, "missing episode"
    )
    a, b = (dates.index(event[k]) for k in ("peak", "trough"))
    need(
        a < b and path[a] and path[b] and 1 - path[b] / path[a] == loss,
        "incorrect episode",
    )


def check_counts(observed, summary):
    f = summary["folds"]
    window = integer(f["window"], 2, 1_000_000)
    last_gap = -1
    gaps = run = longest = 0
    actual = {
        "window": window,
        "planned": max(0, len(observed) - window),
        "eligible": 0,
        "targetOnly": 0,
        "historyOnly": 0,
        "both": 0,
    }
    for i, v in enumerate(observed):
        if i >= window:
            missed = last_gap >= i - window
            if v is None:
                actual["both" if missed else "targetOnly"] += 1
            else:
                actual["historyOnly" if missed else "eligible"] += 1
        if v is not None:
            run = 0
            continue
        last_gap = i
        gaps += int(run == 0)
        run += 1
        longest = max(longest, run)
    need(
        longest <= MAX_GAP and actual == f and all(type(n) is int for n in f.values()),
        "wrong coverage",
    )
    missing = observed.count(None)
    for name, v in [
        ("expected", len(observed)),
        ("measured", len(observed) - missing),
        ("missing", missing),
        ("gaps", gaps),
        ("longest", longest),
    ]:
        need(
            type(summary[name]) is int and summary[name] == v,
            "wrong number of sessions or gaps",
        )
    for name in ("unexpected", "outside"):
        integer(summary[name], 0, MAX_ROWS)
    need(
        summary["measured"] + summary["unexpected"] + summary["outside"] <= MAX_ROWS,
        "too many source rows",
    )
    return longest


def verify(proof):
    need(
        proof["schema"] == "close-price-lab/scenarios-v1"
        and proof["priceUnits"] == "rational"
        and proof["syntheticFields"] == FIELDS
        and proof["inconsistency"] is None,
        "wrong proof format",
    )
    need(
        set(proof)
        == {
            "schema",
            "summary",
            "observedEpisode",
            "maxEpisode",
            "inconsistency",
            "priceUnits",
            "syntheticFields",
            "rows",
        },
        "unexpected proof fields",
    )
    summary = proof["summary"]
    need(
        set(summary)
        == {
            "schema",
            "expected",
            "measured",
            "missing",
            "gaps",
            "longest",
            "unexpected",
            "outside",
            "folds",
            "capBps",
            "targetBps",
            "status",
            "observedLoss",
            "minimumLoss",
            "maximumLoss",
            "unattainedSupremum",
            "firstFeasibleBps",
            "firstTargetBps",
        },
        "unexpected summary fields",
    )
    need(
        summary["schema"] == "close-price-lab/bounds-v1"
        and summary["unattainedSupremum"] is None,
        "wrong summary format",
    )
    cap = integer(summary["capBps"], 0, MAX_CAP)
    target = F(integer(summary["targetBps"], 1, 10000), 10000)
    rows = proof["rows"]
    need(type(rows) is list and 2 <= len(rows) <= MAX_ROWS, "invalid row count")
    need(
        all(
            isinstance(r, dict) and set(r) == {"date", "observed", *FIELDS}
            for r in rows
        ),
        "unexpected row fields",
    )
    dates = [day(r["date"]) for r in rows]
    need(dates == sorted(set(dates)), "dates out of order")
    observed = [None if r["observed"] is None else value(r["observed"]) for r in rows]
    need(
        any(observed)
        and all(10**12 % x.denominator == 0 and x <= 10**12 for x in observed if x),
        "invalid measured closes",
    )
    longest = check_counts(observed, summary)
    computed = intervals(observed, cap)
    need(computed is not None, "cap contradicts observed prices")
    low, high = computed
    for i, r in enumerate(rows):
        need(
            value(r["low"]) == low[i] and value(r["high"]) == high[i],
            "wrong endpoint interval",
        )
    lower = depth(observed)
    upper = value(summary["maximumLoss"], False)
    need(
        value(summary["observedLoss"], False)
        == value(summary["minimumLoss"], False)
        == lower
        <= upper,
        "incorrect lower bound",
    )
    check_episode(proof["observedEpisode"], dates, observed, lower)
    down, up = limits(cap)
    for field, wanted in [("minimumPath", lower), ("maximumPath", upper)]:
        path = [value(r[field]) for r in rows]
        need(
            all(low[i] <= v <= high[i] for i, v in enumerate(path)),
            "path leaves its interval or changes observed data",
        )
        need(
            all(x * down <= y <= x * up for x, y in zip(path, path[1:])),
            "daily step outside cap",
        )
        need(depth(path) == wanted, "path does not realize its bound")
        if field == "maximumPath":
            check_episode(proof["maxEpisode"], dates, path, upper)
    need(
        not possible(computed, cap, upper, longest, strict=True),
        "a larger drawdown is feasible",
    )
    status = (
        "observed"
        if lower >= target
        else "possible"
        if upper >= target
        else "ruled-out"
    )
    need(summary["status"] == status, "incorrect threshold decision")

    def test(c, include_target):
        bands = intervals(observed, c)
        return (
            possible(bands, c, target, longest) if include_target else bands is not None
        )

    for key, include in (("firstFeasibleBps", False), ("firstTargetBps", True)):
        boundary = summary[key]
        if boundary is None:
            need(not test(MAX_CAP, include), "missing cutoff")
        else:
            c = integer(boundary, 0, MAX_CAP)
            need(
                test(c, include) and (not c or not test(c - 1, include)),
                "incorrect cutoff",
            )
    return dates, observed


def originals(
    proof, dates, observed, csv_text, plan_text, *, dates_only=False, window=2
):
    """Optional comparison with a local price CSV and either calendar format."""
    contents = iter(csv.reader(StringIO(csv_text.strip(), newline=""), strict=True))
    head = next(contents)
    names = [re.sub(r"[\s_]", "", s.lower()) for s in head]
    names = ["adjclose" if k == "adjustedclose" else k for k in names]
    need(
        names.count("date") == 1
        and max(names.count("adjclose"), names.count("close")) == 1,
        "ambiguous column names",
    )
    di = names.index("date")
    pi = names.index("adjclose") if "adjclose" in names else names.index("close")
    prices = {}
    for row in contents:
        need(
            len(row) == len(head) and len(prices) < MAX_ROWS, "inconsistent source CSV"
        )
        d, c = day(row[di].strip()), row[pi].strip()
        need(
            d not in prices
            and len(c) <= 96
            and re.fullmatch(
                r"[+]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[Ee][+-]?[0-9]{1,3})?", c
            ),
            "invalid price or duplicate day",
        )
        prices[d] = F(c)
        need(prices[d] > 0, "price must be positive")
    if dates_only:
        rows = iter(csv.reader(StringIO(plan_text.strip(), newline=""), strict=True))
        head = next(rows)
        need(
            len(head) == 1 and head[0].strip().lower() == "date", "invalid date header"
        )
        sessions = []
        for row in rows:
            need(len(row) == 1 and len(sessions) < MAX_ROWS, "invalid date column")
            sessions.append(day(row[0].strip()))
        need(sessions == dates, "changed calendar dates")
        plan = {
            "schema": "session-lens.plan.v1",
            "window": window,
            "expected": dates,
            "start": dates[0],
            "end": dates[-1],
            "observed": sorted(d for d in prices if dates[0] <= d <= dates[-1]),
        }
    else:
        plan = json.loads(plan_text, object_pairs_hook=unique)
    need(
        set(plan) == {"schema", "window", "start", "end", "expected", "observed"}
        and plan["schema"] == "session-lens.plan.v1",
        "invalid date plan",
    )
    start, end = day(plan["start"]), day(plan["end"])
    actual = sorted(k for k in prices if start <= k <= end)
    need(
        plan["expected"] == dates
        and start <= dates[0] <= dates[-1] <= end
        and plan["observed"] == actual,
        "changed dates",
    )
    s = proof["summary"]
    need(
        integer(plan["window"], 2, 1000000) == s["folds"]["window"],
        "different lookback window",
    )
    need(
        len(prices) - len(actual) == s["outside"]
        and len(actual) - s["measured"] == s["unexpected"],
        "wrong ignored-row counts",
    )
    need(observed == [prices.get(d) for d in dates], "changed source price")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("proof", type=Path)
    parser.add_argument("--prices", type=Path)
    calendar = parser.add_mutually_exclusive_group()
    calendar.add_argument("--plan", type=Path)
    calendar.add_argument("--dates", type=Path)
    parser.add_argument("--window", type=int)
    args = parser.parse_args()
    if bool(args.prices) != bool(args.plan or args.dates):
        parser.error("Supply --prices with either --plan or --dates, or none of them.")
    if args.window is not None and not args.dates:
        parser.error("--window applies only to --dates.")
    try:
        proof = json.loads(read(args.proof, MAX_PROOF), object_pairs_hook=unique)
        dates, values = verify(proof)
        if args.prices:
            originals(
                proof,
                dates,
                values,
                read(args.prices),
                read(args.plan or args.dates),
                dates_only=bool(args.dates),
                window=args.window if args.window is not None else 2,
            )
    except Invalid as error:
        print("Rejected proof ·", error, file=sys.stderr)
        return 1
    except (
        OSError,
        TypeError,
        ValueError,
        KeyError,
        IndexError,
        AttributeError,
        RecursionError,
        StopIteration,
        csv.Error,
        ArithmeticError,
    ):
        print("Cannot verify. Check file contents and paths.", file=sys.stderr)
        return 2
    print("Verified both drawdown bounds, paths, thresholds and lookback coverage.")
    print(
        "Checked against the supplied CSV and calendar."
        if args.prices
        else "Uses embedded observations. Ignored-row counts need the source check."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
