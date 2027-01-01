import { spawn } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { printFlows } from "./flows.mjs";
import { printPassages } from "./passages.mjs";
import { newProject, PROJECT, ran, run, VERSION, wordsOf } from "./scratch.mjs";
import { printSite } from "./site.mjs";
import { printStart } from "./start.mjs";
import { PAGE, walkOf } from "./walk.mjs";

const VIEW_PORT = 4791;

const HERE = dirname(fileURLToPath(import.meta.url));
const SITE = join(HERE, "..");
const OUT = join(SITE, "clients/web/src/printed");
const SAMPLES = join(SITE, "clients/web/src/docs/samples");
const INSTALLED = realpathSync(join(SITE, "node_modules/@psytogen/cli"));
const RULE = "backend/src/modules/Order/rule.ts";

const NEW = `new ${PROJECT} --client web --kind spa --base /`;
const NEW_SSR = `new ${PROJECT} --client web --kind ssr --base /`;
const GROWN = ["add module Order", "add entity Order", "add flow Order.fulfil"];
const AGENT = "add agent-type Order.triage";
const TOTALS = "add read-model Order.totals --from Order --kept after";
const EVAL = "add eval Order.fulfil";
const FULFIL = "backend/src/modules/Order/flows/fulfil.ts";
const REST = [
	"add service Order.cancel",
	"add surface Order.cancel --binding trpc --kind mutation --offers cancel",
	"add table Order.note",
	"add surface Order.addNote --binding trpc --kind mutation",
	TOTALS,
	'add gateway Order.rates --reaches "a rates API"',
	"add port Order.payments",
	"add adapter Order.payments.card",
	"add template Order.welcome",
	EVAL,
	"add migration Order.fulfil --from 0",
	"add page order --path /order/:id --reads Order --render server",
	"add agent",
	AGENT,
	"add corpus Document --read owner --write signed-in",
	"add files",
	"add policies",
	"add gdpr",
	"add provisioning",
	"add backup",
	"add seo Order",
	"add client admin --kind spa --base /admin",
	"add deploy --target railway",
];
const READ = [
	"check",
	"map --format text",
	"diff HEAD :worktree --format text",
	"view",
	"drift",
	"board",
];
const AROUND = "map --format text --around Auth.user";
const TOOL = "add surface Order.cancel --binding agent --flow Order.triage";
const TRIAGE = "backend/src/modules/Order/flows/triage";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "psytogen-print-")));
let root = join(scratch, "map", PROJECT);
const cli = () => realpathSync(join(root, "node_modules/@psytogen/cli"));

const git = (...args) => run(root, "git", args);
const preloading = (file, env) => ({
	...env,
	NODE_OPTIONS: `--import=${pathToFileURL(join(HERE, file)).href}`,
});

let minute = 0;

/** A migration's directory is named for the minute it was written in: a second run writes the same names. */
function grow(line) {
	minute += 1;
	const clock = new Date(Date.UTC(2026, 0, 1, 9, minute)).toISOString();
	psytogen(line, preloading("fixed-clock.mjs", { FIXED_CLOCK: clock }));
}

const psytogen = (line, env) =>
	run(
		root,
		process.execPath,
		[join(cli(), "dist/main.js"), ...wordsOf(line)],
		env,
	);

function commit(message) {
	git("add", "-A");
	git(
		...["-c", "user.name=print", "-c", "user.email=print@localhost"],
		...["commit", "-q", "--allow-empty", "-m", message],
	);
}

function written() {
	git("add", "-A");
	return git("diff", "--cached", "--no-renames", "--name-status")
		.split("\n")
		.filter((line) => line !== "")
		.map((line) => line.split("\t"))
		.map(([how, path]) => [path, how === "A" ? "+" : "~"]);
}

