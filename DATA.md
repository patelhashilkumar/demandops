# The data

**Online Retail II**, Daqing Chen, UCI Machine Learning Repository, [doi.org/10.24432/C5CG6D](https://doi.org/10.24432/C5CG6D). Licence: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Every receipt line of a UK online gift shop from 1 December 2009 to 9 December 2011.

The plan suggested M5. M5 needs a Kaggle account and its competition terms to be accepted by a person, so this open dataset is used instead.

## What was done to it

- Price corrections, lines without a real product, and sales cancelled on the same day were removed. A sale that was cancelled on a later day stays, because nobody could have known. December 2010 is in both sheets, so it is taken from one.
- Lines were added up to daily sales. A day with no line counts as zero sales.
- 100 products were picked by their sales before 2011, so the test period had no say: 34 fast, 33 slow and 33 on-off sellers. The random choice is fixed.
- Saturdays, English bank holidays and Christmas week are marked as closed. Scores ignore them, because a zero on a closed day is easy.
- The result is [`data/daily.parquet`](data/daily.parquet), which is a changed version of the original.

## Six pictures

![Six charts of the sales data](docs/data.png)

## Three facts that matter for forecasting

1. **Most products sell nothing on most days.** On-off sellers have no sale on 84% of open days, and slow sellers on 55%. A single number such as WAPE behaves badly there, so MASE is shown next to it.
2. **A few big orders decide everything.** For the middle product, one day holds 5.9% of two years of sales. The largest day is 3,200 items; the middle day with a sale is 12. No model sees those orders coming.
3. **Christmas is most of the season.** November 2010 sold 2.4 times as much as February 2011. The shop is closed on every Saturday.

The numbers come from `python -m scripts.explore`, saved in [`results/data.json`](results/data.json).

## Why my first dataset was rejected

The first idea was a file called `RetailTrendSense`. It has 10,000 rows, one row a day from 2018 to 2045, and almost every row is a different product: the longest series is 3 rows. Average sales are between 98.9 and 101.8 in every season and the same on holidays. It is random numbers with a retail header, so any model that "works" on it is fooling its author. Checking this took ten minutes and saved the project.
