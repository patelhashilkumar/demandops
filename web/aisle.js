/**
 * A warehouse aisle with 100 shelves, one for each product. The boxes on a shelf are its forecast for the day shown.
 * Scrolling walks down the aisle. The box pictures are made with Blender.
 */
import * as three from "https://cdn.jsdelivr.net/npm/three@0.188.0/+esm";
import { BIG, countBoxes, MOST_BIG, MOST_SMALL, pack, SMALL } from "./packing.js";

const LEVELS = 5;
const BAYS = 10;
const HALF_AISLE = 1.75;
const BAY = 3;
const LEVEL = 1.12;
const DEPTH = 1.1;
const PASSES = "https://cdn.jsdelivr.net/npm/three@0.188.0/examples/jsm/postprocessing/";
const LOW = 0.28; // the height of the lowest shelf
const FOLLOW = 6;
const EYE = 2.35;
const HAZE = [1.35, 0.86, 0.45]; // brighter than white, as morning light is
const PICKED = "#ff7a3d";
const FRONTS = 3;
const FRAMES_TO_WARM = 3;
const SIGNS_FROM = 0.1;

/** The box pictures, one for each kind of front. */
function cards() {
	const loader = new three.TextureLoader();
	const open = (name) => {
		const map = loader.load(new URL(`./scene/${name}.webp`, import.meta.url).href);
		map.colorSpace = three.SRGBColorSpace;
		map.anisotropy = 8;
		return new three.MeshStandardMaterial({ map, roughness: 0.85 });
	};
	const side = open("card-side");
	return Array.from({ length: FRONTS }, (_, i) => {
		const front = open(`card-${i}`);
		return [front, front, side, side, side, side];
	});
}

/** A hanging sign with the bay's number and what is sold there. */
function sign(number, text) {
	const canvas = Object.assign(document.createElement("canvas"), { width: 512, height: 192 });
	const pen = canvas.getContext("2d");
	pen.fillStyle = "#15191e";
	pen.fillRect(0, 0, 512, 192);
	pen.fillStyle = "#ffcf1f";
	pen.fillRect(0, 0, 168, 192);
	pen.fillStyle = "#15191e";
	pen.textAlign = "center";
	pen.textBaseline = "middle";
	pen.font = "700 150px 'Barlow Condensed', sans-serif";
	pen.fillText(number, 84, 104);
	pen.fillStyle = "#fff";
	pen.textAlign = "left";
	pen.font = "600 64px 'Barlow Condensed', sans-serif";
	pen.fillText(text, 196, 102);
	const map = new three.CanvasTexture(canvas);
	map.colorSpace = three.SRGBColorSpace;
	return new three.Mesh(new three.PlaneGeometry(1.7, 0.64), new three.MeshBasicMaterial({ map, toneMapped: false }));
}

/** Many copies of one beam or post. */
function rods(size, colour, places) {
	const mesh = new three.InstancedMesh(
		new three.BoxGeometry(...size),
		new three.MeshStandardMaterial({ color: colour, roughness: 0.5, metalness: 0.25 }),
		places.length,
	);
	const at = new three.Matrix4();
	for (const [i, place] of places.entries()) mesh.setMatrixAt(i, at.makeTranslation(...place));
	mesh.castShadow = mesh.receiveShadow = true;
	return mesh;
}

