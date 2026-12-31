import assert from "node:assert/strict";
import { test } from "node:test";
import { demandAt, suggestStock, targetShare, ticks } from "./stock.js";

const day = { p10: 2, p50: 10, p90: 30 };

test("a costlier shortage means covering more", () => {
	assert.equal(targetShare(3, 1), 0.75);
	assert.equal(targetShare(1, 1), 0.5);
});

test("demand is read between the forecast points, and never beyond them", () => {
	assert.equal(demandAt(0.5, day), 10);
	assert.equal(demandAt(0.7, day), 20);
	assert.equal(demandAt(0.3, day), 6);
	assert.equal(demandAt(0.99, day), 30);
	assert.equal(demandAt(0, day), 2);
});

test("stock is expected demand plus one shared safety amount", () => {
	assert.deepEqual(suggestStock([day], 0.9), { expected: 10, stock: 30 });
	assert.deepEqual(suggestStock([day, day, day, day], 0.9), { expected: 40, stock: 80 });
	assert.deepEqual(suggestStock([day], 0.5), { expected: 10, stock: 10 });
	assert.ok(suggestStock([day], 0.1).stock < 10);
	assert.deepEqual(suggestStock([{ p10: 0, p50: 0, p90: 0 }], 0.9), { expected: 0, stock: 0 });
});

test("axis values are round and cover the highest point", () => {
	assert.deepEqual(ticks(37), [0, 10, 20, 30, 40]);
	assert.deepEqual(ticks(0), [0, 0.5, 1]);
	assert.ok(ticks(1234).at(-1) >= 1234);
});