async function served(asked, env = {}) {
	const child = spawn(
		process.execPath,
		[join(cli(), "dist/main.js"), "view", "--port", String(VIEW_PORT)],
		{
			cwd: root,
			env: { ...process.env, ...env },
			stdio: ["ignore", "pipe", "inherit"],
		},
	);
	const ended = new Promise((done) => child.once("exit", done));
	try {
		const address = await new Promise((found, failed) => {
			let text = "";
			child.once("exit", () => failed(new Error(`view ended: ${text}`)));
			child.stdout.on("data", (chunk) => {
				text += chunk;
				const at = /http:\/\/\S+token=\S+/.exec(text)?.[0];
				if (at !== undefined) found(at);
			});
		});
		const opened = await fetch(address, { redirect: "manual" });
		const cookie = opened.headers.get("set-cookie")?.split(";")[0] ?? "";
		const home = await fetch(new URL("/", address), {
			headers: { cookie },
			redirect: "manual",
		});
		const project = (home.headers.get("location") ?? "").split("/")[1];
		const answers = [];
		for (const read of asked) {
			const answer = await fetch(new URL(`/api/${project}/${read}`, address), {
				headers: { cookie },
			});
			if (!answer.ok) throw new Error(`view ${read}: ${answer.status}`);
			answers.push(await answer.json());
		}
		return answers;
	} finally {
		child.kill("SIGINT");
		await ended;
	}
}

const FONT = {
	"band-name": [12.5, 0.06],
	"lane-name": [12, 0.06],
	"client-title": [12, 0.06],
	"box-title": [11, 0.06],
	"fence-name": [11, 0.06],
	"out-head": [10.5, 0.12],
	"system-title": [11.5, 0],
	cl: [11, 0],
	ct: [9.5, 0],
	"band-sub2": [10, 0],
	"box-count": [10, 0],
	"acc-title": [10, 0],
	"acc-count": [10, 0],
};

function measure(cls, text) {
	const [size, spacing] = FONT[cls] ?? [10.5, 0];
	return text.length * size * (0.602 + spacing);
}

const plain = (text) =>
	text
		.replaceAll("&lt;", "<")
		.replaceAll("&gt;", ">")
		.replaceAll("&quot;", '"')
		.replaceAll("&#x27;", "'")
		.replaceAll("&amp;", "&");

function attributes(tag) {
	return Object.fromEntries(
		[...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [
			name,
			plain(value),
		]),
	);
}