function rack() {
	const group = new three.Group();
	const [posts, beams, shelves] = [[], [], []];
	const top = LOW + LEVELS * LEVEL;
	for (const side of [-1, 1]) {
		for (let bay = 0; bay <= BAYS; bay += 1) {
			for (const deep of [0, DEPTH]) posts.push([side * (HALF_AISLE + deep), top / 2, -bay * BAY]);
		}
		for (let level = 0; level < LEVELS; level += 1) {
			const y = LOW + level * LEVEL;
			beams.push([side * HALF_AISLE, y - 0.05, (-BAYS * BAY) / 2]);
			shelves.push([side * (HALF_AISLE + DEPTH / 2), y - 0.02, (-BAYS * BAY) / 2]);
		}
	}
	// A dark net behind the shelves, so that the boxes stand out.
	const net = new three.InstancedMesh(new three.PlaneGeometry(BAYS * BAY, top), new three.MeshStandardMaterial({ color: "#2b2018", roughness: 1, side: three.DoubleSide }), 2);
	for (const [i, side] of [-1, 1].entries()) {
		net.setMatrixAt(i, new three.Matrix4().makeRotationY(Math.PI / 2).setPosition(side * (HALF_AISLE + DEPTH + 0.05), top / 2, (-BAYS * BAY) / 2));
	}
	group.add(
		net,
		rods([0.09, top, 0.12], "#123c94", posts),
		rods([0.06, 0.12, BAYS * BAY], "#f04e00", beams),
		rods([DEPTH, 0.03, BAYS * BAY], "#6f6a62", shelves),
	);
	return group;
}

