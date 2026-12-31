"""Draws six charts of the data and prints the facts behind them. python -m scripts.explore"""

import json
from pathlib import Path

import matplotlib
import polars as pl

from demandops import data as sales_data

matplotlib.use("Agg")
import matplotlib.dates as mdates
import matplotlib.pyplot as plt

INK, BLUE = "#1d2733", "#1f58a8"


def main() -> None:
    daily = sales_data.load()
    open_days = daily.filter(~pl.col("closed"))
    total = open_days.group_by("date").agg(pl.col("sales").sum()).sort("date")
    weekday = open_days.group_by(pl.col("date").dt.weekday().alias("d")).agg(pl.col("sales").mean()).sort("d")
    month = open_days.group_by(pl.col("date").dt.truncate("1mo").alias("m")).agg(pl.col("sales").sum()).sort("m")
    zero = open_days.group_by("series_id", "group").agg((pl.col("sales") == 0).mean().alias("zero"), pl.col("sales").mean().alias("mean"))
    top = zero.sort("mean", descending=True)["series_id"][0]
    one = open_days.filter(pl.col("series_id") == top).sort("date")
    sold = open_days.filter(pl.col("sales") > 0)["sales"]
    biggest_day_share = open_days.group_by("series_id").agg((pl.col("sales").max() / pl.col("sales").sum()).alias("s"))["s"]

    plt.rcParams.update({"font.size": 9, "axes.spines.top": False, "axes.spines.right": False, "axes.edgecolor": INK})
    figure, axes = plt.subplots(3, 2, figsize=(10, 9), constrained_layout=True)
    a, b, c, d, e, f = axes.flat
    a.plot(total["date"], total["sales"], color=BLUE, lw=0.8)
    a.set_title("All 100 products, items sold a day")
    b.bar([["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i - 1] for i in weekday["d"]], weekday["sales"], color=BLUE)
    b.set_title("Average items per product, by weekday")
    c.bar(month["m"], month["sales"], width=25, color=BLUE)
    c.set_title("Items sold a month")
    names = ["fast", "slow", "on-off"]
    d.bar(names, [zero.filter(pl.col("group") == g)["zero"].mean() * 100 for g in names], color=BLUE)
    d.set_title("Days with no sale, % (by product group)")
    e.hist(sold.clip(upper_bound=100), bins=50, color=BLUE)
    e.set_title("Items on a day with a sale (100 means 100 or more)")
    f.plot(one["date"], one["sales"], color=BLUE, lw=0.8)
    f.set_title(f"One best seller, {top}: spikes from big orders")
    for axis in (a, c, f):
        axis.xaxis.set_major_formatter(mdates.ConciseDateFormatter(axis.xaxis.get_major_locator()))
    Path("docs").mkdir(exist_ok=True)
    figure.savefig("docs/data.png", dpi=110)

    by_month = dict(zip(month["m"].dt.strftime("%Y-%m").to_list(), month["sales"].to_list(), strict=True))
    facts = {
        "products": daily["series_id"].n_unique(), "first_day": str(daily["date"].min()), "last_day": str(daily["date"].max()),
        "zero_days_share": {g: round(zero.filter(pl.col("group") == g)["zero"].mean(), 3) for g in names},
        "november_2010_vs_february_2011": round(by_month["2010-11"] / by_month["2011-02"], 2),
        "median_sale_day": sold.median(), "largest_sale_day": sold.max(),
        "median_share_of_all_sales_on_one_day": round(biggest_day_share.median(), 3),
        "closed_days_share": round(daily.select(pl.col("closed").mean()).item(), 3),
        "closed_saturdays": round(daily.filter(pl.col("date").dt.weekday() == 6)["closed"].mean(), 3),
    }
    Path("results/data.json").write_text(json.dumps(facts, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(facts))


if __name__ == "__main__":
    main()
