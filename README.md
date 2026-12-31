# DemandOps

A retail forecast that scores itself every week and only changes model when a new one wins.

**Live:** https://demandops.your-people.workers.dev (no login)

![The dashboard: a four-week forecast, a stock suggestion and weekly scores](docs/screenshot.png)

## Do new forecasting models beat the old ones?

Only just. Chronos-2, a model that was trained on other people's data and never on this shop, is level with LightGBM, which learned from this shop. Both beat "same as this weekday last week" by a third.

| Model | Miss as a share of sales (WAPE) | MASE | Days inside the 80% range | Seconds per 100 products |
| --- | --- | --- | --- | --- |
| Same weekday last week | 123% | 0.83 | 80% | 0.1 |
| LightGBM | 85% | 0.55 | 80% | 1.7 |
| Chronos-2 | 84% | 0.55 | 72% | 3.4 |
| Chronos-2 with extra columns | 84% | 0.55 | 74% | 16.0 |

100 products, four weeks ahead, six past periods from January to June 2011, tested in time order. Lower WAPE and MASE are better. The range should hold 80% of days. Source: [`results/models.json`](results/models.json).

What I take from it:

- **A gap of one point is not a win.** The weekly job asks a challenger to be at least 2% better before it replaces the champion.
- **LightGBM has the more honest range.** Chronos-2 is too sure of itself: its 80% range held 72% of days, while LightGBM's held 80%.
- **Extra columns were not worth it.** Price and closed days made Chronos-2 five times slower for no real gain.
- **Chronos-2 may have seen this shop before.** A [later paper](https://arxiv.org/html/2612.44281v1) whose training list closely follows that of the first Chronos includes both UCI retail datasets. I could not confirm this for Chronos-2. If it is true, its score here is too good.

## What happens every week

```text
one more week of sales > check > score last week's forecast > has a product group shifted?
   > compare three models on the last four weeks > promote only a clear winner > publish
```

GitHub Actions runs this each Monday and commits the result to `published/`. The page reads those files directly with DuckDB in the browser, so there is no server. If GitHub cannot be reached, the page uses its own saved copy.

The sales are from 2009 to 2011, so this is a **replay**: each real week moves the shop one week forward. It began on 12 June 2011 and ends in November 2011, after 17 more weeks.

**Does the alarm work?** Replaying 20 normal weeks gave a false alarm in 2 of them. When I cut the sales of all fast sellers by 40%, the alarm came after 3 weeks. I tried twelve ways of measuring a shift and chose this one after seeing those results, so expect it to do a little worse on new data. Source: [`results/drift.json`](results/drift.json).

**How much to stock?** Decide what running out costs compared with an unsold item. With 3 to 1, cover 3 ÷ (3 + 1) = 75% of possible demand. The stock is the sum of the 7 middle forecasts, plus the square root of the 7 squared daily safety amounts.

## What fails

All three are from the forecast of 11 July to 7 August 2011 ([`results/failures.json`](results/failures.json)).

1. **Big orders.** On 4 August someone bought 624 "Red toadstool led night light". The forecast was 18, and the top of the range was 127.
2. **Rare sellers look dead.** For 15 products the forecast added up to about zero, but 518 were sold. 227 of those were one item, a pink stitched wall clock. For the same reason, the middle forecasts added up are lower than average sales.
3. **The range is too narrow.** It should hold 80% of days and held 75%, so the stock suggestion is a little low.

Also not handled: a new product with no history, and prices planned for the future (the last known price is used).

## A leak that a review found

The first version removed every sale that was later cancelled, even when the cancellation came weeks after. That let the future change the past. An independent review of the code found it. Now a cancellation only counts on the day of the sale itself, all results were measured again, and the ranking of the models did not change.

## Run it

You need [uv](https://docs.astral.sh/uv/) and Node 24.

```bash
npm install && npm run dev                                # the dashboard, one command
uv sync --extra foundation                                # the models
PYTHONPATH=src uv run --extra foundation python -m scripts.measure   # repeat every result
```

The other commands are in [AGENTS.md](AGENTS.md). [DATA.md](DATA.md) describes the data, and why the first dataset I had was thrown away.

## Changes from the plan

- M5 needs a person to accept Kaggle's terms, so the open UCI data is used.
- Results are committed to this repository and not to a Hugging Face Dataset, because that needs an account token.
- Only one foundation model is compared.

## Credits

Data: Online Retail II by Daqing Chen, UCI Machine Learning Repository, CC BY 4.0. Model: [Chronos-2](https://huggingface.co/amazon/chronos-2) by Amazon, Apache 2.0. Code: MIT.
