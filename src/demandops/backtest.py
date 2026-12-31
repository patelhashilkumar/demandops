"""Fair testing: every model forecasts from the same past dates and never sees what came next."""

import time
from datetime import date, timedelta
from typing import Protocol

import numpy as np
import polars as pl

from demandops.metrics import coverage, mase, pinball, wape

HORIZON = 28
FUTURE_COLUMNS = ["series_id", "date", "closed", "group"]  # all known in advance. Prices are not.
CUTOFFS = [date(2011, 1, 16) + timedelta(days=28 * i) for i in range(6)]


class Forecaster(Protocol):
    name: str

    def fit(self, history: pl.DataFrame) -> None: ...
    def predict(self, horizon: int, future: pl.DataFrame) -> pl.DataFrame: ...


def forecast_at(model: Forecaster, data: pl.DataFrame, cutoff: date, horizon: int = HORIZON) -> pl.DataFrame:
    """Hands the model the past, and only the calendar of the future."""
    history = data.filter(pl.col("date") <= cutoff)
    future = data.filter(pl.col("date").is_between(cutoff + timedelta(days=1), cutoff + timedelta(days=horizon)))
    model.fit(history)
    out = model.predict(horizon, future.select(FUTURE_COLUMNS))
    low, mid, high = (np.clip(out[q].to_numpy(), 0, None) for q in ("p10", "p50", "p90"))
    ordered = np.sort(np.stack([low, mid, high]), axis=0)  # p10 <= p50 <= p90, whatever the model said
    out = out.select("series_id", "date").with_columns(
        pl.Series(name, ordered[i]) for i, name in enumerate(("p10", "p50", "p90")))
    # The shop's calendar is known, so every model gets a zero on closed days.
    out = out.join(future.select("series_id", "date", "closed"), on=["series_id", "date"])
    return out.with_columns(
        pl.when("closed").then(0.0).otherwise(pl.col(q)).alias(q) for q in ("p10", "p50", "p90")
    ).drop("closed").sort("series_id", "date")


def backtest(model: Forecaster, data: pl.DataFrame, cutoffs: list[date] = CUTOFFS, horizon: int = HORIZON) -> pl.DataFrame:
    parts = []
    for cutoff in cutoffs:
        start = time.perf_counter()
        out = forecast_at(model, data, cutoff, horizon)
        seconds = time.perf_counter() - start
        parts.append(out.with_columns(pl.lit(cutoff).alias("cutoff"), pl.lit(model.name).alias("model"),
                                      pl.lit(seconds).alias("seconds")))
    actual = data.select("series_id", "date", "sales", "closed", "group")
    return pl.concat(parts).join(actual, on=["series_id", "date"])


def summarise(results: pl.DataFrame, data: pl.DataFrame) -> dict:
    """Scores on open days only. Guessing zero on a closed day is not a skill."""
    rows = results.filter(~pl.col("closed"))
    scaled = []
    for (series, cutoff), part in rows.group_by("series_id", "cutoff"):
        past = data.filter(pl.col("series_id") == series, pl.col("date") <= cutoff, ~pl.col("closed"))["sales"]
        scaled.append(mase(part["sales"], part["p50"], past, season=6))
    return {
        "wape": wape(rows["sales"], rows["p50"]), "mase": float(np.nanmean(scaled)),
        "coverage": coverage(rows["sales"], rows["p10"], rows["p90"]),
        "pinball": float(np.mean([pinball(rows["sales"], rows[c], q) for c, q in (("p10", .1), ("p50", .5), ("p90", .9))])),
        "seconds_per_100_series": float(results.group_by("cutoff").agg(pl.col("seconds").first())["seconds"].median()),
    }
