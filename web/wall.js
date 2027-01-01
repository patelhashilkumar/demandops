/** All products on one wall: what each one sold in the last four weeks, and its forecast for the next four. */
import { draw, path } from "./chart.js";

const [WIDE, TALL] = [60, 36];
const GROUPS = { fast: "Fast", "on-off": "On and off", slow: "Slow" };

/** The points of one small line. Every product has its own scale, so that the shape can be seen. */
export function shape(values, from, total, highest) {
	return values.map((value, i) => [((from + i) / (total - 1)) * WIDE, TALL - 2 - (value / Math.max(highest, 1)) * (TALL - 4)]);
}

/** `products` is a list of { id, name, group, past, ahead }. Returns { pick(id) }. */
export function openWall(box, filters, products, onPick) {
	const cells = new Map();
	const name = document.getElementById("pointed");
	for (const { id, name: title, group, past, ahead } of products) {
		const cell = document.createElement("button");
		cell.type = "button";
		cell.tabIndex = -1; // the product list does the same for the keyboard, without a hundred stops
		cell.dataset.group = group;
		cell.setAttribute("aria-label", title);
		const total = past.length + ahead.length;
		const highest = Math.max(...past, ...ahead);
		const before = shape(past, 0, total, highest);
		const after = shape(ahead, past.length, total, highest);
		const picture = draw("svg", { viewBox: `0 0 ${WIDE} ${TALL}`, preserveAspectRatio: "none", "aria-hidden": "true" });
		picture.append(draw("path", { class: "past", d: path(before) }), draw("path", { class: "ahead", d: path([before.at(-1), ...after]) }));
		cell.append(picture);
		cell.addEventListener("click", () => onPick(id));
		cell.addEventListener("pointerenter", () => (name.textContent = title));
		cells.set(id, cell);
	}
	box.replaceChildren(...cells.values());
	let chosen = "";
	box.addEventListener("pointerleave", () => (name.textContent = chosen));
	for (const [key, text] of Object.entries({ all: "All 100", ...GROUPS })) {
		const button = document.createElement("button");
		button.type = "button";
		button.textContent = text;
		button.setAttribute("aria-pressed", String(key === "all"));
		button.addEventListener("click", () => {
			for (const other of filters.children) other.setAttribute("aria-pressed", String(other === button));
			for (const cell of cells.values()) cell.classList.toggle("off", key !== "all" && cell.dataset.group !== key);
		});
		filters.append(button);
	}
	return {
		pick(id) {
			for (const [key, cell] of cells) cell.setAttribute("aria-pressed", String(key === id));
			chosen = products.find((one) => one.id === id)?.name ?? "";
			name.textContent = chosen;
		},
	};
}
