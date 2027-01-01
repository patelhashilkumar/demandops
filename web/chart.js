/** Line charts with a cross that follows the pointer or the arrow keys. */
import { ticks } from "./stock.js";

const SVG = "http://www.w3.org/2000/svg";
const PAD = { top: 12, right: 12, bottom: 28, left: 44 };

export function draw(tag, attributes, text) {
	const element = document.createElementNS(SVG, tag);
	for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
	if (text !== undefined) element.textContent = text;
	return element;
}
const make = (tag, text, name) => Object.assign(document.createElement(tag), { textContent: text, className: name ?? "" });
export const path = (points) => points.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)} ${py.toFixed(1)}`).join("");
export const day = (value, style = { day: "numeric", month: "short" }) => new Date(value).toLocaleDateString("en-GB", { ...style, timeZone: "UTC" });

/**
 * `lines` is a list of { name, kind, values, label? }. A value may be missing. `band` is { from, low, high }.
 * `tell(i)` gives the rows of the small box for one date.
 */
export function chart(box, { dates, lines, band, label, height = 300, format = String, tell, low = 0, room = 0 }) {
	const width = Math.max(260, box.clientWidth);
	const highest = Math.max(...lines.flatMap(({ values }) => values.filter((value) => value !== undefined)), ...(band?.high ?? [0]));
	const marks = ticks(highest).filter((mark) => mark >= low);
	const top = marks.at(-1);
	const x = (i) => PAD.left + (i / Math.max(1, dates.length - 1)) * (width - PAD.left - PAD.right - room);
	const y = (value) => PAD.top + (1 - (value - low) / (top - low)) * (height - PAD.top - PAD.bottom);
	const picture = draw("svg", { viewBox: `0 0 ${width} ${height}`, height, role: "img", "aria-label": label, tabindex: 0 });
	for (const mark of marks) picture.append(draw("line", { class: "grid", x1: PAD.left, x2: width - PAD.right - room, y1: y(mark), y2: y(mark) }), draw("text", { x: PAD.left - 9, y: y(mark) + 4, "text-anchor": "end" }, format(mark)));
	const count = Math.max(1, Math.min(5, Math.floor(width / 110), dates.length - 1));
	for (let n = 0; n <= count; n += 1) {
		const i = Math.round((n / count) * (dates.length - 1));
		picture.append(draw("text", { x: x(i), y: height - 7, "text-anchor": n === 0 ? "start" : n === count ? "end" : "middle" }, day(dates[i])));
	}
	if (band) {
		const upper = band.high.map((value, i) => [x(band.from + i), y(value)]);
		const lower = band.low.map((value, i) => [x(band.from + i), y(value)]).reverse();
		picture.append(draw("path", { class: "band", d: `${path([...upper, ...lower])}Z` }), draw("line", { class: "today", x1: x(band.from - 0.5), x2: x(band.from - 0.5), y1: PAD.top, y2: height - PAD.bottom }));
	}
	const ends = [];
	for (const { kind, values, name } of lines) {
		const points = values.map((value, i) => [x(i), value]).filter(([, value]) => value !== undefined).map(([px, value]) => [px, y(value)]);
		picture.append(draw("path", { class: `line ${kind}`, d: path(points) }));
		if (room) ends.push({ kind, name, x: points.at(-1)[0] + 10, y: points.at(-1)[1] + 4 });
	}
	// Names at the ends of the lines, moved apart where they would touch.
	ends.sort((a, b) => a.y - b.y);
	for (const [i, end] of ends.entries()) {
		if (i && end.y - ends[i - 1].y < 18) end.y = ends[i - 1].y + 18;
		picture.append(draw("text", { class: `end ${end.kind}`, x: end.x, y: end.y }, end.name));
	}
	const cross = draw("line", { class: "cross", y1: PAD.top, y2: height - PAD.bottom, visibility: "hidden" });
	picture.append(cross);
	const tip = make("div", "", "tip");
	tip.hidden = true;
	let at = -1;
	const point = (i) => {
		at = Math.max(0, Math.min(dates.length - 1, i));
		cross.setAttribute("x1", x(at));
		cross.setAttribute("x2", x(at));
		cross.setAttribute("visibility", "visible");
		tip.replaceChildren(make("b", day(dates[at], { weekday: "short", day: "numeric", month: "long" })), ...tell(at).map((row) => make("span", row)));
		tip.hidden = false;
		const side = x(at) > width / 2 ? x(at) - tip.offsetWidth - 14 : x(at) + 14;
		tip.style.transform = `translate(${Math.max(0, side)}px, ${PAD.top}px)`;
	};
	const leave = () => {
		at = -1;
		tip.hidden = true;
		cross.setAttribute("visibility", "hidden");
	};
	const find = (event) => Math.round(((event.clientX - box.getBoundingClientRect().left - PAD.left) / (width - PAD.left - PAD.right - room)) * (dates.length - 1));
	for (const name of ["pointermove", "pointerdown"]) picture.addEventListener(name, (event) => point(find(event)));
	picture.addEventListener("pointerleave", leave);
	picture.addEventListener("blur", leave);
	picture.addEventListener("keydown", (event) => {
		const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
		if (!step) return;
		event.preventDefault();
		point(at < 0 ? dates.length - 1 : at + step);
	});
	box.replaceChildren(picture, tip);
	return picture;
}
