"""The weekly run: score last week, look for drift, let challengers compete, publish.

The data ended in 2011, so each run pretends that one more week has passed.

    uv run --extra foundation python -m demandops.ops
"""

import argparse
import json
import os
import shutil
import tempfile
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import numpy as np
import polars as pl

from demandops import data as sales_data
from demandops.backtest import HORIZON, Forecaster, forecast_at
from demandops.metrics import coverage, wape

PUBLISHED = Path("published")
REPLAY_START = date(2011, 6, 12)
COMPARE_WEEKS = 4  # challengers are compared on the latest four finished weeks
MIN_WIN = 0.02  # a challenger must be at least 2% better, so a tie keeps the champion
SHIFT_DAYS, SHIFT_BEFORE = 28, 84
# The level that only 1 in 20 ordinary weeks passed before June 2011, leaving out December to March.
SHIFT_LIMIT = 0.24
FESTIVE_MONTHS = (12, 1, 2, 3)  # Christmas changes the mix of products every year, so shifts are not judged then
ERROR_WEEKS, ERROR_LIMIT = 8, 1.25


def promote(champion: float, challenger: float) -> bool:
    """Both are WAPE, so lower is better. A tie or a broken score keeps the champion."""
    return bool(np.isfinite(challenger) and challenger < champion * (1 - MIN_WIN))


def input_shift(sales: pl.DataFrame, end: date) -> dict[str, float]:
    """How far each group has moved compared with the other groups.

    For each product: the last 4 weeks against the 12 weeks before, on a log scale. Then the middle product of a
    group, minus the average middle product of the other groups. Subtracting the others removes the season.
    """
    split = end - timedelta(days=SHIFT_DAYS)
    rows = sales.filter(pl.col("date") > split - timedelta(days=SHIFT_BEFORE), pl.col("date") <= end, ~pl.col("closed"))
    change = rows.group_by("series_id", "group").agg(
        pl.col("sales").filter(pl.col("date") > split).mean().alias("now"),
        pl.col("sales").filter(pl.col("date") <= split).mean().alias("before"),
    ).drop_nulls().with_columns(((pl.col("now") + 1).log() - (pl.col("before") + 1).log()).alias("change"))
    middle = {r["group"]: r["change"] for r in change.group_by("group").agg(pl.col("change").median()).to_dicts()}
    if len(middle) < 2:
        return {}
    return {g: middle[g] - float(np.mean([middle[o] for o in middle if o != g])) for g in sorted(middle)}


def shifted_groups(shift: dict[str, float], end: date) -> list[str]:
    return [] if end.month in FESTIVE_MONTHS else [g for g, value in shift.items() if abs(value) > SHIFT_LIMIT]


def error_jumped(earlier: list[float], latest: float) -> bool:
    """True when the live forecast missed by much more than in any of the last eight weeks."""
    return len(earlier) >= 4 and latest > ERROR_LIMIT * max(earlier[-ERROR_WEEKS:])


def is_whole(forecast: pl.DataFrame, products: list[str], cutoff: date, horizon: int) -> bool:
    """One row with real numbers for every product and every day."""
    first, last = cutoff + timedelta(days=1), cutoff + timedelta(days=horizon)
    numbers = forecast.select("p10", "p50", "p90").to_numpy()
    return (forecast.height == len(products) * horizon and forecast.select("series_id", "date").n_unique() == forecast.height
            and set(forecast["series_id"]) == set(products) and forecast["date"].is_between(first, last).all()
            and bool(np.isfinite(numbers).all()))


def compare(models: list[Forecaster], known: pl.DataFrame, today: date) -> dict[str, float | None]:
    """WAPE of every model on the latest finished weeks, each forecast made a week ahead. None: it left something out."""
    scores: dict[str, float | None] = {}
    products = known["series_id"].unique().to_list()
    for model in models:
        real, guess, whole = [], [], True
        for back in range(COMPARE_WEEKS, 0, -1):
            cutoff = today - timedelta(days=7 * back)
            out = forecast_at(model, known, cutoff, horizon=7)
            whole = whole and is_whole(out, products, cutoff, 7)
            out = out.join(
                known.select("series_id", "date", "sales", "closed"), on=["series_id", "date"]).filter(~pl.col("closed"))
            real += out["sales"].to_list()
            guess += out["p50"].to_list()
        scores[model.name] = wape(real, guess) if whole else None
    return scores


def read_state(folder: Path) -> dict:
    path = folder / "state.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"champion": None, "weeks": [], "alerts": []}


