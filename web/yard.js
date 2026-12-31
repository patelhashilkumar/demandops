/** A yard of cardboard boxes: one stack for each product, as high as its forecast for the day shown. */
import * as three from "https://cdn.jsdelivr.net/npm/three@0.188.0/+esm";

const SIDE = 10;
const GAP = 1.32;
const TALLEST = 13;
const FOLLOW = 5;
const NARROW = 896; // the same width as in style.css
const PICKED = "#ff4b2b";

/** Brown card with a strip of tape and a small label, drawn here so that no picture has to load. */
function card() {
	const canvas = Object.assign(document.createElement("canvas"), { width: 128, height: 128 });
	const pen = canvas.getContext("2d");
	pen.fillStyle = "#dba25f";
	pen.fillRect(0, 0, 128, 128);
	pen.strokeStyle = "#a96f33";
	pen.lineWidth = 5;
	pen.strokeRect(0, 0, 128, 128);
	pen.fillStyle = "#f1cf98";
	pen.fillRect(52, 0, 24, 128);
	pen.fillStyle = "#fff";
	pen.fillRect(84, 82, 32, 26);
	pen.fillStyle = "#0b2545";
	for (const [i, wide] of [2, 1, 3, 1, 2, 1, 2].entries()) pen.fillRect(88 + i * 3.6, 87, wide, 16);
	const texture = new three.CanvasTexture(canvas);
	texture.colorSpace = three.SRGBColorSpace;
	texture.anisotropy = 8;
	return texture;
}

/** `products` is a list of { id, name, days }. Returns { show(day), pick(id), unit }. */
export function openYard(box, products, { onHover, onPick }) {
	const renderer = new three.WebGLRenderer({ antialias: true, alpha: true });
	renderer.setPixelRatio(Math.min(2, devicePixelRatio));
	renderer.shadowMap.enabled = true;
	box.append(renderer.domElement);
	const scene = new three.Scene();
	const camera = new three.PerspectiveCamera(26, 1, 1, 200);
	scene.add(new three.HemisphereLight("#fff", "#8fb7cf", 2.1));
	const sun = new three.DirectionalLight("#fff3dc", 3.1);
	sun.position.set(-9, 18, 7);
	sun.castShadow = true;
	sun.shadow.mapSize.set(2048, 2048);
	Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15 });
	const floor = new three.Mesh(new three.PlaneGeometry(200, 200), new three.ShadowMaterial({ opacity: 0.2 }));
	floor.rotation.x = -Math.PI / 2;
	floor.receiveShadow = true;
	const yard = new three.Group();
	scene.add(sun, floor, yard);

	const highest = Math.max(...products.flatMap((one) => one.days));
	const unit = Math.max(1, Math.ceil(highest / TALLEST));
	const boxes = new three.InstancedMesh(
		new three.BoxGeometry(1, 1, 1),
		new three.MeshStandardMaterial({ map: card(), roughness: 0.85 }),
		products.length * TALLEST,
	);
	boxes.castShadow = boxes.receiveShadow = true;
	boxes.frustumCulled = false;
	yard.add(boxes);

	const stacks = products.map((product, i) => ({
		...product,
		x: ((i % SIDE) - (SIDE - 1) / 2) * GAP,
		z: (Math.floor(i / SIDE) - (SIDE - 1) / 2) * GAP,
		now: 0,
		goal: 0,
	}));
	const plain = new three.Color("#fff");
	const picked = new three.Color(PICKED);
	const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
	const place = new three.Object3D();
	let chosen = "";
	let clock = 0;
	let last = 0;
	let look = 0;

	const lay = () => {
		for (const [i, stack] of stacks.entries()) {
			for (let n = 0; n < TALLEST; n += 1) {
				// A stack always shows a low box, so that products with no sales can still be picked.
				const size = Math.max(n === 0 ? 0.12 : 0, Math.min(1, stack.now - n));
				place.position.set(stack.x, n * 0.8 + size * 0.4, stack.z);
				place.rotation.y = Math.sin(i * 7.1 + n * 3.3) * 0.09;
				place.scale.set(size ? 1 : 0, size * 0.79, size ? 1 : 0);
				place.updateMatrix();
				boxes.setMatrixAt(i * TALLEST + n, place.matrix);
				boxes.setColorAt(i * TALLEST + n, stack.id === chosen ? picked : plain);
			}
		}
		boxes.instanceMatrix.needsUpdate = true;
		boxes.instanceColor.needsUpdate = true;
	};
	const frame = (now) => {
		const time = Math.min(0.05, (now - last) / 1000);
		last = now;
		if (scrollY > innerHeight) return;
		clock += time;
		const share = isStill ? 1 : 1 - Math.exp(-time * FOLLOW);
		for (const stack of stacks) stack.now += (stack.goal - stack.now) * share;
		lay();
		const isTall = box.clientWidth <= NARROW;
		const turn = 0.72 + (isStill ? 0 : Math.sin(clock * 0.13) * 0.12 + look * 0.3);
		const away = isTall ? 46 : 41;
		camera.position.set(Math.sin(turn) * away, away * 0.52, Math.cos(turn) * away);
		camera.lookAt(0, isTall ? 2.8 : 2.6, 0);
		// On a wide screen the yard stands to the right, beside the headline.
		if (isTall) camera.clearViewOffset();
		else camera.setViewOffset(box.clientWidth, box.clientHeight, -box.clientWidth * 0.2, -box.clientHeight * 0.02, box.clientWidth, box.clientHeight);
		renderer.render(scene, camera);
	};
	const fit = () => {
		renderer.setSize(box.clientWidth, box.clientHeight);
		camera.aspect = box.clientWidth / Math.max(1, box.clientHeight);
		camera.updateProjectionMatrix();
	};
	new ResizeObserver(fit).observe(box);
	fit();
	renderer.setAnimationLoop(frame);

	const ray = new three.Raycaster();
	const find = (event) => {
		const area = box.getBoundingClientRect();
		ray.setFromCamera(new three.Vector2(((event.clientX - area.left) / area.width) * 2 - 1, 1 - ((event.clientY - area.top) / area.height) * 2), camera);
		boxes.computeBoundingSphere();
		const [hit] = ray.intersectObject(boxes);
		return hit && stacks[Math.floor(hit.instanceId / TALLEST)];
	};
	box.addEventListener("pointermove", (event) => {
		look = event.clientX / innerWidth - 0.5;
		const stack = find(event);
		box.style.cursor = stack ? "pointer" : "";
		onHover(stack, event);
	});
	box.addEventListener("pointerleave", () => onHover());
	box.addEventListener("click", (event) => {
		const stack = find(event);
		if (stack) onPick(stack.id);
	});
	return {
		unit,
		show(day) {
			for (const stack of stacks) stack.goal = stack.days[day] / unit;
		},
		pick(id) {
			chosen = id;
		},
	};
}
