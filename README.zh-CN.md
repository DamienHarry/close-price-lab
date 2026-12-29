# Close Price Lab 收盘价核对工具

**只少一行收盘价，最大回撤就从 25% 变成了 0%。剩下的数据能排除多大的跌幅？**

[打开示例](https://damienharry.github.io/close-price-lab/#zh) · [试填周三的收盘价](https://damienharry.github.io/close-price-lab/#wednesday-zh) · [English](README.md) · [计算原理](docs/method.md)

[![6 个已知收盘价从 100 升至 110。缺失日一条路径维持在 104，另一条跌至约 77.94。后者的回撤深度为 25.06%。](docs/gap-zh.png)](https://damienharry.github.io/close-price-lab/#zh)

保存 [index.html](index.html)，用现代浏览器打开，点右上角「中文」即可离线使用。无需注册、行情接口或安装依赖。数据始终在本机处理。命令行和网页共用计算代码，还有一份独立的 Python 校验器。

## 用一分钟读懂结果

1. 看「少一行」。示例使用虚构价格。已知的 6 个收盘价从 100 一路涨到 110，回撤为 **0%**。12 月 24 日提前收市，理应有一条记录。25 日休市，无需补值。
2. 假设相邻交易日涨跌幅都不超过 36%。缺失日可以收在 104，整段都没有下跌。也可以先从 104 跌到约 77.94，次日再回到 106。两条路径都符合假设，最深回撤可达 **25.06%**。
3. 对比 ±35.89% 和 ±35.90%。最大回撤分别是 **24.9959%** 和 **25.0014%**，只保留两位小数会把两者都显示成 25.00%。工具用精确值判断能否达到阈值。
4. [补回示例中的 78](https://damienharry.github.io/close-price-lab/#reveal-zh)。期末仍比期初高出 10%，现在能确认中间出现了 25% 回撤。

单日上限是一项假设。若与已知价格冲突，工具会指出矛盾所在的日期。存在缺口且未设单日上限时，正价格条件下的回撤可任意接近 100%，但无法达到 100%。

## 只找回一天的价格，有用吗？

[试试周三这个例子](https://damienharry.github.io/close-price-lab/#wednesday-zh)。周一和周五都收在 100，周二到周四缺失，假设单日涨跌幅不超过 5%。能否确认这周出现了至少 6% 的回撤？

| 周三收盘价 | 能确定的结论 |
| ---: | --- |
| 94 | 可以确认。周一到周三下跌 6% |
| 95 | 可以排除。无论周二和周四如何取值，都达不到 6% |
| 100 | 仍不确定。有的路径能达到，有的达不到 |
| 105 | 可以排除 |
| 107 | 可以确认。周三到周五下跌约 6.54% |

选一个缺失日，工具会给出它的所有可行价格区间。试填不修改原始价格，也不会补上其他缺失日。可以下载[五段区间的精确边界](examples/five-bands.json)。

[再看连续缺两天的例子](https://damienharry.github.io/close-price-lab/#pair-zh)。第一天最高可以收在 120，第二天最低可以收在 83⅓。但若两者连起来，单日跌幅会达到 30.56%，超出 ±20% 的上限。两天之间真正可达到的收益率在 −20% 到 +20% 之间。

## 导入自己的数据

点「导入数据」，分别粘贴或拖入以下两份 UTF-8 文件。自己的数据默认不设单日上限。

- [价格 CSV](examples/missing-early-close.csv) 用 `Date,Close` 两列。日期采用 YYYY-MM-DD，不可重复。价格须为正数。若存在 `Adj Close` 或 `Adjusted Close` 列，优先使用这一列。请统一币种、拆股和复权口径。
- [交易日清单](examples/dates.csv) 只含一列 `date`，按升序列出所有应有交易日，包括提前收市日。也可使用 [Session Lens 日期计划](examples/plan.json)。

缺口分析支持 2 至 16,000 个应有交易日，最多 16,000 条价格，至少一个交易日有已知价格。最长连续缺口为 96 天。价格范围为 10⁻¹² 至 10¹²，最多 12 位有效小数。单文件最多 5 MB，CSV 最多 120 万个字段。区间外日期和区间内的计划外日期会分开计数，均不参与分析。计划内的观测日期必须与 CSV 中该区间的全部日期一致。使用前请自行确认交易日历和价格来源。

只想分析已有记录，可以打开[历史统计](https://damienharry.github.io/close-price-lab/#history-zh)。该页面只需价格 CSV。它按已有记录计算 20 行均线、峰谷日期、首次收复前高的日期，以及持有 1 至 252 行的重叠收益分布。出现相同前高时以最近一次为准，最深回撤并列时保留最早的谷底。未收复前高时日期留空。此处用负收益表示下跌，缺口页用正数表示回撤深度。

## 在本机复算

命令行需要 Node 18 及以上版本。独立校验器需要 Python 3.9 及以上版本，两者都只用标准库。

```sh
node bounds.cjs examples/missing-early-close.csv --plan examples/plan.json --cap 36 --target 25 --zh
node bounds.cjs examples/three-missing.csv --dates examples/five-dates.csv --cap 5 --target 6 --inspect 2026-01-07
python verify_bounds.py examples/proof.json --prices examples/missing-early-close.csv --plan examples/plan.json
```

- `--check` 仅在给定条件下可排除目标回撤时返回 0。无法排除或请求的核对文件无法在该上限下生成时返回 1。输入和文件错误返回 2。
- `--counts` 输出[摘要](examples/counts.json)，省略日期、价格、文件名和路径。比例与阈值也可能敏感。以 `Bps` 结尾的字段按基点计数，1 基点等于 0.01 个百分点，回撤分数表示比例。
- `--proof close-proof.json` 向一个全新的文件写入[原始价格和两条假设路径](examples/proof.json)，需要相容的单日限制。请保存在本机。用 `python verify_bounds.py close-proof.json` 复核内部计算。如果还要比较实际输入，追加 `--prices prices.csv --dates dates.csv --window 2` 或 `--prices prices.csv --plan plan.json`。
- `--inspect YYYY-MM-DD` 针对某个缺失日输出含日期和精确价格的 JSON，需设置相容的上限。请单独使用，不能与 `--counts`、`--proof` 或 `--check` 合用。`observed` 表示补回该价格即可确认达到阈值，`possible` 表示仍待核查，`ruled-out` 表示已能排除。
- `--zh` 使用中文简报。`--help` 列出全部参数。

[Session Lens](https://github.com/DamienHarry/session-lens) 可根据交易所日历生成日期计划。[CloseCast](https://github.com/DamienHarry/closecast) 按同一份计划检查哪些窗口能评分。示例中 5 个窗口只剩 2 个可用。两条假设路径均不参与训练和评分。[查看联用命令](docs/method.md#calendar-handoff)。

## 维护与反馈

```sh
node --test test.cjs bounds.test.cjs
python -B -m unittest test_verify_bounds.py
node build.cjs --check
```

编辑 `src/` 下的源文件，执行 `node build.cjs` 重新生成离线网页和内容安全策略。[浏览器测试](browser_test.py) 可通过 Playwright 使用 Chromium、Firefox 或 WebKit。反馈问题时请用最小虚构示例，避免分享个人交易记录。

[MIT 许可](LICENSE)。本工具用于核对历史记录和敏感性分析。假设路径不能用来推断真实成交价、事件概率或未来行情。
