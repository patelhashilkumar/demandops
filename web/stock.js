/** Pure sums for the page. No DOM. Tested by web/stock.test.js. */

/**
 * The share of days' demand worth covering. If running out costs three times as much as holding one
 * unsold item, cover 3 / (3 + 1) = 75%.
 */
export function targetShare(costTooLittle, costTooMuch) {
	return costTooLittle / (costTooLittle + costTooMuch);
}

/** Demand at a given share, read off the straight lines between p10, p50 and p90. */
export function demandAt(share, { p10, p50, p90 }) {
	const s = Math.min(0.9, Math.max(0.1, share));
	return s <= 0.5 ? p10 + ((s - 0.1) / 0.4) * (p50 - p10) : p50 + ((s - 0.5) / 0.4) * (p90 - p50);
}

/** The middle forecasts added up, plus one safety amount. That sum is below the average sales of rare sellers. Good and bad days partly cancel out. */
export function suggestStock(days, share) {
	const expected = days.reduce((sum, day) => sum + day.p50, 0);
	const extra = Math.sqrt(days.reduce((sum, day) => sum + (demandAt(share, day) - day.p50) ** 2, 0));
	return { expected: Math.round(expected), stock: Math.max(0, Math.ceil(expected + (share >= 0.5 ? extra : -extra))) };
}

/** Round, evenly spaced axis values from 0 to at least `highest`. */
export function ticks(highest) {
	const rough = Math.max(highest, 1) / 4;
	const power = 10 ** Math.floor(Math.log10(rough));
	const step = [1, 2, 5, 10].find((n) => n * power >= rough) * power;
	return Array.from({ length: Math.ceil(Math.max(highest, 1) / step) + 1 }, (_, i) => Number((i * step).toFixed(6)));
}
