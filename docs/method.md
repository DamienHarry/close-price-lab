# Drawdown bounds with missing sessions

[Run the example](https://damienharry.github.io/close-price-lab/) · [English guide](../README.md) · [中文用法](../README.zh-CN.md)

## Question and assumptions

Take an ordered list of expected sessions with positive closes $C_i$. Some closes are fixed. At least one is known. Choose a symmetric **simple return** cap $c$ from 0 through 0.99. Put $\ell = 1-c$ and $u=1+c$. Every step must satisfy

$$\ell C_i \le C_{i+1} \le u C_i.$$

A 30% decline followed by a 30% rise leaves a loss of 9%. The two moves are multiplicative. The constraint applies to successive sessions, including early closes. It ignores elapsed hours, intraday swings, volume, exchange-specific trading rules and recovery time within a session.

We bound the maximum drawdown depth of a complete series,

$$D(C)=\max\left(0,\max_{i<j}\left(1-\frac{C_j}{C_i}\right)\right).$$

Every conclusion is conditional on the input dates, the measured closes and the chosen limit. There is no stochastic model. A feasible path describes a possibility and carries no probability.

## Feasible price intervals

Two consecutive known closes $C_a,C_b$ with $d=b-a$ steps can coexist exactly when $C_a\ell^d\le C_b\le C_a u^d$. For example, a constant step ratio $(C_b/C_a)^{1/d}$ is sufficient. The implementation avoids roots.

At a missing position $i$ between them, intersect forward and backward reachability,

$$L_i=\max(C_a\ell^{i-a},C_b/u^{b-i}), \qquad U_i=\min(C_a u^{i-a}, C_b/\ell^{b-i}).$$

Omit the unavailable side at an open end. At a measured position both bounds equal the price. The lower and upper envelopes are themselves feasible paths. Taking the pointwise maximum or minimum of two feasible paths preserves both step inequalities. Each boundary also respects the adjacent fixed prices.

A monotone path through each run of missing dates introduces no deeper drawdown than the measured highs and lows already require. Start at the first known value, extend it back to the start if needed, then clamp the previous price into each new interval. This construction attains the **smallest** possible depth. No completion can undo a decline between fixed observations.

## Why two price extremes may not coexist

For $i<j$ the exact ratio range is

$$\max\left(\frac{L_j}{U_i},\ell^{j-i}\right)
\le \frac{C_j}{C_i} \le
\min\left(\frac{U_j}{L_i},u^{j-i}\right).$$

Both inequalities follow from the endpoint bounds and the step product. The lower ratio is attainable. Use the upper envelope through $i$, then choose the least allowed value at each subsequent position, $\max(L_k,\ell C_{k-1})$. The lower envelope's own step inequalities imply that the value at $j$ is exactly $\max(L_j,U_i\ell^{j-i})$. Starting on the lower envelope and using $\min(U_k,u C_{k-1})$ attains the upper ratio. Either construction agrees with fixed observations.

For the largest drawdown, find the pair with the smallest lower ratio and compare it with one. The exported path follows the preceding construction in the affected runs. Elsewhere it retains the monotone completion. Both paths are checked against every observation, every step and their claimed depths.

## A linear scan

It would take nearly 128 million pairs to scan 16,000 dates quadratically. The two sequences $U_i/\ell^i$ and $L_j/\ell^j$ are nondecreasing. For a fixed $j$, peak candidates fall into two contiguous groups.

1. Where $U_i\ell^{j-i}\le L_j$, the endpoint ratio determines the bound. Keep the largest $U_i$ in this prefix.
2. In the remaining suffix, the step product determines it. The earliest index permits the most downward steps.

The boundary only moves forward. A fixed observation at or between the endpoints already implies the step inequality for the two pointwise extremes. The scan therefore raises the step factors only to powers bounded by the longest gap plus one. It uses $O(n)$ comparisons and memory. Integer arithmetic costs depend on operand length.

The smallest compatible cap and the smallest cap allowing the target are two monotone searches over integer basis points 0 through 9,900. All decisions compare exact integer products. The reported first cap is the smallest **on this grid**. A missing cutoff means that no cap on the grid satisfies the test.

Without a daily cap, any missing positive price can be made arbitrarily small after a fixed observation, or arbitrarily large before it. A loss of 100% is an unattained supremum. A complete series has a fixed depth.

## If one missing price is recovered

Suppose we want to inspect date $t$ and recover $C_t=x$ with $L_t\le x\le U_t$. Let the target drawdown be $D_*$ and let $r=1-D_*$. A positive-price path cannot reach $D_*=1$. The following calculation assumes $r>0$.

Every date outside the missing run containing $t$ retains its old interval. At a date $k$ inside the run, the interval becomes

$$[\max(L_k,\alpha_k x),\min(U_k,\beta_k x)].$$

For $k\ge t$, $\alpha_k=\ell^{k-t}$ and $\beta_k=u^{k-t}$. For $k<t$, $\alpha_k=1/u^{t-k}$ and $\beta_k=1/\ell^{t-k}$.

For a peak $i$ and later trough $j$ in that run, the threshold can occur when both the step product and the new lower ratio are at most $r$. Reject a pair if $\ell^{j-i}>r$, $L_j>rU_i$ or $\alpha_j>r\beta_i$. Otherwise, intersect the original interval of $x$ with

$$\left[\frac{L_j}{r\beta_i},\frac{r U_i}{\alpha_j}\right].$$

For pairs with just one endpoint inside, a measured observation separates the two positions. The largest earlier upper bound or smallest later lower bound suffices. Pairs entirely outside are checked with one linear scan skipping this run. Form the union of all attainable intervals.

To decide when the target becomes **certain**, check the observed prices with $x$ inserted. An earlier measured peak $P$ proves the target for $x\le rP$. A later measured trough $Q$ proves it for $x\ge Q/r$. If neither test succeeds and the original observations did not already show the drop, a monotone completion avoids it.

Test interval endpoints separately from their interiors. The resulting partition can alternate several times. In the [Wednesday example](../examples/five-bands.json), the five ranges give three different outcomes. For a gap length $g$ this step uses $O(n+g^2\log(g+1))$ comparisons and $O(n+g^2)$ memory. Only the selected gap is inspected.

## Independent verification

[verify_bounds.py](../verify_bounds.py) uses Python fractions. It reconstructs the feasible intervals with forward and backward passes, checks the two paths and independently asks whether any **strictly larger** loss is possible. For a given loss, the step condition requires a minimum separation in sessions. After that delay, a running maximum of upper endpoints can be compared with each new lower endpoint. Beyond the longest gap a fixed anchor already enforces the step condition.

For each claimed grid cutoff the verifier checks feasibility there and failure one basis point earlier, when applicable. It checks the 99% cap when the cutoff is absent. It also recomputes missing runs and lookback exclusions. The checker verifies the full proof, separate from the one-date inspection file. A proof alone cannot prove which source file or calendar you used. Pass the original files to check the dates, prices and ignored-row counts.

## Calendar handoff

With the three repositories checked out side by side, run from the Close Price Lab folder. The sample prices are fictional. The schedule references [NYSE hours and holidays](https://www.nyse.com/trade/hours-calendars).

```sh
python ../session-lens/session_lens.py examples/missing-early-close.csv examples/nyse-december-2026.json --start 2026-12-21 --end 2026-12-30 --window 2 --format plan > my-plan.json
python ../closecast/closecast.py examples/missing-early-close.csv --plan my-plan.json
node bounds.cjs examples/missing-early-close.csv --plan my-plan.json --cap 36 --counts --proof my-proof.json
python verify_bounds.py my-proof.json --prices examples/missing-early-close.csv --plan my-plan.json
```

Use a shell that writes UTF-8 when redirecting output, or use the bundled [plan](../examples/plan.json). The two-session history admits targets December 23 and 30. December 24 is missing. December 28 and 29 lack part of the required lookback. Missing target and missing history can occur together and are counted once. No hypothetical close enters scoring.

A series with no missing sessions can still contain bad prices. Investigate instrument changes, splits, currencies and adjustment methods before interpreting a surprising cap.