async function drawing(placed, routed, after, changes) {
	const page = createRequire(join(INSTALLED, "package.json")).resolve(
		"@psytogen/observatory",
	);
	const from = createRequire(page);
	const load = (path) => import(pathToFileURL(join(dirname(page), path)).href);
	const { MapDrawing } = await load("app/map-drawing.js");
	const { litBy, drawnOnSelection } = await load("lit.js");
	const { CARD_KINDS, CONNECTOR_KINDS, isPart, laneId } =
		await load("kinds.js");
	const { createElement } = from("react");
	const { renderToStaticMarkup } = from("react-dom/server");
	const { model, placement } = placed;
	const quiet = drawnOnSelection(model);
	const drawnWith = (connectors) =>
		renderToStaticMarkup(
			createElement(
				"svg",
				null,
				createElement(MapDrawing, {
					model,
					placement,
					paths: routed.paths,
					selected: undefined,
					lit: { cards: new Set(), connectors },
					measure,
				}),
			),
		).replace(/<defs>[\s\S]*?<\/defs>/, "");
	const svg = drawnWith(new Set());

	const [ground = "", titled = ""] = [
		...svg.matchAll(
			/<g class="furniture">([\s\S]*?)<\/g>(?=<g class="(?:edges|cards)")/g,
		),
	].map(([, inner]) => inner);
	const shapesOf = (markup) =>
		[...markup.matchAll(/<(rect|line) ([^>]*)>/g)].map(([, tag, rest]) => {
			const a = attributes(rest);
			return tag === "line"
				? [a.class, a.x1, a.y1, a.x2, a.y2]
				: [a.class, a.x, a.y, a.width, a.height];
		});
	const number = (shape) => shape.map((v, i) => (i === 0 ? v : Number(v)));

	const index = new Map(placement.cards.map(({ id }, i) => [id, i]));
	const cards = new Map(model.cards.map((card) => [card.id, card]));
	const drawn = new Map(
		[svg, drawnWith(quiet)].flatMap((markup) =>
			[
				...markup.matchAll(/<g data-id="([^"]*)"><path class="e [^"]*"[^>]*>/g),
			].map(([each, id]) => [plain(id), attributes(each).d]),
		),
	);
	const connectors = model.connectors.filter(({ id }) => drawn.has(id));
	const at = new Map(connectors.map(({ id }, i) => [id, i]));
	const tagAfter = new Map(after.model.cards.map((c) => [c.id, c.tag]));
	const factsOf = (card) => card.facts.map(({ name, value }) => [name, value]);
	const factsAfter = new Map(
		after.model.cards.map((card) => [card.id, factsOf(card)]),
	);
	const groups = (kind) => model.groups.filter((group) => group.kind === kind);
	const linksOf = (id) =>
		Object.entries(CONNECTOR_KINDS).flatMap(([kind, { title, by }]) =>
			[
				[title, "from", "to"],
				[by, "to", "from"],
			]
				.map(([said, here, there]) => [
					said,
					model.connectors
						.filter((c) => c.kind === kind && c[here] === id)
						.flatMap((c) => index.get(c[there]) ?? []),
				])
				.filter(([, ends]) => ends.length > 0),
		);

	return {
		counts: {
			parts: model.cards.filter(isPart).length,
			connectors: routed.connectors,
		},
		holds: {
			modules: model.lanes
				.filter(({ kind }) => kind === "module")
				.map(({ id, title }) => [
					title,
					model.cards.filter(
						(c) =>
							isPart(c) && c.module !== undefined && laneId(c.module) === id,
					).length,
				]),
			clients: groups("client").map(({ id, title }) => [
				title,
				model.cards.filter((c) => c.group === id && c.kind === "page").length,
			]),
			stores: model.stores.map(({ name, engine, tables }) => [
				name,
				engine,
				tables.length,
			]),
			systems: groups("system").length,
		},
		bounds: placement.bounds,
		ground: shapesOf(ground).map(number),
		plates: shapesOf(titled).map(number),
		titles: [...titled.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g)].map(
			([, rest, text]) => {
				const a = attributes(rest);
				return [
					a.class,
					Number(a.x),
					Number(a.y),
					plain(text),
					...(a["text-anchor"] === undefined ? [] : [a["text-anchor"]]),
				];
			},
		),
		cards: [
			...svg.matchAll(
				/<g class="n [^"]*" data-id="([^"]*)"[^>]*>([\s\S]*?)<\/g>/g,
			),
		].map(([, raw, inner]) => {
			const id = plain(raw);
			const card = cards.get(id);
			const { box } = placement.cards[index.get(id)];
			const text = (cls) =>
				plain(
					new RegExp(`<text class="${cls}"[^>]*>([^<]*)<`).exec(inner)?.[1] ??
						"",
				);
			const lit = litBy(model, id);
			const changed = changes.cards[id] !== undefined;
			return {
				kind: card.kind,
				title: CARD_KINDS[card.kind].title,
				depth: card.depth,
				x: box.x,
				y: box.y,
				w: box.w,
				h: box.h,
				label: text("cl"),
				tag: text("ct"),
				name: card.label,
				says: card.tag,
				module: card.module,
				facts: factsOf(card),
				...(JSON.stringify(factsAfter.get(id)) === JSON.stringify(factsOf(card))
					? {}
					: { factsAfter: factsAfter.get(id) }),
				links: linksOf(id),
				...(changed ? { after: tagAfter.get(id) } : {}),
				lights: [...lit.cards]
					.filter((each) => index.has(each))
					.map((each) => index.get(each)),
				along: [...lit.connectors]
					.filter((each) => at.has(each))
					.map((each) => at.get(each)),
			};
		}),
		connectors: connectors.map(({ id, from, to }) => ({
			from: index.get(from) ?? -1,
			to: index.get(to) ?? -1,
			path: drawn.get(id),
			...(quiet.has(id) ? { quiet: true } : {}),
		})),
	};
}

function save(path, value) {
	const file = join(OUT, path);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(
		file,
		typeof value === "string"
			? value
			: `${JSON.stringify(value, null, "\t")}\n`,
	);
}

