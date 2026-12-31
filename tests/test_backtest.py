from datetime import date, timedelta

import numpy as np
import polars as pl
import pytest
from conftest import make_sales

from demandops.backtest import backtest, forecast_at, summarise
from demandops.metrics import coverage, mase, pinball, wape
from demandops.models.lgbm import LightGbm
from demandops.models.naive import SeasonalNaive

CUTOFF = date(2010, 12, 1)


def chronos(extra):
    pytest.importorskip("chronos")
    from demandops.models.chronos import Chronos

    return Chronos(extra)


MODELS = {"naive": SeasonalNaive, "lgbm": lambda: LightGbm(rounds=20),
          "chronos": lambda: chronos(False), "chronos-extra": lambda: chronos(True)}


@pytest.mark.parametrize("name", MODELS)
def test_changing_the_future_does_not_change_the_forecast(name):
    sales = make_sales()
    model = MODELS[name]()
    honest = forecast_at(model, sales, CUTOFF)
    later = pl.col("date") > CUTOFF
    spoiled = sales.with_columns(
        pl.when(later).then(999999.0).otherwise(pl.col(c)).alias(c) for c in ("sales", "price"))
    assert forecast_at(MODELS[name](), spoiled, CUTOFF).equals(honest)


@pytest.mark.parametrize("name", MODELS)
def test_every_forecast_is_complete_ordered_and_zero_when_closed(name, sales):
    out = forecast_at(MODELS[name](), sales, CUTOFF)
    assert len(out) == 6 * 28
    assert out["date"].min() == CUTOFF + timedelta(days=1)
    assert (out["p10"] <= out["p50"]).all() and (out["p50"] <= out["p90"]).all() and (out["p10"] >= 0).all()
    assert out.filter(pl.col("date").dt.weekday() == 6)["p90"].sum() == 0
    assert out.null_count().sum_horizontal().item() == 0


def test_same_weekday_last_week():
    days = [date(2011, 1, 3) + timedelta(days=i) for i in range(77)]
    values = [float(i) for i in range(63)] + [0.0] * 14
    table = pl.DataFrame({"series_id": "A", "date": days, "sales": values, "price": 1.0, "closed": False, "group": "fast"})
    out = forecast_at(SeasonalNaive(), table, days[62], horizon=14)
    assert out["p50"].to_list() == [56, 57, 58, 59, 60, 61, 62] * 2


def test_metrics_on_examples_worked_by_hand():
    assert wape([10, 0, 10], [8, 1, 13]) == pytest.approx(6 / 20)
    assert np.isnan(wape([0, 0], [1, 1]))
    assert coverage([1, 5, 9, 10], [0, 0, 0, 0], [4, 5, 8, 10]) == 0.75
    assert mase([4, 6], [5, 5], [1, 3, 2, 5], season=1) == pytest.approx(1 / 2)
    assert pinball([10], [8], 0.9) == pytest.approx(1.8)
    assert pinball([8], [10], 0.9) == pytest.approx(0.2)


def test_summary_ignores_closed_days(sales):
    results = backtest(SeasonalNaive(), sales, [CUTOFF])
    assert results.height == 6 * 28
    score = summarise(results, sales)
    assert 0 < score["wape"] < 1 and 0.6 < score["coverage"] <= 1 and score["mase"] > 0


def test_a_new_product_gets_a_forecast(sales):
    new = sales.filter((pl.col("series_id") != "P1") | (pl.col("date") > CUTOFF - timedelta(days=70)))
    for model in (SeasonalNaive(), LightGbm(rounds=20)):
        out = forecast_at(model, new, CUTOFF)
        assert out.filter(pl.col("series_id") == "P1").height == 28
        assert out["p50"].is_finite().all()
