"""Chronos-2, a ready-trained model for any time series. It is never trained on this shop's data."""

import polars as pl

QUANTILES = [0.1, 0.5, 0.9]
CONTEXT_DAYS = 512


class Chronos:
    def __init__(self, extra_columns: bool, model: str = "amazon/chronos-2"):
        self.extra = extra_columns
        self.model = model
        self.name = "Chronos-2 with extra columns" if extra_columns else "Chronos-2"
        self._pipeline = None

    def fit(self, history: pl.DataFrame) -> None:
        self.history = history.sort("series_id", "date").group_by("series_id", maintain_order=True).tail(CONTEXT_DAYS)

    def predict(self, horizon: int, future: pl.DataFrame) -> pl.DataFrame:
        from chronos import Chronos2Pipeline

        if self._pipeline is None:
            self._pipeline = Chronos2Pipeline.from_pretrained(self.model, device_map="cpu")
        calendar = [pl.col("closed").cast(pl.Float32), pl.col("date").dt.weekday().cast(pl.Float32).alias("weekday"),
                    (pl.date(pl.col("date").dt.year(), 12, 25) - pl.col("date")).dt.total_days().cast(pl.Float32)
                    .alias("to_christmas")]
        keys = ["series_id", pl.col("date").cast(pl.Datetime("ns"))]
        extra = calendar if self.extra else []
        # Past prices are known. Future prices are not, so they appear only in the past.
        price = [pl.col("price").cast(pl.Float32)] if self.extra else []
        past = self.history.select([*keys, pl.col("sales").cast(pl.Float32), *extra, *price]).to_pandas()
        ahead = future.sort("series_id", "date").select([*keys, *extra]).to_pandas() if self.extra else None
        out = self._pipeline.predict_df(past, future_df=ahead, prediction_length=horizon, quantile_levels=QUANTILES,
                                        id_column="series_id", timestamp_column="date", target="sales")
        table = pl.from_pandas(out[["series_id", "date", "0.1", "0.5", "0.9"]])
        return table.select("series_id", pl.col("date").cast(pl.Date), pl.col("0.1").cast(pl.Float64).alias("p10"),
                            pl.col("0.5").cast(pl.Float64).alias("p50"), pl.col("0.9").cast(pl.Float64).alias("p90"))
