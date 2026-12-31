from datetime import date, timedelta

import numpy as np
import polars as pl
import pytest


def make_sales(products=6, days=400, seed=0) -> pl.DataFrame:
    """Made-up sales with a weekly pattern. Closed every Saturday."""
    rng, start, rows = np.random.default_rng(seed), date(2010, 1, 4), []
    for i in range(products):
        for d in range(days):
            day = start + timedelta(days=d)
            closed = day.weekday() == 5
            sales = 0.0 if closed else float(rng.poisson(5 * (i + 1) * (1.5 if day.weekday() < 2 else 1)))
            rows.append((f"P{i}", day, sales, 2.5 + i, closed, ["fast", "slow", "on-off"][i % 3]))
    return pl.DataFrame(rows, schema=["series_id", "date", "sales", "price", "closed", "group"], orient="row")


@pytest.fixture
def sales():
    return make_sales()
