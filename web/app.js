import * as duckdb from "https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.32.0/+esm";
import { suggestStock, targetShare, ticks } from "./stock.js";

// The page works without its movement, so a failure there must not stop anything.
let moves = {};
import("./motion.js").then((loaded) => (moves = loaded), (error) => console.warn("No movement here", error));

const LIVE = "https://raw.githubusercontent.com/patelhashilkumar/demandops/main/published/";
const SAVED = new URL("./data/", import.meta.url).href;
const FILES = ["state.json", "products.json", "forecast.parquet", "recent.parquet"];
const DAYS_TO_STOCK = 7;
const DAYS_SHOWN = 56;
const STALE_DAYS = 10;
const DAY_MS = 1100;
const SVG = "http://www.w3.org/2000/svg";
const HEIGHT = 320;
const PAD = { top: 10, right: 8, bottom: 24, left: 40 };
const $ = (id) => document.getElementById(id);

/** The newest weekly run, or the copy saved with this page when GitHub cannot be reached. */
async function getFiles(base) {
	const answers = await Promise.all(FILES.map((name) => fetch(base + name, { cache: "no-cache" })));
	if (answers.some((answer) => !answer.ok)) {
		throw new Error("missing file");
	}
	const [state, products, forecast, recent] = await Promise.all([
		answers[0].json(),
		answers[1].json(),
		answers[2].arrayBuffer(),
		answers[3].arrayBuffer(),
	]);
	return { state, products, forecast, recent };
}

async function openDatabase(files) {
	const bundle = await duckdb.selectBundle(duckdb.getJsDelivrBundles());
	// Browsers do not start a worker from another site, so this small local one loads it.
	const start = URL.createObjectURL(
		new Blob([`importScripts("${bundle.mainWorker}");`], { type: "text/javascript" }),
	);
	const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), new Worker(start));
	await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
	for (const name of ["forecast", "recent"]) {
		await db.registerFileBuffer(`${name}.parquet`, new Uint8Array(files[name]));
	}
	return db.connect();
}

function draw(tag, attributes, text) {
	const element = document.createElementNS(SVG, tag);
	for (const [name, value] of Object.entries(attributes)) {
		element.setAttribute(name, value);
	}
	if (text !== undefined) {
		element.textContent = text;
	}
	return element;
}

/** A frame with a y axis from zero and a few date labels. Returns the picture and its two scales. */
function frame(box, dates, highest, label, format = String) {
	const width = Math.max(280, box.clientWidth);
	const marks = ticks(highest);
	const x = (i) => PAD.left + (i / Math.max(1, dates.length - 1)) * (width - PAD.left - PAD.right);
	const y = (value) => PAD.top + (1 - value / marks.at(-1)) * (HEIGHT - PAD.top - PAD.bottom);
	const picture = draw("svg", { viewBox: `0 0 ${width} ${HEIGHT}`, height: HEIGHT, role: "img", "aria-label": label });
	for (const mark of marks) {
		picture.append(
			draw("line", { class: "grid", x1: PAD.left, x2: width - PAD.right, y1: y(mark), y2: y(mark) }),
			draw("text", { x: PAD.left - 6, y: y(mark) + 4, "text-anchor": "end" }, format(mark)),
		);
	}
	const count = Math.max(1, Math.min(6, Math.floor(width / 110), dates.length - 1));
	for (let n = 0; n <= count; n += 1) {
		const i = Math.round((n / count) * (dates.length - 1));
		picture.append(
			draw(
				"text",
				{ x: x(i), y: HEIGHT - 6, "text-anchor": n === 0 ? "start" : n === count ? "end" : "middle" },
				new Date(dates[i]).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }),
			),
		);
	}
	box.replaceChildren(picture);
	return { picture, x, y };
}

