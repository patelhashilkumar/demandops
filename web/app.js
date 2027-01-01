import { chart } from "./chart.js";
import { suggestStock, targetShare } from "./stock.js";
import { openWall } from "./wall.js";

// The page works without its movement, so a failure there must not stop anything.
let moves = {};
import("./motion.js").then((loaded) => (moves = loaded), (error) => console.warn("No movement here", error));

const DUCKDB = "https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.32.0/+esm";
const LIVE = "https://raw.githubusercontent.com/patelhashilkumar/demandops/main/published/";
const SAVED = new URL("./data/", import.meta.url).href;
const FILES = ["state.json", "products.json", "forecast.parquet", "recent.parquet"];
const DAYS_TO_STOCK = 7;
const DAYS_SHOWN = 56;
const STALE_DAYS = 10;
const WALL_DAYS = 28;
const KINDS = { "Same weekday last week": "simple", LightGBM: "lightgbm" }; // any other model is a Chronos
const $ = (id) => document.getElementById(id);
const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;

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
	const duckdb = await import(DUCKDB); // from another site, so the weekly part must not need it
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

const percent = (value) => `${Math.round(value * 100)}%`;

function showProduct(name, past, ahead) {
	const sold = past.map((row) => row.sales);
	const middle = ahead.map((row) => row.p50);
	chart($("chart"), {
		dates: [...past, ...ahead].map((row) => row.date),
		height: Math.max(230, Math.min(300, innerHeight * 0.32)),
		label: `Daily sales of ${name}, then a forecast for ${ahead.length} days`,
		lines: [
			{ kind: "past", values: sold },
			{ kind: "ahead", values: [...sold.map((value, i) => (i === sold.length - 1 ? value : undefined)), ...middle] },
		],
		band: { from: past.length, low: ahead.map((row) => row.p10), high: ahead.map((row) => row.p90) },
		tell: (i) => (i < past.length ? [`${sold[i]} sold`] : [`${Math.round(middle[i - past.length])} forecast`, `likely ${Math.round(ahead[i - past.length].p10)} to ${Math.round(ahead[i - past.length].p90)}`]),
	});
}

/** A cost that was typed in, kept between 1 and 99. */
const cost = (id) => Math.min(99, Math.max(1, Number($(id).value) || 1));
function showStock(ahead) {
	const share = targetShare(cost("little"), cost("much"));
	const { expected, stock } = suggestStock(ahead.slice(0, DAYS_TO_STOCK), share);
	$("advice").textContent = `Stock ${stock.toLocaleString("en-GB")}`;
	$("expected").textContent = `The middle forecast for these 7 days adds up to ${expected.toLocaleString("en-GB")}.`;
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
	const names = Object.keys(weeks.at(-1).scores);
	if (weeks.length > 1) {
		chart($("accuracy"), {
			dates: weeks.map((week) => week.today),
			height: 380,
			format: percent,
			low: 0.5,
			room: innerWidth > 700 ? 190 : 0,
			label: "Miss of each model as a share of sales, over the last four weeks, for every week",
			lines: names.map((name) => ({ name: name.replace(" with extra columns", ""), kind: KINDS[name] ?? "chronos", values: weeks.map((week) => week.scores[name] ?? undefined) })),
			tell: (i) => names.map((name) => `${name}: ${weeks[i].scores[name] === null ? "not whole" : percent(weeks[i].scores[name])}`),
		});
	}
	const row = (cells, tag = "td") => {
		const line = document.createElement("tr");
		line.append(...cells.map((text) => Object.assign(document.createElement(tag), { textContent: text })));
		return line;
	};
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

/** The last four weeks and the next four of every product. */
function readWall(recent, forecast, list, names) {
	const past = Map.groupBy(recent, (row) => row.id);
	const ahead = Map.groupBy(forecast, (row) => row.id);
	return list.map(({ id, group }) => ({ id, group, name: names[id] ?? id, past: (past.get(id) ?? []).slice(-WALL_DAYS).map((row) => row.sales), ahead: (ahead.get(id) ?? []).map((row) => row.p50) }));
}

async function main() {
	let isSaved = false;
	const files = await getFiles(LIVE).catch(() => {
		isSaved = true;
		return getFiles(SAVED);
	});
	showWeeks(files.state, isSaved);
	onNewWidth(() => showWeeks(files.state, isSaved));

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
	let wall;
	const update = async () => {
		const id = select.value;
		wall?.pick(id);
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
		$(id).addEventListener("change", ({ target }) => (target.value = cost(id))); // shows the number that is really used
	}
	select.value = list.find((item) => item.group === "fast").id;
	select.disabled = false;
	await update();
	const products = readWall(
		await read(`SELECT series_id AS id, sales FROM 'recent.parquet' ORDER BY series_id, date`),
		await read(`SELECT series_id AS id, p50 FROM 'forecast.parquet' ORDER BY series_id, date`),
		list,
		files.products,
	);
	wall = openWall($("wall"), $("groups"), products, (id) => {
		select.value = id;
		void update();
		if ($("detail").getBoundingClientRect().top > innerHeight * 0.7) $("detail").scrollIntoView({ behavior: isStill ? "auto" : "smooth" });
	});
	wall.pick(select.value);
	moves.fillWall?.($("wall"));
	onNewWidth(() => void update());
}

/** Phones also send "resize" when the address bar hides, and a chart must not be drawn again for that. */
function onNewWidth(draw) {
	let width = innerWidth;
	let waiting;
	addEventListener("resize", () => {
		if (innerWidth === width) return;
		width = innerWidth;
		clearTimeout(waiting);
		waiting = setTimeout(draw, 150);
	});
}

main().catch((error) => {
	console.error(error);
	$("product").replaceChildren(new Option("Not available"));
	$("advice").textContent = "";
	$("pointed").textContent = "The products could not be loaded";
	$("expected").textContent = "The forecasts could not be loaded. Please reload the page.";
	if (!$("weeks").children.length) $("status").textContent = "The weekly results could not be loaded. Please reload the page.";
});
