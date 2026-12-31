from datetime import date, timedelta

import polars as pl
import pytest
from conftest import make_sales

from demandops import ops
from demandops.models.naive import SeasonalNaive

START = date(2010, 9, 5)


@pytest.fixture
def folder(tmp_path, monkeypatch):
    monkeypatch.setattr(ops, "REPLAY_START", START)
    return tmp_path / "published"


class Level:
    """Always forecasts one share of each product's recent average."""

    def __init__(self, name, share, fail=False):
        self.name, self.share, self.fail = name, share, fail

    def fit(self, history):
        self.level = history.group_by("series_id").agg(pl.col("sales").tail(28).mean().alias("level"))

    def predict(self, horizon, future):
        if self.fail:
            raise RuntimeError("out of memory")
        table = future.join(self.level, on="series_id").with_columns((pl.col("level") * self.share).alias("p50"))
        return table.select("series_id", "date", (pl.col("p50") * 0.5).alias("p10"), "p50", (pl.col("p50") * 1.5).alias("p90"))


def test_a_tie_or_a_tiny_win_keeps_the_champion():
    assert not ops.promote(0.50, 0.50)
    assert not ops.promote(0.50, 0.495)
    assert not ops.promote(0.50, float("nan"))
    assert ops.promote(0.50, 0.45)


def test_the_better_model_becomes_champion_and_stays(folder):
    models = [Level("bad", 3.0), Level("good", 1.15)]
    sales = make_sales(days=330)
    first = ops.run_week(models, sales, folder)
    assert first["champion"] == "good"
    second = ops.run_week(models, sales, folder)
    assert second["champion"] == "good" and not second["weeks"][-1]["promoted"]
    assert second["weeks"][-1]["today"] == (START + timedelta(days=7)).isoformat()
    assert second["weeks"][-1]["wape"] > 0


def test_a_run_that_fails_half_way_publishes_nothing(folder):
    sales = make_sales(days=330)
    ops.run_week([Level("good", 1.15)], sales, folder)
    before = {p.name: p.read_bytes() for p in folder.iterdir()}
    with pytest.raises(RuntimeError):
        ops.run_week([Level("good", 1.15), Level("broken", 1, fail=True)], sales, folder)
    assert {p.name: p.read_bytes() for p in folder.iterdir()} == before
    assert [p.name for p in folder.parent.iterdir()] == ["published"]


def test_a_failure_while_writing_keeps_the_old_files(folder, monkeypatch):
    sales = make_sales(days=330)
    ops.run_week([Level("good", 1.15)], sales, folder)
    before = (folder / "state.json").read_bytes()
    monkeypatch.setattr(ops.json, "dumps", lambda *a, **k: (_ for _ in ()).throw(OSError("disk full")))
    with pytest.raises(OSError, match="disk full"):
        ops.run_week([Level("good", 1.15)], sales, folder)
    assert (folder / "state.json").read_bytes() == before


def test_a_missing_week_of_data_stops_the_run(folder):
    sales = make_sales(days=330)
    gap = sales.filter(~pl.col("date").is_between(START - timedelta(days=20), START - timedelta(days=14)))
    with pytest.raises(ValueError, match="missing days"):
        ops.run_week([SeasonalNaive()], gap, folder)
    assert not folder.exists()


def test_the_replay_ends_quietly_when_the_data_ends(folder):
    sales = make_sales(days=250)
    states = [ops.run_week([SeasonalNaive()], sales, folder) for _ in range(4)]
    assert states[-1].get("finished")


def test_a_group_that_moves_alone_is_noticed_but_a_season_is_not():
    sales = make_sales(products=30, days=330)
    end = START + timedelta(days=28)
    recent = pl.col("date") > START

    def scaled(rows, share):
        return sales.with_columns(pl.when(recent & rows).then(pl.col("sales") * share).otherwise("sales").alias("sales"))

    assert ops.shifted_groups(ops.input_shift(sales, end), end) == []
    assert ops.shifted_groups(ops.input_shift(scaled(pl.lit(True), 1.8), end), end) == []  # everything grows
    fallen = ops.input_shift(scaled(pl.col("group") == "fast", 0.6), end)
    assert "fast" in ops.shifted_groups(fallen, end) and fallen["fast"] < 0
    assert ops.shifted_groups(fallen, date(2010, 12, 20)) == []  # not judged around Christmas


def test_an_error_alert_needs_history_and_a_clear_jump():
    assert not ops.error_jumped([0.5, 0.5], 5.0)
    assert not ops.error_jumped([0.5, 0.6, 0.7, 0.5], 0.8)
    assert ops.error_jumped([0.5, 0.6, 0.7, 0.5], 0.9)


class Spoiled(Level):
    """A model whose answer is not whole."""

    def __init__(self, how):
        super().__init__("spoiled", 1.0)
        self.how = how

    def predict(self, horizon, future):
        table = super().predict(horizon, future)
        if self.how == "half the products":
            return table.filter(pl.col("series_id").is_in(table["series_id"].unique().sort()[: table["series_id"].n_unique() // 2].implode()))
        if self.how == "short":
            return table.filter(pl.col("date") < table["date"].max())
        if self.how == "twice":
            return pl.concat([table, table.head(1)])
        return table.with_columns(pl.when(pl.col("date").dt.weekday() == 3).then(float("nan")).otherwise("p50").alias("p50"))


@pytest.mark.parametrize("how", ["half the products", "short", "twice", "not a number"])
def test_a_partial_or_broken_forecast_is_never_published(folder, how):
    with pytest.raises(ValueError, match="nothing published"):
        ops.run_week([Spoiled(how)], make_sales(days=330), folder)
    assert not folder.exists()


def test_a_challenger_cannot_win_by_skipping_products(folder):
    sales = make_sales(days=330)
    state = ops.run_week([Level("whole", 1.15), Spoiled("half the products")], sales, folder)
    assert state["champion"] == "whole"
    assert state["weeks"][-1]["scores"]["spoiled"] is None


def test_the_replay_stops_while_a_whole_forecast_still_fits(folder):
    last = START + timedelta(days=27)
    sales = make_sales(days=330).filter(pl.col("date") <= last)
    assert ops.run_week([Level("good", 1.15)], sales, folder)["finished"]
    assert not folder.exists()


def test_the_old_forecast_comes_back_when_the_swap_fails(folder, monkeypatch):
    sales = make_sales(days=330)
    ops.run_week([Level("good", 1.15)], sales, folder)
    before = {p.name: p.read_bytes() for p in folder.iterdir()}
    real, calls = ops.os.replace, []

    def second_fails(a, b):
        calls.append(a)
        if len(calls) == 2:
            raise PermissionError("in use")
        real(a, b)

    monkeypatch.setattr(ops.os, "replace", second_fails)
    with pytest.raises(PermissionError):
        ops.run_week([Level("good", 1.15)], sales, folder)
    assert {p.name: p.read_bytes() for p in folder.iterdir()} == before
