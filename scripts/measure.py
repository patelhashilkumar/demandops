"""Repeats every number in the README: uv run --extra foundation python -m scripts.measure"""

import json
import sys
import tempfile
from datetime import date, timedelta
from pathlib import Path

import polars as pl

from demandops import data as sales_data
from demandops import ops
from demandops.backtest import CUTOFFS, backtest, summarise
from demandops.models.chronos import Chronos
from demandops.models.lgbm import LightGbm
from demandops.models.naive import SeasonalNaive

RESULTS = Path("results")
WEEKS = 20
DROP_FROM = 8  # the planted fall starts after this many weeks


def save(name: str, content: dict) -> None:
    RESULTS.mkdir(exist_ok=True)
    (RESULTS / f"{name}.json").write_text(json.dumps(content, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(name, json.dumps(content)[:600], flush=True)


def models(sales: pl.DataFrame) -> None:
    rows = []
    for model in (SeasonalNaive(), LightGbm(), Chronos(False), Chronos(True)):
        results = backtest(model, sales)
        groups = {g: summarise(results.filter(pl.col("group") == g), sales) for g in ("fast", "slow", "on-off")}
        rows.append({"model": model.name, **summarise(results, sales),
                     "groups": {g: {k: s[k] for k in ("wape", "mase", "coverage")} for g, s in groups.items()}})
        print(rows[-1], flush=True)
    save("models", {"cutoffs": [str(c) for c in CUTOFFS], "horizon_days": 28, "products": 100, "scored_on": "open days", "models": rows})


def replay(sales: pl.DataFrame) -> list[dict]:
    with tempfile.TemporaryDirectory() as folder:
        state: dict = {}
        for _ in range(WEEKS):
            state = ops.run_week([LightGbm()], sales, Path(folder) / "p")
        return state["alerts"]


def drift(sales: pl.DataFrame) -> None:
    normal = replay(sales)
    start = ops.REPLAY_START + timedelta(days=7 * DROP_FROM)
    dropped = sales.with_columns(
        pl.when((pl.col("group") == "fast") & (pl.col("date") > start)).then(pl.col("sales") * 0.6)
        .otherwise("sales").alias("sales"))
    planted = [a["today"] for a in replay(dropped) if a["group"] in ("fast", "all") and a["today"] > start.isoformat()]
    known = {a["today"] for a in normal}
    first = next((d for d in planted if d not in known), None)
    save("drift", {
        "weeks_replayed": WEEKS, "false_alarms_in_normal_weeks": normal, "weeks_with_a_false_alarm": len(known),
        "planted": {"what": "Sales of every fast seller fall by 40%", "after": str(start)},
        "weeks_to_first_alert": None if first is None else (date.fromisoformat(first) - start).days // 7,
        "note": "Twelve ways of measuring the shift were tried. This one was picked after seeing these results, "
                "so expect it to do somewhat worse on new data."})


if __name__ == "__main__":
    daily = sales_data.load()
    if "--drift-only" not in sys.argv:
        models(daily)
    drift(daily)
