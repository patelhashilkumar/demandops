"""Turns two years of shop receipts into daily sales for 100 products.

One row for each product and day: series_id, date, sales, price, closed, group.
"""

import json
import zipfile
from datetime import date, timedelta
from pathlib import Path

import holidays
import pandera.polars as pa
import polars as pl

URL = "https://archive.ics.uci.edu/static/public/502/online+retail+ii.zip"
ZIP = Path("data/raw/online_retail_ii.zip")
DAILY = Path("data/daily.parquet")
NAMES = Path("data/products.json")
SECOND_SHEET_FROM = date(2010, 12, 1)  # both sheets contain 1 to 9 December 2010
PICK_UNTIL = date(2010, 12, 31)  # products are chosen without looking at the test period
PER_GROUP = {"fast": 34, "slow": 33, "on-off": 33}

DailySales = pa.DataFrameSchema(
    {
        "series_id": pa.Column(pl.String),
        "date": pa.Column(pl.Date),
        "sales": pa.Column(pl.Float64, pa.Check.ge(0)),
        "price": pa.Column(pl.Float64, pa.Check.gt(0)),
        "closed": pa.Column(pl.Boolean),
        "group": pa.Column(pl.String, pa.Check.isin(list(PER_GROUP))),
    },
    unique=["series_id", "date"],
    strict=True,
)


def is_closed(day: date) -> bool:
    """Days a planner would have known about: Saturdays, bank holidays, Easter weekend and Christmas week."""
    if day.weekday() == 5 or day in holidays.country_holidays("GB", subdiv="ENG", years=day.year):
        return True
    easter = next(d for d, name in holidays.country_holidays("GB", subdiv="ENG", years=day.year).items()
                  if name == "Good Friday") + timedelta(days=2)
    return day == easter or (day.month, day.day) >= (12, 24) or (day.month, day.day) <= (1, 3)


def read_lines(path: Path = ZIP) -> pl.DataFrame:
    with zipfile.ZipFile(path) as archive:
        book = archive.read("online_retail_II.xlsx")
    types = {"Invoice": pl.String, "StockCode": pl.String}
    first, second = (pl.read_excel(book, sheet_name=name, schema_overrides=types)
                     for name in ("Year 2009-2010", "Year 2010-2011"))
    return pl.concat([first.filter(pl.col("InvoiceDate").dt.date() < SECOND_SHEET_FROM), second])


def clean(lines: pl.DataFrame) -> pl.DataFrame:
    """Drops repeated lines, fees and postage, and sales that were cancelled later on the same day.

    An order that was cancelled on another day stays: on the day itself it was real demand, and nobody could have
    known. Taking it out would let the future change the past.
    """
    lines = lines.unique(maintain_order=True).filter(
        pl.col("StockCode").str.contains(r"^\d{5}"), pl.col("Price") > 0,
    ).with_columns(
        pl.col("InvoiceDate").dt.date().alias("date"), pl.col("Quantity").abs().alias("size"),
        pl.col("StockCode").str.to_uppercase().alias("series_id"),
    ).with_row_index("row")
    same = ["Customer ID", "series_id", "size", "date"]
    back = lines.filter(pl.col("Quantity") < 0, pl.col("Customer ID").is_not_null()).sort("InvoiceDate")
    sold = lines.filter(pl.col("Quantity") > 0).sort("InvoiceDate")
    pairs = back.select([*same, "InvoiceDate"]).join(sold.select([*same, "InvoiceDate", "row"]), on=same, suffix="_sold")
    gone: set[int] = set()
    for _, group in pairs.filter(pl.col("InvoiceDate_sold") <= pl.col("InvoiceDate")).group_by([*same, "InvoiceDate"], maintain_order=True):
        # Each cancellation takes back the latest sale before it that is still there.
        gone |= set([r for r in group.sort("InvoiceDate_sold", descending=True)["row"].unique(maintain_order=True) if r not in gone][:1])
    return sold.filter(~pl.col("row").is_in(list(gone))).drop("row")


def to_daily(sold: pl.DataFrame) -> pl.DataFrame:
    """Adds a zero for every day without a sale. The price is the last one charged on or before the day."""
    daily = sold.group_by("series_id", "date").agg(
        pl.col("Quantity").sum().cast(pl.Float64).alias("sales"), pl.col("Price").median().alias("price"))
    days = pl.date_range(sold["date"].min(), sold["date"].max(), eager=True).alias("date").to_frame()
    grid = daily.select("series_id").unique().join(days, how="cross")
    closed = pl.DataFrame({"date": days["date"], "closed": [is_closed(d) for d in days["date"]]})
    return (grid.join(daily, on=["series_id", "date"], how="left").join(closed, on="date")
            .sort("series_id", "date")
            .with_columns(pl.col("sales").fill_null(0),
                          pl.col("price").forward_fill().backward_fill().over("series_id")))


def pick(daily: pl.DataFrame) -> pl.DataFrame:
    """100 products, grouped by how often they sold in the first 13 months."""
    past = daily.filter(pl.col("date") <= PICK_UNTIL, ~pl.col("closed"))
    share = past.group_by("series_id").agg((pl.col("sales") > 0).mean().alias("days_sold"), pl.col("sales").sum())
    group = (pl.when(pl.col("days_sold") >= 0.8).then(pl.lit("fast"))
             .when(pl.col("days_sold").is_between(0.4, 0.6)).then(pl.lit("slow"))
             .when(pl.col("days_sold").is_between(0.1, 0.25)).then(pl.lit("on-off")).alias("group"))
    grouped = share.with_columns(group).drop_nulls("group").sort("series_id")
    chosen = pl.concat([
        grouped.filter(pl.col("group") == name).sample(count, seed=7).select("series_id", "group")
        for name, count in PER_GROUP.items()])
    return daily.join(chosen, on="series_id").sort("series_id", "date").select(list(DailySales.columns))


def problems(daily: pl.DataFrame) -> list[str]:
    """Plain-language problems. An empty list means the data can be used."""
    found = []
    try:
        DailySales.validate(daily, lazy=True)
    except pa.errors.SchemaErrors as error:
        found += [f"{row['column']}: {row['check']}" for row in error.failure_cases.iter_rows(named=True)][:20]
    span = daily.group_by("series_id").agg(
        ((pl.col("date").max() - pl.col("date").min()).dt.total_days() + 1 - pl.col("date").n_unique()).alias("gaps"))
    found += [f"{r['series_id']}: {r['gaps']} missing days" for r in span.filter(pl.col("gaps") > 0).to_dicts()]
    return found


def product_names(lines: pl.DataFrame, wanted: list[str]) -> dict[str, str]:
    """The description used most often for each product, in normal capitals."""
    rows = (lines.with_columns(pl.col("StockCode").str.to_uppercase().alias("id"), pl.col("Description").str.strip_chars())
            .filter(pl.col("id").is_in(wanted), pl.col("Price") > 0, pl.col("Description").str.len_chars() > 5)
            .group_by("id", "Description").len().sort("len", "Description", descending=True).unique("id", keep="first"))
    return {r["id"]: r["Description"].capitalize() for r in rows.sort("id").to_dicts()}


def load(path: Path = DAILY) -> pl.DataFrame:
    if not path.exists():
        lines = read_lines()
        daily = pick(to_daily(clean(lines)))
        if issues := problems(daily):
            raise ValueError("; ".join(issues))
        path.parent.mkdir(parents=True, exist_ok=True)
        daily.write_parquet(path)
        names = product_names(lines, daily["series_id"].unique().to_list())
        NAMES.write_text(json.dumps(names, indent=0, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    return pl.read_parquet(path)