const sample = (name, lines) =>
	writeFileSync(join(SAMPLES, name), `${lines.join("\n")}\n`);

function usersOf(text) {
	const lines = text.split(/\nfiles\n/)[0].split("\n");
	const called = lines
		.filter((line) => line.startsWith("service:"))
		.join("\n")
		.split(/\s/);
	const kept = [];
	for (const line of lines) {
		const [name] = line.split(" ");
		if (
			!line.startsWith("repository:") ||
			/ writes /.test(line) ||
			called.includes(name)
		)
			kept.push(line);
		else if (kept.at(-1) !== "…") kept.push("…");
	}
	return [...kept, "…"];
}

const nameOf = (line, names) =>
	names
		.filter((name) => line === name || line.startsWith(`${name} `))
		.sort((a, b) => b.length - a.length)[0];

async function traced(line) {
	const log = join(scratch, "reads.txt");
	writeFileSync(log, "");
	const env = preloading("trace-reads.mjs", { TRACE_READS: log });
	if (line === "view") await served(["map/bands", "check"], env);
	else psytogen(line, env);
	const tracked = new Set(git("ls-files").split("\n"));
	return [...new Set(readFileSync(log, "utf8").split("\n"))]
		.filter((path) => path.startsWith(`${root}/`))
		.map((path) => path.slice(root.length + 1))
		.filter((path) => tracked.has(path))
		.sort();
}

/** An eval accepted, its flow given one more step, and the eval run again. */
async function printEval() {
	const line = "eval Order.fulfil";
	const main = join(cli(), "dist/main.js");
	const from = git("rev-parse", "HEAD").trim();
	psytogen(`${line} --accept`);
	commit("the eval's result");
	psytogen(line);
	const before = readFileSync(join(root, FULFIL), "utf8");
	const after = before.replace(
		"return { id: input.id, recorded };",
		'yield* step("notify", Effect.succeed({ result: { told: input.id } }));\n\t\t\t\t$&',
	);
	if (after === before) throw new Error(`${FULFIL}: nothing changed`);
	writeFileSync(join(root, FULFIL), after);
	const { status, stdout } = ran(root, process.execPath, [
		main,
		...wordsOf(line),
	]);
	if (status !== 1) throw new Error(`${line}: exit ${status}\n${stdout}`);
	sample("eval-differs.txt", [
		`$ git diff ${FULFIL}`,
		"…",
		...git("diff", "-U0", "--", FULFIL)
			.split("\n")
			.filter((each) => /^\+\s/.test(each)),
		"…",
		`$ pnpm psytogen ${line}`,
		"…",
		...stdout
			.split("\n")
			.filter((each) => /^Order\.fulfil\/\S+ under /.test(each)),
	]);
	const [{ evals }, { rows }] = await served([
		"evals",
		"evalRuns?name=Order.fulfil",
	]);
	save("evals.json", {
		eval: evals[0].name,
		cells: evals[0].committed.results.map((cell) => ({
			point: cell.point,
			change: cell.change,
			committed: cell.verdict,
			runs: rows
				.filter((row) => row.point === cell.point && row.change === cell.change)
				.reverse()
				.slice(1)
				.map(({ result: { verdict, differing } }) => ({
					verdict,
					differing: differing.length,
				})),
		})),
	});
	git("reset", "-q", "--hard", from);
	rmSync(join(root, ".psytogen"), { recursive: true, force: true });
}

function start(directory, line) {
	const parent = join(scratch, directory);
	mkdirSync(parent, { recursive: true });
	root = join(parent, PROJECT);
	const said = newProject(parent, line);
	git("init", "-q");
	return said;
}

/** What `ls` answers on a terminal 80 columns wide. */
function listing(cwd, path) {
	const listed = run(cwd, "sh", ["-c", 'ls -C "$1" | expand', "sh", path], {
		COLUMNS: "80",
		LC_ALL: "C",
	});
	return `$ ls ${path}\n${listed.replace(/ +$/gm, "")}`;
}

function install() {
	run(root, "pnpm", ["install"]);
	commit("the lockfile");
}

