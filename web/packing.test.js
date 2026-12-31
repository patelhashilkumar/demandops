import assert from "node:assert/strict";
import { test } from "node:test";
import { BIG, BIG_HOLDS, countBoxes, pack, SMALL } from "./packing.js";

test("big boxes hold ten items and small ones hold one", () => {
	assert.deepEqual(countBoxes(27), { big: 2, small: 7 });
	assert.deepEqual(countBoxes(0.4), { big: 0, small: 0 });
	assert.deepEqual(countBoxes(-3), { big: 0, small: 0 });
});

test("the boxes always add up to the rounded forecast, up to a full shelf", () => {
	for (let items = 0; items <= 89; items += 1) {
		const { big, small } = countBoxes(items);
		assert.equal(big * BIG_HOLDS + small, items);
		assert.equal(pack({ big, small }).length, big + small);
	}
	assert.deepEqual(countBoxes(500), { big: 8, small: 9 });
});

test("no two boxes on a shelf overlap, and none sticks out of it", () => {
	for (let items = 0; items <= 89; items += 1) {
		const boxes = pack(countBoxes(items)).map(({ kind, along, up }) => {
			const size = kind === "big" ? BIG : SMALL;
			return { left: along - size.wide / 2, right: along + size.wide / 2, low: up, high: up + size.tall };
		});
		for (const [i, a] of boxes.entries()) {
			assert.ok(a.left >= -1.45 && a.right <= 1.6 && a.high <= 1.07, `${items}`);
			for (const b of boxes.slice(i + 1)) {
				const apart = a.right <= b.left + 1e-6 || b.right <= a.left + 1e-6 || a.high <= b.low + 1e-6 || b.high <= a.low + 1e-6;
				assert.ok(apart, `${items} items`);
			}
		}
	}
});
