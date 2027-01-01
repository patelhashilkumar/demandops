import assert from "node:assert/strict";
import { test } from "node:test";

test("a small line stays inside its cell, and the forecast goes on where the past ends", async () => {
	globalThis.document = {};
	const { shape } = await import("./wall.js");
	const [past, ahead] = [[0, 5, 10], [4, 2]];
	const before = shape(past, 0, 5, 10);
	const after = shape(ahead, 3, 5, 10);
	for (const [x, y] of [...before, ...after]) assert.ok(x >= 0 && x <= 60 && y >= 0 && y <= 36);
	assert.equal(before[2][1], 2); // the highest day is at the top
	assert.equal(after.at(-1)[0], 60);
	assert.ok(after[0][0] > before[2][0]);
	assert.deepEqual(shape([0, 0], 0, 2, 0).map(([, y]) => y), [34, 34]); // a product that never sold
});
