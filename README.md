# Close Price Lab

Explore daily closing prices from a CSV. See drawdown, moving averages and a historical range for a chosen holding period. 导入日收盘价 CSV，计算累计涨跌、最大回撤、均线及持有期历史收益分布。

[Open the live app](https://damienharry.github.io/close-price-lab/)

## Try it

Download [index.html](./index.html) and open it in a modern browser. The application runs entirely on your device, with no install, account, API key, or build step.

## Input and calculations

Paste a CSV with `Date,Close` or `Date,Adj Close`. Dates use YYYY-MM-DD. Rows are sorted, and duplicate dates, missing values and non-positive prices are rejected. Each row represents a session. Missing sessions are not filled. The bundled series is synthetic.

For closes of 100, 80 and 120, total return is 20% and maximum peak-to-trough drawdown is −20%. At a one-session horizon the sample contains returns of −20% and +50%, giving a median of +15%. The chart adds a simple moving average after 20 observations.

Historical percentiles use linear interpolation over overlapping windows. They summarize the supplied history. The tool has no live market feed, fitted forecasting model or forward-probability estimate.

## Contributing

If you find an edge case, open an issue with a small, non-sensitive input, the expected output, and the browser you used. Fixes and accessibility improvements are welcome.

## License

[MIT](./LICENSE).
