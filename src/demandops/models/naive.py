"""The score to beat: the same weekday last week."""

import numpy as np
import polars as pl


class SeasonalNaive:
    name = "Same weekday last week"

    def fit(self, history: pl.DataFrame) -> None:
        self.history = history

    def predict(self, horizon: int, future: pl.DataFrame) -> pl.DataFrame:
        parts = []
        for (series,), past in self.history.sort("date").group_by("series_id", maintain_order=True):
            sales = past["sales"].to_numpy()
            last_week = sales[-7:]
            # The usual size of the miss, from the last eight weeks.
            recent = sales[-63:]
            low, high = np.quantile(recent[7:] - recent[:-7], [0.1, 0.9])
            days = future.filter(pl.col("series_id") == series).sort("date")
            middle = np.resize(last_week, len(days))
            parts.append(days.select("series_id", "date").with_columns(
                pl.Series("p10", middle + min(low, 0)), pl.Series("p50", middle),
                pl.Series("p90", middle + max(high, 0))))
        return pl.concat(parts)
