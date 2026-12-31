/** How many big and small boxes a forecast fills, and where each stands on its shelf. No drawing here. */
export const BIG_HOLDS = 10;
export const BIG = { wide: 0.64, tall: 0.42, deep: 0.98 };
export const SMALL = { wide: 0.29, tall: 0.2, deep: 0.46 };
const COLUMNS = 4;
const ROWS = 2;
export const MOST_BIG = COLUMNS * ROWS;
export const MOST_SMALL = BIG_HOLDS - 1;
const PITCH = 0.68;
const SMALL_PITCH = 0.32;
const SMALL_ROWS = 3;
const START = -(COLUMNS * PITCH) / 2;

/** 27 items are 2 big boxes and 7 small ones. A forecast above 89 fills the whole shelf. */
export function countBoxes(items) {
	const whole = Math.max(0, Math.min(MOST_BIG * BIG_HOLDS + MOST_SMALL, Math.round(items)));
	const big = Math.min(MOST_BIG, Math.floor(whole / BIG_HOLDS));
	return { big, small: whole - big * BIG_HOLDS };
}

/** The middle of the bottom of each box: `along` the shelf from its middle, and `up` from its floor. */
export function pack({ big, small }) {
	const places = [];
	for (let i = 0; i < big; i += 1) {
		places.push({ kind: "big", along: START + (Math.floor(i / ROWS) + 0.5) * PITCH, up: (i % ROWS) * BIG.tall });
	}
	const used = Math.ceil(big / ROWS) * PITCH;
	const isFull = used + Math.ceil(small / SMALL_ROWS) * SMALL_PITCH > COLUMNS * PITCH + 0.01;
	for (let i = 0; i < small; i += 1) {
		// On a full shelf the small boxes stand on top of the big ones, in one row.
		const column = isFull ? i : Math.floor(i / SMALL_ROWS);
		const row = isFull ? 0 : i % SMALL_ROWS;
		places.push({ kind: "small", along: (isFull ? START : START + used) + (column + 0.5) * SMALL_PITCH, up: isFull ? ROWS * BIG.tall : row * SMALL.tall });
	}
	return places;
}
