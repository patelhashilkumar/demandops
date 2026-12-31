from datetime import date, datetime

import polars as pl

from demandops import data


def lines(*rows):
    names = ["Invoice", "StockCode", "Description", "Quantity", "InvoiceDate", "Price", "Customer ID", "Country"]
    return pl.DataFrame(rows, schema=names, orient="row", infer_schema_length=None)


def line(code="12345", qty=5, day=1, price=2.0, customer=1.0, invoice="500", hour=9):
    return (invoice, code, "x", qty, datetime(2011, 3, day, hour), price, customer, "UK")


def test_fees_free_items_and_repeats_are_dropped():
    out = data.clean(lines(line(), line(), line(code="POST"), line(code="M"), line(price=0.0, qty=9)))
    assert out["Quantity"].to_list() == [5]


def test_a_sale_cancelled_the_same_day_is_not_a_sale():
    out = data.clean(lines(
        line(qty=74215, invoice="1"), line(qty=-74215, invoice="C2", hour=10),  # cancelled an hour later
        line(qty=5, invoice="3"), line(qty=5, invoice="4", hour=11), line(qty=-5, invoice="C5", hour=12)))
    assert out["InvoiceDate"].dt.hour().to_list() == [9]  # two orders of 5, the later one sent back


def test_a_later_cancellation_never_changes_the_past():
    first = [line(qty=5, invoice="1", day=1), line(qty=7, invoice="2", day=2)]
    later = [line(qty=-5, invoice="C3", day=9), line(qty=5, invoice="4", day=12)]
    now = data.clean(lines(*first))
    then = data.clean(lines(*first, *later)).filter(pl.col("date") <= date(2011, 3, 2))
    assert then.equals(now)


def test_a_cancellation_does_not_remove_a_sale_made_after_it():
    out = data.clean(lines(line(qty=-5, invoice="C1", hour=9), line(qty=5, invoice="2", hour=12)))
    assert out["Quantity"].to_list() == [5]


def test_days_without_a_sale_become_zero_and_keep_the_last_price():
    out = data.to_daily(data.clean(lines(line(day=1, price=2.0), line(day=4, price=3.0, invoice="9"))))
    assert out["sales"].to_list() == [5, 0, 0, 5]
    assert out["price"].to_list() == [2, 2, 2, 3]


def test_closed_days_include_an_easter_that_moves():
    assert data.is_closed(date(2011, 4, 22)) and data.is_closed(date(2010, 4, 2))  # Good Friday
    assert data.is_closed(date(2011, 12, 27)) and data.is_closed(date(2011, 6, 4))
    assert not data.is_closed(date(2011, 4, 20))


def test_problems_are_found(sales):
    assert data.problems(sales) == []
    assert "missing days" in data.problems(sales.filter(pl.col("date") != date(2010, 3, 3)))[0]
    assert data.problems(pl.concat([sales, sales.head(1)]))
    negative = sales.with_columns(pl.when(pl.col("date") == date(2010, 3, 3)).then(-1.0).otherwise("sales").alias("sales"))
    assert "sales" in data.problems(negative)[0]
