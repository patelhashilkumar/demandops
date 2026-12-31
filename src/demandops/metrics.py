import numpy as np


def wape(y, yhat) -> float:
    """Total miss as a share of total sales: sum|y - yhat| / sum|y|."""
    y, yhat = np.asarray(y, float), np.asarray(yhat, float)
    total = np.abs(y).sum()
    return float(np.abs(y - yhat).sum() / total) if total else float("nan")


def coverage(y, p10, p90) -> float:
    """How often the real number fell inside the range. The target is 0.80."""
    y = np.asarray(y, float)
    return float(np.mean((y >= np.asarray(p10, float)) & (y <= np.asarray(p90, float))))


def mase(y, yhat, history, season: int = 7) -> float:
    """Miss compared with "same as last week" on past data. Works for products with many zero days."""
    history = np.asarray(history, float)
    scale = np.abs(history[season:] - history[:-season]).mean()
    return float(np.abs(np.asarray(y, float) - np.asarray(yhat, float)).mean() / scale) if scale else float("nan")


def pinball(y, forecast, q: float) -> float:
    gap = np.asarray(y, float) - np.asarray(forecast, float)
    return float(np.mean(np.maximum(q * gap, (q - 1) * gap)))