def run_week(models: list[Forecaster], sales: pl.DataFrame, folder: Path = PUBLISHED) -> dict:
    """One week. Everything is written to a new folder first, so a run that fails publishes nothing."""
    state = read_state(folder)
    weeks = state["weeks"]
    today = date.fromisoformat(weeks[-1]["today"]) + timedelta(days=7) if weeks else REPLAY_START
    if today + timedelta(days=HORIZON) > sales["date"].max():  # a whole forecast needs that much calendar
        return {**state, "finished": True}
    known = sales.filter(pl.col("date") <= today)
    if issues := sales_data.problems(known):
        raise ValueError(f"Bad data, nothing published: {issues[:3]}")

    week: dict = {"today": today.isoformat()}
    if weeks:
        last = pl.read_parquet(folder / "forecast.parquet")
        scored = last.join(known.select("series_id", "date", "sales", "closed"), on=["series_id", "date"]).filter(~pl.col("closed"))
        week |= {"wape": wape(scored["sales"], scored["p50"]), "coverage": coverage(scored["sales"], scored["p10"], scored["p90"]),
                 "shift": input_shift(known, today)}
        state["alerts"] += [{"today": week["today"], "group": g, "kind": "inputs", "change": round(week["shift"][g], 3)}
                            for g in shifted_groups(week["shift"], today)]
        earlier = [w["wape"] for w in weeks if "wape" in w]
        if error_jumped(earlier, week["wape"]):
            state["alerts"].append({"today": week["today"], "group": "all", "kind": "error", "change": round(week["wape"], 3)})

    scores = compare(models, known, today)
    names = {m.name: m for m in models}
    champion = state["champion"] if state["champion"] in names else models[0].name
    miss = {name: np.inf if score is None or not np.isfinite(score) else score for name, score in scores.items()}
    best = min(miss, key=miss.get)
    if promote(miss[champion], miss[best]):
        champion = best
    week |= {"scores": scores, "champion": champion, "promoted": champion != state["champion"] and bool(weeks)}

    # Passing all the data is safe: forecast_at gives a model only the past, plus the future calendar.
    forecast = forecast_at(names[champion], sales, today, HORIZON)
    if not is_whole(forecast, sales["series_id"].unique().to_list(), today, HORIZON):
        raise ValueError("The forecast is not whole, nothing published")
    new = {**state, "champion": champion, "weeks": [*weeks, week], "published_at": datetime.now(UTC).isoformat(timespec="seconds")}
    publish(folder, new, forecast, known)
    return new


def publish(folder: Path, state: dict, forecast: pl.DataFrame, known: pl.DataFrame) -> None:
    folder.parent.mkdir(parents=True, exist_ok=True)
    fresh = Path(tempfile.mkdtemp(dir=folder.parent, prefix=".new-"))
    try:
        forecast.write_parquet(fresh / "forecast.parquet")
        today = known["date"].max()
        known.filter(pl.col("date") > today - timedelta(days=120)).select(
            "series_id", "date", "sales", "closed", "group").write_parquet(fresh / "recent.parquet")
        if sales_data.NAMES.exists():
            shutil.copy(sales_data.NAMES, fresh / "products.json")
        (fresh / "state.json").write_text(json.dumps(state, indent=1), encoding="utf-8", newline="\n")
        old = folder.with_name(f".old-{folder.name}")
        if folder.exists():
            os.replace(folder, old)
        try:
            os.replace(fresh, folder)
        except OSError:
            if old.exists():
                os.replace(old, folder)
            raise
        shutil.rmtree(old, ignore_errors=True)
    finally:
        shutil.rmtree(fresh, ignore_errors=True)


def log_to_mlflow(state: dict) -> None:
    """Keeps each week's scores in local files."""
    os.environ.setdefault("MLFLOW_ALLOW_FILE_STORE", "true")  # a plain folder is enough for this small log
    import mlflow

    mlflow.set_tracking_uri(Path("mlruns").resolve().as_uri())
    mlflow.set_experiment("demandops-weekly")
    week = state["weeks"][-1]
    with mlflow.start_run(run_name=week["today"]):
        mlflow.log_param("champion", week["champion"])
        for name, value in week["scores"].items():
            mlflow.log_metric(f"wape {name}".replace("+", "plus"), float("nan") if value is None else value)


def default_models() -> list[Forecaster]:
    from demandops.models.chronos import Chronos
    from demandops.models.lgbm import LightGbm
    from demandops.models.naive import SeasonalNaive

    return [SeasonalNaive(), LightGbm(), Chronos(extra_columns=True)]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--weeks", type=int, default=1)
    args = parser.parse_args()
    models, sales = default_models(), sales_data.load()
    for _ in range(args.weeks):
        state = run_week(models, sales)
        if state.get("finished"):
            print("The replay has reached the end of the data.")
            break
        log_to_mlflow(state)
        week = state["weeks"][-1]
        print(week["today"], "champion:", week["champion"], {k: round(v, 3) for k, v in week["scores"].items()},
              "alerts:", [a for a in state["alerts"] if a["today"] == week["today"]], flush=True)


if __name__ == "__main__":
    main()
