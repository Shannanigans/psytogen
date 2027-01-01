import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";

const PUBLIC = join(
	dirname(fileURLToPath(import.meta.url)),
	"../clients/web/public",
);
const SVG = readFileSync(join(PUBLIC, "icon.svg"), "utf8");
const SIDE = 64;
const SAMPLES = 8;

/** The rings of a path of `M`, `H`, `V`, `L` and `Z` alone. */
function ringsOf(path) {
	const rings = [];
	let x = 0;
	let y = 0;
	for (const [, command, rest] of path.matchAll(/([MHVLZ])([^MHVLZ]*)/g)) {
		const given = rest
			.trim()
			.split(/[\s,]+/)
			.map(Number);
		if (command === "Z") continue;
		if (command === "H") [x] = given;
		else if (command === "V") [y] = given;
		else [x, y] = given;
		if (command === "M") rings.push([]);
		rings.at(-1).push([x, y]);
	}
	return rings;
}

const shapeOf = (name) => ({
	rings: ringsOf(new RegExp(`class="${name}"[^>]* d="([^"]+)"`).exec(SVG)[1]),
	colour: new RegExp(`\\.${name} \\{ fill: #(\\w{6})`)
		.exec(SVG)[1]
		.match(/../g)
		.map((pair) => Number.parseInt(pair, 16)),
});

const inside = (rings, x, y) =>
	rings.reduce((within, ring) => {
		ring.forEach(([ax, ay], i) => {
			const [bx, by] = ring.at(i - 1);
			if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax)
				within = !within;
		});
		return within;
	}, false);

function pixels(size, whole) {
	const ground = shapeOf("ground");
	const mark = shapeOf("mark");
	const data = Buffer.alloc(size * (size * 4 + 1));
	const step = SIDE / size / SAMPLES;
	for (let row = 0; row < size; row++) {
		for (let column = 0; column < size; column++) {
			let covered = 0;
			let marked = 0;
			for (let i = 0; i < SAMPLES ** 2; i++) {
				const x = (column * SAMPLES + (i % SAMPLES) + 0.5) * step;
				const y = (row * SAMPLES + Math.floor(i / SAMPLES) + 0.5) * step;
				if (whole || inside(ground.rings, x, y)) covered++;
				if (inside(mark.rings, x, y)) marked++;
			}
			const share = covered === 0 ? 0 : marked / covered;
			const at = row * (size * 4 + 1) + 1 + column * 4;
			ground.colour.forEach((value, i) => {
				data[at + i] = Math.round(value + (mark.colour[i] - value) * share);
			});
			data[at + 3] = Math.round((covered / SAMPLES ** 2) * 255);
		}
	}
	return data;
}

function chunk(type, data) {
	const body = Buffer.concat([Buffer.from(type), data]);
	const framed = Buffer.alloc(body.length + 8);
	framed.writeUInt32BE(data.length);
	body.copy(framed, 4);
	framed.writeUInt32BE(crc32(body), body.length + 4);
	return framed;
}

function png(size, whole = false) {
	const header = Buffer.alloc(13);
	header.writeUInt32BE(size, 0);
	header.writeUInt32BE(size, 4);
	header.set([8, 6], 8);
	return Buffer.concat([
		Buffer.from("89504e470d0a1a0a", "hex"),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(pixels(size, whole), { level: 9 })),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

function ico(sizes) {
	const images = sizes.map((size) => png(size));
	const head = Buffer.alloc(6 + 16 * sizes.length);
	head.writeUInt16LE(1, 2);
	head.writeUInt16LE(sizes.length, 4);
	let from = head.length;
	images.forEach((image, i) => {
		const at = 6 + 16 * i;
		head.set([sizes[i], sizes[i], 0, 0, 1, 0, 32, 0], at);
		head.writeUInt32LE(image.length, at + 8);
		head.writeUInt32LE(from, at + 12);
		from += image.length;
	});
	return Buffer.concat([head, ...images]);
}

writeFileSync(join(PUBLIC, "favicon.ico"), ico([16, 32, 48]));
/** A phone cuts its own corners out of it, and draws black where it is clear. */
writeFileSync(join(PUBLIC, "apple-touch-icon.png"), png(180, true));
