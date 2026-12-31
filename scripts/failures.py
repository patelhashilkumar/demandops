"""Finds where the published forecast went most wrong, now that the replay knows what happened.

PYTHONPATH=src python -m scripts.failures
"""

import json
from pathlib import Path

import polars as pl

from demandops import data as sales_data


def main() -> None:
    forecast = pl.read_parquet("published/forecast.parquet")
    names = json.loads(Path("published/products.json").read_text(encoding="utf-8"))
    seen = forecast.join(sales_data.load().select("series_id", "date", "sales", "closed", "group"), on=["series_id", "date"])
    seen = seen.filter(~pl.col("closed")).with_columns((pl.col("sales") - pl.col("p50")).abs().alias("miss"))
    day = seen.sort("miss", descending=True).row(0, named=True)
    total = seen.group_by("series_id", "group").agg(
        pl.col("sales").sum(), pl.col("p50").sum(), pl.col("miss").sum(),
        pl.col("sales").is_between(pl.col("p10"), pl.col("p90")).mean().alias("covered"))
    over = total.with_columns((pl.col("p50") - pl.col("sales")).alias("over")).sort("over", descending=True).row(0, named=True)
    zero = total.filter(pl.col("p50") < 1, pl.col("sales") > 0).sort("sales", descending=True)
    out = {
        "forecast_from": str(forecast["date"].min()), "to": str(forecast["date"].max()),
        "worst_day": {"product": names[day["series_id"]], "date": str(day["date"]), "sold": day["sales"],
                      "forecast": round(day["p50"], 1), "top_of_range": round(day["p90"], 1)},
        "most_over": {"product": names[over["series_id"]], "sold": over["sales"], "forecast": round(over["p50"], 1)},
        "forecast_nothing_but_sold": {"products": zero.height, "items": zero["sales"].sum(),
                                      "largest": {"product": names[zero["series_id"][0]], "sold": zero["sales"][0]} if zero.height else None},
        "days_inside_the_80_percent_range": round(seen.select(pl.col("sales").is_between(pl.col("p10"), pl.col("p90")).mean()).item(), 3),
    }
    Path("results/failures.json").write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(out, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