const path = (points) => points.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)} ${py.toFixed(1)}`).join("");
const percent = (value) => `${Math.round(value * 100)}%`;

function showProduct(name, past, ahead) {
	const dates = [...past, ...ahead].map((row) => row.date);
	const highest = Math.max(...past.map((row) => row.sales), ...ahead.map((row) => row.p90));
	const { picture, x, y } = frame($("chart"), dates, highest, `Daily sales of ${name}, then a forecast for ${ahead.length} days`);
	const at = (i) => x(past.length + i);
	const top = ahead.map((row, i) => [at(i), y(row.p90)]);
	const bottom = ahead.map((row, i) => [at(i), y(row.p10)]).reverse();
	picture.append(
		draw("path", { class: "band", d: `${path([...top, ...bottom])}Z` }),
		draw("path", { class: "actual-line", d: path(past.map((row, i) => [x(i), y(row.sales)])) }),
		draw("path", { class: "middle-line", d: path(ahead.map((row, i) => [at(i), y(row.p50)])) }),
	);
}

function showStock(ahead) {
	const cost = (id) => Math.min(99, Math.max(1, Number($(id).value) || 1));
	const share = targetShare(cost("little"), cost("much"));
	const { expected, stock } = suggestStock(ahead.slice(0, DAYS_TO_STOCK), share);
	$("advice").textContent = `Stock ${stock}. The middle forecast adds up to ${expected}.`;
	$("formula").textContent =
		`Cover ${percent(share)} of the possible demand, because ${cost("little")} ÷ (${cost("little")} + ${cost("much")}) = ${percent(share)}. ` +
		"Stock = the 7 middle forecasts added up, plus the square root of the 7 squared daily safety amounts. The forecast range ends at 90%, so covering more than that is not possible here.";
}

function showWeeks({ weeks, alerts, champion, published_at: published }, isSaved) {
	const today = weeks.at(-1).today;
	const age = (Date.now() - Date.parse(published)) / 86_400_000;
	const day = (text) => new Date(text).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
	$("status").textContent =
		`Champion: ${champion}. This forecast starts from ${day(today)} in the replay and was made on ${day(published)}.` +
		(isSaved ? " Showing the copy saved with this page." : "") +
		(age > STALE_DAYS ? " The weekly run is late." : "");
	const scored = weeks.filter((week) => typeof week.wape === "number");
	if (scored.length > 1) {
		const { picture, x, y } = frame($("accuracy"), scored.map((week) => week.today), Math.max(...scored.map((week) => week.wape)), "Miss as a share of sales, by week", percent);
		picture.append(draw("path", { class: "middle-line", d: path(scored.map((week, i) => [x(i), y(week.wape)])) }));
	}
	const row = (cells, tag = "td") => {
		const line = document.createElement("tr");
		line.append(...cells.map((text) => Object.assign(document.createElement(tag), { textContent: text })));
		return line;
	};
	const names = Object.keys(weeks.at(-1).scores);
	$("weeks").replaceChildren(
		row(["Week", "Live miss", "In range", "Champion", ...names.map((name) => `${name} (last 4 weeks)`)], "th"),
		...weeks.slice(-12).reverse().map((week) =>
			row([
				week.today,
				week.wape === undefined ? "" : percent(week.wape),
				week.coverage === undefined ? "" : percent(week.coverage),
				week.champion + (week.promoted ? " (new)" : ""),
				...names.map((name) => (week.scores[name] === null ? "not whole" : percent(week.scores[name]))),
			]),
		),
	);
	const say = ({ today: when, group, kind, change }) =>
		kind === "error"
			? `${when}: the forecast missed by ${percent(change)}, far more than in recent weeks`
			: `${when}: ${group} sellers ${change < 0 ? "fell behind" : "pulled ahead of"} the other groups`;
	$("alerts").replaceChildren(
		...(alerts.length
			? alerts.toReversed().map((alert) => Object.assign(document.createElement("li"), { textContent: say(alert) }))
			: [Object.assign(document.createElement("li"), { textContent: "None so far.", className: "none" })]),
	);
}

/** The warehouse at the top of the page, and the day it shows. */
async function showAisle(rows, list, names, onPick) {
	const { openAisle } = await import("./aisle.js");
	const dates = [...new Set(rows.map((row) => row.date))];
	const days = Map.groupBy(rows, (row) => row.id);
	const products = list.map(({ id, group }) => ({ id, group, name: names[id] ?? id, days: (days.get(id) ?? []).map((row) => row.p50) }));
	const when = $("when");
	const tag = $("tag");
	addEventListener("scroll", () => (tag.hidden = true), { passive: true });
	const walk = $("walk");
	const aisle = await openAisle($("stage"), products, {
		onPick,
		walked() {
			const room = walk.offsetHeight - innerHeight;
			const part = room > 1 ? Math.min(1, Math.max(0, scrollY / room)) : 0; // no way to walk when motion is off
			walk.style.setProperty("--walked", part.toFixed(3));
			return part;
		},
		onHover(product, event) {
			tag.hidden = !product;
			if (!product) return;
			tag.textContent = `${product.name}: ${Math.round(product.days[when.value])} forecast`;
			tag.style.translate = `${Math.min(event.clientX + 14, innerWidth - 270)}px ${event.clientY + 14}px`;
		},
	});
	const show = () => {
		aisle.show(Number(when.value));
		$("day").textContent = new Date(dates[when.value]).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
	};
	let isPlaying = !matchMedia("(prefers-reduced-motion: reduce)").matches;
	const name = () => ($("play").textContent = isPlaying ? "Pause" : "Play");
	when.max = String(dates.length - 1);
	when.addEventListener("input", () => {
		isPlaying = false;
		name();
		show();
	});
	$("play").addEventListener("click", () => {
		isPlaying = !isPlaying;
		name();
	});
	setInterval(() => {
		if (!isPlaying || document.hidden) return;
		when.value = String((Number(when.value) + 1) % dates.length);
		show();
	}, DAY_MS);
	name();
	show();
	$("unit").textContent = "100 products, one shelf each. A big box is 10 items, a small one is 1, and a full shelf means 89 or more. Pick a shelf to see its forecast.";
	$("days").hidden = false;
	walk.classList.add("ready");
	return aisle;
}

async function main() {
	let isSaved = false;
	const files = await getFiles(LIVE).catch(() => {
		isSaved = true;
		return getFiles(SAVED);
	});
	showWeeks(files.state, isSaved);

	const sql = await openDatabase(files);
	const read = async (query) => (await sql.query(query)).toArray().map((row) => row.toJSON());
	const list = await read(`SELECT series_id AS id, "group", sum(sales) AS total FROM 'recent.parquet' GROUP BY ALL ORDER BY "group", total DESC`);
	const select = $("product");
	for (const group of ["fast", "slow", "on-off"]) {
		const part = Object.assign(document.createElement("optgroup"), { label: `${group[0].toUpperCase()}${group.slice(1)} sellers` });
		part.append(...list.filter((item) => item.group === group).map((item) => new Option(files.products[item.id] ?? item.id, item.id)));
		select.append(part);
	}
	const find = async (query, id) => {
		const statement = await sql.prepare(query);
		const rows = (await statement.query(id)).toArray().map((row) => row.toJSON());
		await statement.close();
		return rows;
	};
	let ahead = [];
	let drawn;
	let aisle;
	const update = async () => {
		const id = select.value;
		aisle?.pick(id);
		$("for").textContent = files.products[id] ?? id;
		const past = await find(`SELECT epoch_ms(date)::DOUBLE AS date, sales FROM 'recent.parquet' WHERE series_id = ? ORDER BY date`, id);
		ahead = await find(`SELECT epoch_ms(date)::DOUBLE AS date, p10, p50, p90 FROM 'forecast.parquet' WHERE series_id = ? ORDER BY date`, id);
		showProduct(files.products[id] ?? id, past.slice(-DAYS_SHOWN), ahead);
		if (id !== drawn) moves.drawLines?.($("chart"));
		drawn = id;
		showStock(ahead);
	};
	select.addEventListener("change", update);
	for (const id of ["little", "much"]) {
		$(id).addEventListener("input", () => showStock(ahead));
	}
	select.value = list.find((item) => item.group === "fast").id;
	select.disabled = false;
	await update();
	aisle = await showAisle(await read(`SELECT series_id AS id, epoch_ms(date)::DOUBLE AS date, p50 FROM 'forecast.parquet' ORDER BY date`), list, files.products, (id) => {
		select.value = id;
		void update();
		$("ahead").scrollIntoView();
	}).catch((error) => {
		console.warn("No 3D picture here", error);
		$("walk").classList.add("bare");
	}); // the rest of the page works without it
	aisle?.pick(select.value);
	addEventListener("resize", () => {
		showWeeks(files.state, isSaved);
		void update();
	});
}

main().catch((error) => {
	console.error(error);
	$("status").textContent = "The forecast could not be loaded. Please reload the page.";
});
