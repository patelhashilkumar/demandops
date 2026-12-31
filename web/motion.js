/** Everything on the page that moves besides the warehouse. Made with Motion and Lenis (see vendor/LICENSES.txt). */
import { animate, inView, Lenis, scroll, stagger } from "./vendor/motion.js";

const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Smooth scrolling. It uses the browser's own scroll, so links, keys and sticky parts keep working. */
export const lenis = isStill ? undefined : new Lenis({ autoRaf: true, anchors: true, allowNestedScroll: true, lerp: 0.1 });

/** Puts each word (or letter) in its own box, so that it can move. The text stays the same for a screen reader. */
function split(element, by = "word") {
	const parts = [];
	const pieces = by === "word" ? element.textContent.split(/(\s+)/) : [...element.textContent];
	element.replaceChildren(
		...pieces.map((piece) => {
			if (!piece.trim()) return piece;
			const box = document.createElement("span");
			box.className = by;
			const inner = document.createElement("span");
			inner.textContent = piece;
			box.append(inner);
			parts.push(inner);
			return box;
		}),
	);
	return parts;
}

const DROP = { type: "spring", bounce: 0.38, duration: 1 };
const FLIP_MS = 55;

/** A number on a board of flaps, like in a station. Every flap runs through a few digits before it stops. */
export function flap(element) {
	const text = element.textContent;
	if (isStill || !/\d/.test(text)) return;
	const started = performance.now();
	let last = 0;
	const step = (now) => {
		if (element.dataset.text !== text) return; // a newer number has come
		const turns = Math.floor((now - started) / FLIP_MS);
		if (turns !== last) {
			last = turns;
			element.textContent = [...text].map((sign, i) => (/\d/.test(sign) && turns < 6 + i * 3 ? Math.floor(Math.random() * 10) : sign)).join("");
		}
		if (turns < 6 + text.length * 3) requestAnimationFrame(step);
		else element.textContent = text;
	};
	element.dataset.text = text;
	requestAnimationFrame(step);
}

/** Draws the lines of a chart from left to right. */
export function drawLines(box) {
	if (isStill) return;
	for (const path of box.querySelectorAll(".actual-line, .middle-line")) {
		const long = path.getTotalLength();
		const isAhead = path.classList.contains("middle-line") && box.querySelector(".actual-line");
		animate(path, { strokeDasharray: [`0 ${long}`, `${long} 0`] }, { duration: isAhead ? 0.8 : 1.4, delay: isAhead ? 1.1 : 0, ease: "easeInOut" });
	}
	const band = box.querySelector(".band");
	if (band) animate(band, { opacity: [0, 1] }, { duration: 0.8, delay: 1.3 });
}

if (!isStill) {
	animate(split(document.querySelector("h1")), { y: ["-70%", "0%"], opacity: [0, 1] }, { ...DROP, delay: stagger(0.07, { startDelay: 0.2 }) });

	// Headings are put down word by word, like boxes on a floor.
	for (const title of document.querySelectorAll("main h2")) {
		const words = split(title);
		animate(words, { opacity: 0 }, { duration: 0 });
		inView(title, () => void animate(words, { opacity: 1, y: ["-90%", "0%"], rotate: [-7, 0] }, { ...DROP, delay: stagger(0.09) }), { amount: 0.6 });
	}

	// The bars are pulled out by scrolling.
	for (const row of document.querySelectorAll(".answer li")) {
		scroll((part) => row.style.setProperty("--grown", String(1 - (1 - part) ** 3)), { target: row, offset: ["start 0.95", "start 0.45"] });
		inView(row, () => flap(row.querySelector("b")), { amount: 0.8 });
	}
	// The tape moves with the scroll, and stands still when the page does.
	const tape = document.querySelector(".tape");
	scroll(animate(tape.firstElementChild, { x: ["0%", "-38%"] }, { ease: "linear" }), { target: tape, offset: ["start end", "end start"] });

	const slip = document.querySelector(".slip");
	scroll(animate(slip, { y: ["40%", "0%"], rotate: [9, -1.5] }, { ease: "linear" }), { target: slip, offset: ["start end", "center center"] });
	inView("#weeks", (table) => void animate(table.querySelectorAll("tr"), { opacity: [0, 1], x: [40, 0] }, { duration: 0.5, ease: "easeOut", delay: stagger(0.05) }), { amount: 0.2 });
}