/** `products` is a list of { id, name, group, days }. Returns { show(day), pick(id) }. */
export async function openAisle(box, products, { onHover, onPick, walked }) {
	await Promise.all([document.fonts.load("700 20px 'Barlow Condensed'"), document.fonts.load("600 20px 'Barlow Condensed'")]);
	const renderer = new three.WebGLRenderer({ antialias: true });
	renderer.setPixelRatio(Math.min(1.75, devicePixelRatio));
	renderer.shadowMap.enabled = true;
	renderer.toneMapping = three.AgXToneMapping;
	renderer.toneMappingExposure = 1.2;
	box.append(renderer.domElement);
	const scene = new three.Scene();
	scene.background = new three.Color(...HAZE);
	scene.fog = new three.Fog(new three.Color(...HAZE), 7, 36);
	const camera = new three.PerspectiveCamera(50, 1, 0.1, 80);

	// Morning light from the open end of the aisle, and cool light from the roof.
	scene.add(new three.HemisphereLight("#dfe9ff", "#7a5a3c", 1.15));
	const roof = new three.DirectionalLight("#ffd9a0", 4.2);
	roof.position.set(-7, 15, -27);
	roof.target.position.set(1.2, 0, -13);
	roof.castShadow = true;
	roof.shadow.mapSize.set(2048, 2048);
	roof.shadow.bias = -0.0006;
	roof.shadow.normalBias = 0.03;
	Object.assign(roof.shadow.camera, { left: -19, right: 19, top: 19, bottom: -19, near: 1, far: 50 });
	const front = new three.DirectionalLight("#fff1dd", 1.7);
	front.position.set(1.5, 5, 10);
	scene.add(roof, roof.target, front);

	const shelves = products.map((product, i) => {
		const bay = Math.floor(i / (LEVELS * 2));
		const [level, side] = [Math.floor((i % (LEVELS * 2)) / 2), i % 2 ? 1 : -1];
		// The best sellers of a bay stand at the height of the eyes.
		return { ...product, bay, side, x: side * (HALF_AISLE + 0.1), y: LOW + [2, 1, 3, 0, 4][level] * LEVEL, z: -(bay + 0.5) * BAY, boxes: [], before: 0 };
	});
	const fronts = cards();
	const many = (materials, count) => {
		const mesh = new three.InstancedMesh(new three.BoxGeometry(1, 1, 1), materials, count);
		mesh.castShadow = mesh.receiveShadow = true;
		mesh.frustumCulled = false;
		return mesh;
	};
	const stock = {
		big: fronts.map((materials) => many(materials, Math.ceil((products.length * MOST_BIG) / FRONTS))),
		small: fronts.map((materials) => many(materials, Math.ceil((products.length * MOST_SMALL) / FRONTS))),
	};
	const piles = [...stock.big, ...stock.small];
	const hall = new three.Group();
	hall.add(rack(), ...piles);
	scene.add(hall);

	// The polished floor: the same aisle upside down, seen through a thin layer of concrete.
	const below = new three.Group();
	below.add(rack(), ...piles.map((mesh) => {
		const twin = new three.InstancedMesh(mesh.geometry, mesh.material, mesh.count);
		twin.instanceMatrix = mesh.instanceMatrix;
		twin.frustumCulled = false;
		return twin;
	}));
	below.traverse((one) => (one.castShadow = one.receiveShadow = false));
	below.scale.y = -1;
	const floor = new three.Mesh(new three.PlaneGeometry(60, 90), new three.MeshStandardMaterial({ color: "#a08d78", roughness: 0.55, transparent: true, opacity: 0.8 }));
	floor.rotation.x = -Math.PI / 2;
	floor.position.z = -20;
	floor.receiveShadow = true;
	scene.add(below, floor);
	for (const side of [-1, 1]) {
		const line = new three.Mesh(new three.PlaneGeometry(0.09, 60), new three.MeshStandardMaterial({ color: "#ffcf1f", roughness: 0.6 }));
		line.rotation.x = -Math.PI / 2;
		line.position.set(side * (HALF_AISLE - 0.28), 0.004, -15);
		scene.add(line);
	}
	const lamp = new three.MeshBasicMaterial({ color: new three.Color(4, 3.8, 3.4) });
	for (let i = 0; i < 12; i += 1) {
		const tube = new three.Mesh(new three.BoxGeometry(0.22, 0.05, 1.9), lamp);
		tube.position.set(0, 7.2, 1 - i * BAY);
		scene.add(tube);
	}
	const signs = new three.Group();
	scene.add(signs);
	for (let bay = 0; bay < BAYS; bay += 1) {
		const group = products[bay * LEVELS * 2]?.group ?? "";
		const plate = sign(bay + 1, `${group.charAt(0).toUpperCase()}${group.slice(1)} sellers`);
		plate.position.set(bay % 2 ? -0.72 : 0.72, 4.75, -bay * BAY - 0.2);
		signs.add(plate);
	}
	// One unseen box for each shelf, to point at.
	const targets = new three.InstancedMesh(new three.BoxGeometry(DEPTH, LEVEL, BAY), new three.MeshBasicMaterial({ visible: false }), shelves.length);
	const mover = new three.Object3D();
	for (const [i, shelf] of shelves.entries()) {
		mover.position.set(shelf.x, shelf.y + LEVEL / 2, shelf.z);
		mover.updateMatrix();
		targets.setMatrixAt(i, mover.matrix);
	}
	scene.add(targets);

	const picked = new three.Color(PICKED);
	const shade = new three.Color();
	const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
	let chosen = "";
	let [last, clock, walk] = [0, 0, 0];
	const look = { x: 0, y: 0 };

	/** Puts every box in its place. `grown` is how far a new delivery has come, from 0 to 1. */
	const lay = (grown) => {
		for (const [i, shelf] of shelves.entries()) {
			const slots = { big: 0, small: 0 };
			const put = (kind, box, index) => {
				const at = i * (kind === "big" ? MOST_BIG : MOST_SMALL) + slots[kind];
				slots[kind] += 1;
				const mesh = stock[kind][at % FRONTS];
				const slot = Math.floor(at / FRONTS);
				const size = kind === "big" ? BIG : SMALL;
				const wobble = Math.sin((at + 1) * 12.9898) * 43758.5453;
				const loose = wobble - Math.floor(wobble) - 0.5;
				const fresh = box && index >= shelf.before ? grown : 1;
				if (box) mover.position.set(shelf.x + shelf.side * (size.deep / 2 + loose * 0.07 + (1 - fresh) * 0.9), shelf.y + box.up + size.tall / 2, shelf.z + box.along);
				mover.rotation.y = loose * (kind === "big" ? 0.05 : 0.16);
				if (box && fresh > 0) mover.scale.set(size.deep, size.tall * 0.985, size.wide);
				else mover.scale.setScalar(0);
				mover.updateMatrix();
				mesh.setMatrixAt(slot, mover.matrix);
				mesh.setColorAt(slot, shelf.id === chosen ? picked : shade.setScalar(0.94 + loose * 0.3));
			};
			for (const [index, box] of shelf.boxes.entries()) put(box.kind, box, index);
			while (slots.big < MOST_BIG) put("big");
			while (slots.small < MOST_SMALL) put("small");
		}
		for (const mesh of piles) {
			mesh.instanceMatrix.needsUpdate = true;
			mesh.instanceColor.needsUpdate = true;
		}
	};

	// A glow around the lamps and the open end, where the graphics card can take it.
	let composer;
	if (box.clientWidth > 900) {
		const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all(["EffectComposer", "RenderPass", "UnrealBloomPass", "OutputPass"].map((name) => import(`${PASSES}${name}.js/+esm`)));
		composer = new EffectComposer(renderer, new three.WebGLRenderTarget(1, 1, { type: three.HalfFloatType, samples: 4 }));
		composer.addPass(new RenderPass(scene, camera));
		composer.addPass(new UnrealBloomPass(new three.Vector2(box.clientWidth, box.clientHeight), 0.14, 0.6, 1.1));
		composer.addPass(new OutputPass());
	}

	let delivery = 0;
	let drawn = 0;
	const frame = (now) => {
		const time = Math.min(0.05, (now - last) / 1000);
		last = now;
		if (box.getBoundingClientRect().bottom < 0) return;
		clock += time;
		const share = isStill ? 1 : 1 - Math.exp(-time * FOLLOW);
		if (delivery < 0.999 || drawn < FRAMES_TO_WARM) {
			delivery += (1 - delivery) * share;
			lay(delivery);
		}
		drawn += 1;
		walk += (walked() - walk) * (isStill ? 1 : 1 - Math.exp(-time * 5));
		signs.visible = walk > SIGNS_FROM; // before that, the headline stands there
		const step = isStill ? 0 : walk * 60; // the head moves a little with each step
		camera.position.set(look.x * 0.5 + Math.sin(step) * 0.025, EYE + Math.abs(Math.cos(step)) * 0.03, 2.9 - walk * 23);
		camera.lookAt(look.x * 1.5, EYE + 0.32 - look.y * 0.5, camera.position.z - 8);
		if (composer) composer.render();
		else renderer.render(scene, camera);
	};
	const fit = () => {
		renderer.setSize(box.clientWidth, box.clientHeight);
		composer?.setSize(box.clientWidth, box.clientHeight);
		camera.aspect = box.clientWidth / Math.max(1, box.clientHeight);
		camera.fov = camera.aspect < 0.8 ? 66 : 50;
		camera.updateProjectionMatrix();
	};
	new ResizeObserver(fit).observe(box);
	fit();
	renderer.setAnimationLoop(frame);

	const ray = new three.Raycaster();
	const find = (event) => {
		const area = box.getBoundingClientRect();
		ray.setFromCamera(new three.Vector2(((event.clientX - area.left) / area.width) * 2 - 1, 1 - ((event.clientY - area.top) / area.height) * 2), camera);
		const [hit] = ray.intersectObject(targets);
		return hit && shelves[hit.instanceId];
	};
	box.addEventListener("pointermove", (event) => {
		if (event.pointerType !== "touch" && !isStill) {
			look.x = event.clientX / innerWidth - 0.5;
			look.y = event.clientY / innerHeight - 0.5;
		}
		const shelf = find(event);
		box.style.cursor = shelf ? "pointer" : "";
		onHover(shelf, event);
	});
	box.addEventListener("pointerleave", () => onHover());
	box.addEventListener("click", (event) => {
		const shelf = find(event);
		if (shelf) onPick(shelf.id);
	});
	return {
		show(day) {
			for (const shelf of shelves) {
				const boxes = pack(countBoxes(shelf.days[day]));
				shelf.before = Math.min(shelf.boxes.length, boxes.length);
				shelf.boxes = boxes;
			}
			delivery = isStill ? 1 : 0;
			drawn = 0;
		},
		pick(id) {
			chosen = id;
			drawn = 0;
		},
	};
}