try {
	start("map", NEW);
	commit(NEW);
	install();
	for (const line of GROWN) {
		grow(line);
		commit(line);
	}
	const MODULES = "backend/src/modules";
	writeFileSync(
		join(SAMPLES, "two-modules.txt"),
		[
			listing(dirname(root), `${PROJECT}/${MODULES}/Order`),
			listing(dirname(SITE), `site/${MODULES}/MailingList`),
		].join("\n"),
	);

	psytogen(PAGE);
	commit(PAGE);

	sample("around-users.txt", [
		`$ pnpm psytogen ${AROUND}`,
		...usersOf(psytogen(AROUND)),
	]);

	const checked = psytogen("check");
	const [placed, routed] = await served(["map/bands", "map/bands/square"]);
	const before = readFileSync(join(root, RULE), "utf8");
	const source = before
		.replace("rule(anyone)", "rule(signedIn)")
		.replace(/import \{([^}]*)\}/, (all, held) =>
			/\banyone\b/.test(before.replace(all, "").replace("rule(anyone)", ""))
				? all
				: `import {${held.replace(/\s*\banyone,?/, "")}}`,
		);
	writeFileSync(join(root, RULE), source);
	const DIFF = "diff HEAD :worktree --format text";
	const diffed = psytogen(DIFF);
	const [after] = await served(["map/bands"]);
	const lines = git("diff", "-U0", "--", RULE)
		.split("\n")
		.filter((line) => /^[-+].*mayCreate/.test(line));
	sample("rule-diff.txt", [
		`$ git diff ${RULE}`,
		"…",
		...lines,
		"…",
		`$ pnpm psytogen ${DIFF}`,
		diffed.trimEnd(),
	]);
	const marked = new Set(
		[...diffed.matchAll(/^~ modules\.(\w+)\.services\.(\w+)\./gm)].map(
			([, module, service]) => `${module} ${service}`,
		),
	);
	const rules = before.split("\n");
	const from = rules.findIndex((line) => line.includes("mayCreate"));
	const to = rules.findIndex(
		(line, i) => i > from && /^export const \w+ = rule\(/.test(line),
	);
	const changes = {
		cards: Object.fromEntries(
			placed.model.cards
				.filter(
					(card) =>
						card.kind === "service" &&
						marked.has(`${card.module} ${card.label}`),
				)
				.map((card) => [card.id, "changed"]),
		),
	};
	const map = await drawing(placed, routed, after, changes);
	git("checkout", "--", RULE);

	const manifest = JSON.parse(psytogen("map --format json"));
	save(
		"walk.json",
		walkOf(map, manifest, (file) => readFileSync(join(root, file), "utf8")),
	);
	save("map.json", {
		project: PROJECT,
		version: VERSION,
		commands: [NEW, ...GROWN, PAGE, "check", "view", DIFF],
		check: checked.trimEnd().split("\n"),
		change: { file: RULE, before: rules.slice(from, to + 1), lines },
		diff: { command: DIFF, lines: diffed.trimEnd().split("\n") },
		...map,
	});

	const names = readdirSync(join(INSTALLED, "reference/commands")).map((file) =>
		file.slice(0, -3).replace(/^add-/, "add "),
	);
	const commands = {};
	const wrote = (line) => {
		commands[nameOf(line, names)] ??= {
			run: line,
			writes: Object.fromEntries(written()),
		};
		commit(line);
	};
	start("every", NEW_SSR);
	wrote(NEW_SSR);
	install();
	for (const line of [...GROWN, ...REST]) {
		grow(line);
		wrote(line);
		if (line === TOTALS)
			sample("read-model.txt", [
				/export const totalsReadModel[\s\S]*?\n\}\);/.exec(
					readFileSync(
						join(root, "backend/src/modules/Order/readModels.ts"),
						"utf8",
					),
				)[0],
			]);
		if (line === EVAL) await printEval();
		if (line !== AGENT) continue;
		sample("models.txt", [
			/export const MODELS[\s\S]*?\n\};/.exec(
				readFileSync(
					join(root, "backend/src/providers/models/models.ts"),
					"utf8",
				),
			)[0],
		]);
		const source = readFileSync(join(root, `${TRIAGE}.ts`), "utf8");
		sample("agent-type.txt", [
			source.slice(source.indexOf("export const definition")).trimEnd(),
		]);
	}

	const alone = "add ways-of-working";
	const bare = join(scratch, "bare");
	mkdirSync(bare);
	run(bare, process.execPath, [join(cli(), "dist/main.js"), ...wordsOf(alone)]);
	commands[alone] = {
		run: alone,
		writes: Object.fromEntries(
			readdirSync(bare, { recursive: true, withFileTypes: true })
				.filter((entry) => entry.isFile())
				.map((entry) => join(entry.parentPath, entry.name))
				.map((path) => [path.slice(bare.length + 1), "+"]),
		),
	};

	const open = join(root, "docs/briefs/todo--an-order-can-be-gifted.md");
	writeFileSync(
		open,
		"---\narea: Order\ntype: Feature\npriority: Low\n---\n\n# An order can be gifted\n",
	);
	commit("an open brief");
	const kept = git("ls-files")
		.split("\n")
		.filter((path) => path !== "" && !open.endsWith(path));
	for (const line of READ) {
		const reads = (await traced(line)).filter((path) => kept.includes(path));
		const name = nameOf(line, names);
		commands[name] = {
			run: line,
			writes: Object.fromEntries(written()),
			reads,
		};
		git("reset", "-q", "--hard");
	}

	const gave = psytogen(TOOL);
	const given = git("diff", "-U0", "--", `${TRIAGE}.tools.ts`)
		.split("\n")
		.filter((line) => /^\+\s*agentTool\(/.test(line));
	const holds = psytogen("check")
		.split("\n")
		.filter((line) => line.startsWith("deviations:"));
	sample("agent-tool.txt", [
		`$ pnpm psytogen ${TOOL}`,
		gave.trimEnd(),
		`$ git diff ${TRIAGE}.tools.ts`,
		"…",
		...given,
		"…",
		"$ pnpm psytogen check",
		"…",
		...holds,
		"…",
	]);
	const AGENTS = "map --format text --around Order.triage";
	const card = psytogen(AGENTS)
		.split(/\n(?! )/)[0]
		.split("\n");
	const said = [];
	for (const each of card)
		if (
			/^flow:|^ {2}(acts for|memory|stopped|resumed|offers|models|limits):?/.test(
				each,
			)
		)
			said.push(each);
		else if (said.at(-1) !== "…") said.push("…");
	sample("agent-map.txt", [`$ pnpm psytogen ${AGENTS}`, ...said, "…"]);
	written();
	git("reset", "-q", "--hard");

	rmSync(join(OUT, "reference"), { recursive: true, force: true });
	for (const name of names) {
		const file = `${name.replaceAll(" ", "-")}.md`;
		save(
			`reference/${file}`,
			readFileSync(join(INSTALLED, "reference/commands", file), "utf8"),
		);
		commands[name] ??= { writes: {} };
	}
	const files = kept.sort();
	const places = new Map(files.map((path, i) => [path, i]));
	const placeOf = (path) => {
		const place = places.get(path);
		if (place === undefined) throw new Error(`${path}: not in the project`);
		return place;
	};
	save("commands.json", {
		project: PROJECT,
		version: VERSION,
		files,
		commands: Object.fromEntries(
			Object.entries(commands)
				.sort(([a], [b]) => (a < b ? -1 : 1))
				.map(([name, { run: line, writes, reads = [] }]) => [
					name,
					{
						...(line === undefined ? {} : { run: line }),
						writes: Object.entries(writes)
							.filter(([, how]) => how === "+")
							.map(([path]) => placeOf(path)),
						inserts: Object.entries(writes)
							.filter(([, how]) => how === "~")
							.map(([path]) => placeOf(path)),
						reads: reads.map(placeOf),
					},
				]),
		),
	});
	printPassages();
	await printFlows();
	await printStart();
	printSite();
	process.stdout.write(`written: ${OUT}\n`);
} finally {
	if (existsSync(scratch) && process.env.KEEP !== "1")
		rmSync(scratch, { recursive: true, force: true });
	else process.stdout.write(`kept: ${root}\n`);
}
