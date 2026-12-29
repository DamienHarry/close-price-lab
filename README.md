# Close Price Lab

**A missing close can erase a 25% drawdown from a chart. How much of the loss can you actually rule out?**

[Try the missing close](https://damienharry.github.io/close-price-lab/) · [Find Wednesday’s price](https://damienharry.github.io/close-price-lab/#wednesday) · [中文说明](README.zh-CN.md) · [How the bounds work](docs/method.md)

[![Six closes rise from 100 to 110. A dotted path fills the gap at 104. A second path reaches 77.94 on the missing day, allowing a 25.06% drop.](docs/gap.png)](https://damienharry.github.io/close-price-lab/)

Open [index.html](index.html) locally in a modern browser. Everything runs on your device. The browser and Node CLI share the same calculations. A separate Python program can check both extremes. No package install, market feed or credentials.

## Try it in one minute

1. Leave out December 24. The six fictional closes rise from 100 to 110. They show a **0%** drawdown. The 24th was an early close, so its absence matters. The 25th was a holiday.
2. Suppose the price can move at most ±36% from one session to the next. Two complete paths fit the same six prices. One never falls. The other drops from 104 to about 77.94 and rises to 106. The deepest possible drawdown is **25.06%**.
3. Compare the two buttons in the green panel. A ±35.89% limit rules out a 25% drawdown. At ±35.90% it becomes possible. The exact comparison matters because **24.9959%** and **25.0014%** both round to 25.00%.
4. [Restore the missing 78](https://damienharry.github.io/close-price-lab/#reveal). The period still gains 10%, and the 25% loss is now visible.

The daily limit is a hypothesis. Without a limit, a missing positive close can bring the loss arbitrarily close to 100%. The lab flags limits that contradict known prices.

## Which recovered price would settle it?

[Try Wednesday](https://damienharry.github.io/close-price-lab/#wednesday). Monday and Friday close at 100. Tuesday through Thursday are missing. Assume a ±5% limit. Could there have been a 6% drawdown?

| Wednesday’s close | What follows about a 6% drawdown |
| ---: | --- |
| 94 | Confirmed by Monday → Wednesday |
| 95 | Ruled out for every possible Tuesday and Thursday |
| 100 | Still uncertain. Both outcomes fit |
| 105 | Ruled out |
| 107 | Confirmed by Wednesday → Friday |

The lab partitions the entire range of one missing close. A value you try leaves the original CSV and other gaps untouched. [Inspect the exact five intervals](examples/five-bands.json).

For two missing dates, [compare possible returns](https://damienharry.github.io/close-price-lab/#pair). One close can be as high as 120 and the next as low as 83⅓. Combining those extremes implies a 30.56% loss in one step, violating the ±20% assumption. The true one-step range is −20% to +20%.

## Use your own history

Choose **Use my data**. Paste or drop two UTF-8 files. Custom data opens with the daily limit turned off.

- A [price CSV](examples/missing-early-close.csv) with unique ISO dates and positive decimal prices. Use `Date,Close`. If present, `Adj Close` or `Adjusted Close` takes priority. Keep currency, splits and adjustment basis consistent.
- A [single date column](examples/dates.csv) containing every expected session in ascending order, or a [Session Lens v1 plan](examples/plan.json). Choose actual session dates, including shortened trading days. Do not add exchange holidays.

The gap view accepts 2–16,000 expected sessions, up to 16,000 quoted dates, at least one scheduled observation and at most 96 consecutive missing dates. Use prices from 10⁻¹² through 10¹² with at most 12 effective decimal places. Each input is limited to 5 MB and 1.2 million CSV fields. In-range unexpected quotes and rows outside the interval are counted separately and ignored. A plan must match every in-range CSV date. It cannot attest to prices or validate a calendar.

The [price history view](https://damienharry.github.io/close-price-lab/#history) needs only a CSV. It counts observations, without filling missing days. It shows a 20-row moving average, peak, trough, first recovery, and linearly interpolated percentiles over overlapping returns. Holding periods are 1–252 rows. Equal running highs reset the peak date. The first tied worst trough wins. A missing recovery stays null. This view uses signed returns. The gap view reports drawdown as a positive depth.

## Reproduce from a checkout

Use Node 18+ for the CLI. Python 3.9+ is optional. Both use only standard libraries.

```sh
node bounds.cjs examples/missing-early-close.csv --plan examples/plan.json --cap 36 --target 25 --counts
node bounds.cjs examples/three-missing.csv --dates examples/five-dates.csv --cap 5 --target 6 --inspect 2026-01-07
python verify_bounds.py examples/proof.json --prices examples/missing-early-close.csv --plan examples/plan.json
```

- `--check` exits 0 only when the target is ruled out under the specified assumptions. Exit 1 means the check failed or a requested proof could not be produced under the cap. Exit 2 means invalid input or a file error. Without `--check`, inspect the reported status.
- `--counts` returns a [summary](examples/counts.json) without dates, prices, file names or paths. Ratios and thresholds can still be sensitive. Rates in `Bps` fields count hundredths of a percentage point. Loss fractions are proportions.
- `--proof close-proof.json` writes [exact prices and both complete paths](examples/proof.json) to a **new** private file. A compatible cap is required. Keep it local. Run `python verify_bounds.py close-proof.json` to check the internal claims. Add `--prices prices.csv --dates dates.csv --window 2` or `--prices prices.csv --plan plan.json` to check the source observations and ignored-row counts.
- `--inspect YYYY-MM-DD` produces a separate private JSON report for one missing date. It contains prices and the date. Use it with a compatible cap and without `--counts`, `--check` or `--proof`. `observed` means the proposed close would confirm the target. `possible` leaves both outcomes open. `ruled-out` excludes it.
- `--zh` switches text output to Chinese. `--help` lists all options.

[Session Lens](https://github.com/DamienHarry/session-lens) can generate a date plan from an explicit schedule. [CloseCast](https://github.com/DamienHarry/closecast) uses the same plan to score only intact windows. The sample retains 2 of 5 windows. Neither synthetic path is used as training data. [See the handoff](docs/method.md#calendar-handoff).

## Development

```sh
node --test test.cjs bounds.test.cjs
python -B -m unittest test_verify_bounds.py
node build.cjs --check
```

Edit `src/` and run `node build.cjs` to regenerate the self-contained page and its content security policy. Optional [browser tests](browser_test.py) use Playwright with Chromium, Firefox or WebKit. Set `ENGINE` to select an installed browser. Please use a small synthetic case when reporting an issue. Leave personal price histories out of screenshots and attachments.

[MIT](LICENSE). This is a historical sensitivity check. It gives no estimate of future prices, event probability or investment suitability.
