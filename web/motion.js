/** The movement of the page. Small and quick: nothing waits for it, and nothing is hidden when it cannot load. */
import { animate, inView, Lenis, stagger } from "./vendor/motion.js";

const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
const OUT = [0.22, 1, 0.36, 1];

export const lenis = isStill ? undefined : new Lenis({ autoRaf: true, anchors: true, allowNestedScroll: true, lerp: 0.17 });

/** The lines of a chart are drawn from left to right. */
export function drawLines(box) {
	if (isStill) return;
	for (const line of box.querySelectorAll(".line")) {
		const long = line.getTotalLength();
		const isAhead = line.classList.contains("ahead");
		animate(line, { strokeDasharray: [`0 ${long}`, `${long} 0`] }, { duration: isAhead ? 0.5 : 0.7, delay: isAhead ? 0.5 : 0, ease: "easeInOut" });
	}
	const band = box.querySelector(".band");
	if (band) animate(band, { opacity: [0, 1] }, { duration: 0.5, delay: 0.6 });
}

/** The wall fills in as a wave, from the top left. */
export function fillWall(box) {
	if (isStill) return;
	const cells = [...box.children];
	const wide = getComputedStyle(box).gridTemplateColumns.split(" ").length;
	animate(cells, { opacity: [0, 1] }, { duration: 0.5, delay: (i) => ((i % wide) + Math.floor(i / wide)) * 0.035 });
}

if (!isStill) {
	for (const block of document.querySelectorAll("[data-rise]")) {
		if (block.getBoundingClientRect().top < innerHeight) continue;
		const parts = [...block.children];
		animate(parts, { opacity: 0 }, { duration: 0 });
		inView(block, () => void animate(parts, { opacity: [0, 1], y: [22, 0] }, { duration: 0.7, ease: OUT, delay: stagger(0.06) }), { margin: "0px 0px -12% 0px" });
	}
	for (const bar of document.querySelectorAll(".measure i")) {
		animate(bar, { scaleX: 0 }, { duration: 0 });
		inView(bar.parentElement, () => void animate(bar, { scaleX: 1 }, { duration: 0.9, ease: OUT }), { amount: 1 });
	}
}
