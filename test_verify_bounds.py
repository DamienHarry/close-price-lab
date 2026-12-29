"""Independent checks of the shipped, synthetic certificates."""

import copy
import json
import subprocess
import sys
import tempfile
import unittest
from fractions import Fraction as F
from pathlib import Path

import verify_bounds as v

ROOT = Path(__file__).resolve().parent


def example(name):
    return (ROOT / "examples" / name).read_text(encoding="utf-8")


class VerifyTest(unittest.TestCase):
    def setUp(self):
        self.proof = json.loads(example("proof.json"))
        self.csv = example("missing-early-close.csv")
        self.plan = example("plan.json")
        self.dates = example("dates.csv")

    def check_source(self, csv, plan, **kw):
        dates, values = v.verify(self.proof)
        v.originals(self.proof, dates, values, csv, plan, **kw)

    def change(self, path, value):
        proof = copy.deepcopy(self.proof)
        parent = proof
        for k in path[:-1]:
            parent = parent[k]
        parent[path[-1]] = value
        with self.assertRaises((v.Invalid, ValueError), msg=str(path)):
            v.verify(proof)

    def test_proof_and_originals(self):
        self.check_source(self.csv, self.plan)
        self.check_source(self.csv, self.dates, dates_only=True)
        reverse = self.csv.strip().splitlines()[1:][::-1]
        rows = ["Date,Close,Adj_Close"] + [row.replace(",", ",5,") for row in reverse]
        self.check_source("\n".join(rows), self.plan)
        self.check_source(self.csv.replace(",100", ",1e2"), self.plan)

    def test_date_plan_observations_and_ignored_count(self):
        for text in [
            self.csv.replace(",106", ",107"),
            self.csv.replace("12-28", "12-27"),
            self.csv + "2026-12-28,200\n",
            self.csv + "2026-12-31,90\n",
            self.csv + "2026-12-25,98\n",
            self.csv.replace("date,close", "date,adjusted_close,AdjClose"),
        ]:
            with self.assertRaises(v.Invalid):
                self.check_source(text, self.plan)
        self.proof["summary"]["outside"] = 1
        self.check_source(self.csv + "2026-12-31,90\n", self.plan)
        with self.assertRaises(v.Invalid):
            self.check_source(self.csv, self.plan)

    def test_different_window_calendar_and_repeated_members(self):
        for raw in [
            self.plan.replace('"window": 2', '"window": 3'),
            self.plan.replace('"window": 2', '"window": 2,"window": 2'),
            self.plan.replace("2026-12-24", "2026-12-25"),
        ]:
            with self.assertRaises(v.Invalid):
                self.check_source(self.csv, raw)
        with self.assertRaises(v.Invalid):
            self.check_source(self.csv, self.dates, dates_only=True, window=5)
        with self.assertRaises(v.Invalid):
            self.check_source(
                self.csv, self.dates.replace("12-24", "12-25"), dates_only=True
            )

    def test_paths_and_price_intervals(self):
        for i, key, value in [
            (0, "observed", "99/1"),
            (3, "low", "77/1"),
            (3, "high", "140/1"),
            (4, "minimumPath", "107/1"),
            (3, "maximumPath", "78/1"),
            (3, "minimumPath", "78/1"),
            (2, "date", "2026-12-22"),
            (3, "observed", "0/1"),
            (5, "maximumPath", "1e3/2"),
            (3, "low", "1" * 1201 + "/1"),
        ]:
            self.change(["rows", i, key], value)

    def test_false_thresholds_and_changed_shapes(self):
        for key, value in {
            "firstTargetBps": 3589,
            "firstFeasibleBps": 201,
            "targetBps": 2600,
            "firstTargetBpsValid": True,
            "capBps": True,
            "minimumLoss": "1/10",
            "maximumLoss": "2/5",
            "status": "observed",
            "observedLoss": "1/3",
            "expected": 7.0,
            "unattainedSupremum": "1/1",
        }.items():
            self.change(["summary", key], value)
        self.change(["summary", "folds", "eligible"], 3)
        self.change(["summary", "folds", "targetOnly"], True)
        self.change(["observedEpisode"], self.proof["maxEpisode"])
        self.change(["maxEpisode", "peak"], "2026-12-21")
        self.change(["extra"], "unknown")

    def test_suboptimal_but_achievable_report_is_rejected(self):
        # All prices still fit the cap and both paths attain the stated depths.
        # The verifier must independently exclude a larger loss.
        self.proof["rows"][3]["maximumPath"] = "78/1"
        self.proof["summary"]["maximumLoss"] = "1/4"
        with self.assertRaisesRegex(v.Invalid, "larger drawdown"):
            v.verify(self.proof)

    def test_feasibility_brackets_the_exact_rational_loss(self):
        _, observed = v.verify(self.proof)
        self.assertIsNone(v.intervals(observed, 199))
        bands = v.intervals(observed, 3600)
        loss = F(443, 1768)
        self.assertTrue(v.possible(bands, 3600, loss, 1))
        self.assertFalse(v.possible(bands, 3600, loss, 1, strict=True))
        self.assertTrue(v.possible(bands, 3600, loss - F(1, 10**40), 1, strict=True))

    def test_a_single_valid_anchor_allows_long_open_runs(self):
        observed = [None] * 96 + [F(1, 10**12)] + [None] * 96
        bands = v.intervals(observed, 9900)
        exact = 1 - F(1, 100) ** 192
        self.assertTrue(v.possible(bands, 9900, exact, 96))
        self.assertFalse(v.possible(bands, 9900, exact, 96, strict=True))
        self.assertFalse(v.possible(bands, 9900, F(1), 96))

    def test_cli_handles_bad_documents_without_echoing_content(self):
        def check(*args):
            return subprocess.run(
                [sys.executable, "-B", "verify_bounds.py", *args],
                cwd=ROOT,
                check=False,
                capture_output=True,
                text=True,
            )

        with tempfile.TemporaryDirectory() as folder:
            f = Path(folder) / "proof.json"
            for raw in [
                '{"schema":"sensitive","schema":"sensitive"}',
                '["sensitive"]',
                "{}",
                '{"x":"sensitive"',
            ]:
                f.write_text(raw, encoding="utf-8")
                failure = check(str(f))
                self.assertNotEqual(failure.returncode, 0)
                self.assertNotIn("sensitive", failure.stdout + failure.stderr)
        base = ["examples/proof.json", "--prices", "examples/missing-early-close.csv"]
        self.assertEqual(check(*base).returncode, 2)
        self.assertEqual(check(*base, "--dates", "examples/dates.csv").returncode, 0)
        self.assertEqual(check(*base, "--plan", "examples/plan.json").returncode, 0)


if __name__ == "__main__":
    unittest.main()
