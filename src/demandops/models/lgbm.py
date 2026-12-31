"""One LightGBM model for all products, with a separate quantile model for p10, p50 and p90."""

from datetime import date

import holidays
import lightgbm as lgb
import numpy as np
import polars as pl

QUANTILES = {"p10": 0.1, "p50": 0.5, "p90": 0.9}
LAGS = (28, 29, 30, 31, 32, 33, 34, 35, 42, 49, 56)  # at least 28 days old, so one model serves all 28 days
WINDOWS = (7, 28, 84)
DROP = ("date", "sales", "closed")


def _easter(year: int) -> date:
    return next(d for d, n in holidays.country_holidays("GB", subdiv="ENG", years=year).items() if n == "Good Friday")


def features(rows: pl.DataFrame) -> pl.DataFrame:
    """Everything here was known 28 days before each row's date."""
    old = pl.col("sales").shift(28)
    by = {"partition_by": "series_id", "order_by": "date"}
    years = rows["date"].dt.year().unique().to_list()
    easter = pl.DataFrame({"year": years, "easter": [_easter(y) for y in years]}, schema_overrides={"year": pl.Int32})
    return (
        rows.sort("series_id", "date").with_columns(pl.col("date").dt.year().alias("year"))
        .join(easter, on="year", maintain_order="left")
        .with_columns(
            *(pl.col("sales").shift(n).over(**by).alias(f"lag_{n}") for n in LAGS),
            *(old.rolling_mean(w, min_samples=1).over(**by).alias(f"mean_{w}") for w in WINDOWS),
            old.rolling_std(28, min_samples=2).over(**by).alias("spread_28"),
            (old > 0).cast(pl.Float64).rolling_mean(56, min_samples=1).over(**by).alias("days_sold_56"),
            pl.col("price").shift(28).over(**by).alias("old_price"),
            (pl.col("price").shift(28) / pl.col("price").shift(84)).over(**by).alias("price_change"),
            pl.col("date").dt.weekday().alias("weekday"), pl.col("date").dt.day().alias("day"),
            pl.col("date").dt.month().alias("month"),
            (pl.date(pl.col("year"), 12, 25) - pl.col("date")).dt.total_days().alias("to_christmas"),
            (pl.col("easter") - pl.col("date")).dt.total_days().alias("to_easter"),
            pl.col("series_id").cast(pl.Categorical).to_physical().alias("product"),
            pl.col("group").replace_strict({"fast": 0, "slow": 1, "on-off": 2}).alias("kind"),
        ).drop("year", "easter", "series_id", "group", "price"))


class LightGbm:
    name = "LightGBM"

    def __init__(self, rounds: int = 300, seed: int = 7):
        self.settings = {"objective": "quantile", "learning_rate": 0.05, "num_leaves": 31, "min_child_samples": 40,
                         "subsample": 0.8, "subsample_freq": 1, "colsample_bytree": 0.8, "n_estimators": rounds,
                         "random_state": seed, "verbose": -1, "n_jobs": 4, "deterministic": True, "force_row_wise": True}

    def fit(self, history: pl.DataFrame) -> None:
        self.history = history.sort("series_id", "date")
        # Each product is scaled by its own level, so large and small sellers can share one model.
        self.level = history.group_by("series_id").agg((pl.col("sales").tail(364).mean() + 0.1).alias("level"))
        rows = self._scaled(self.history)
        table = features(rows)
        ready = table.filter(~pl.col("closed"), pl.col("lag_56").is_not_null())
        x, y = ready.drop(DROP).to_numpy(), ready["sales"].to_numpy()
        self.models = {name: lgb.LGBMRegressor(alpha=q, **self.settings).fit(x, y) for name, q in QUANTILES.items()}

    def _scaled(self, rows: pl.DataFrame) -> pl.DataFrame:
        return rows.join(self.level, on="series_id", maintain_order="left").with_columns(
            pl.col("sales") / pl.col("level")).drop("level")

    def predict(self, horizon: int, future: pl.DataFrame) -> pl.DataFrame:
        blank = future.with_columns(pl.lit(None, pl.Float64).alias("sales"), pl.lit(None, pl.Float64).alias("price"))
        both = pl.concat([self.history, blank.select(self.history.columns)]).sort("series_id", "date")
        start = future["date"].min()
        keys = both.select("series_id", "date")
        table = features(self._scaled(both))
        wanted = (table["date"] >= start).to_numpy()
        x = table.drop(DROP).to_numpy()[wanted]
        out = keys.filter(pl.Series(wanted)).join(self.level, on="series_id", maintain_order="left")
        return out.with_columns(
            (pl.Series(name, np.asarray(model.predict(x))) * pl.col("level")).alias(name)
            for name, model in self.models.items()).drop("level")
