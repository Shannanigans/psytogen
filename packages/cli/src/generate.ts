import { spawnSync } from "node:child_process";
import {
	appendFileSync,
	constants,
	copyFileSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	statSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	addAdapter,
	addAgent,
	addAgentType,
	addBackup,
	addClient,
	addCorpus,
	addDeploy,
	addEntity,
	addEval,
	addFiles,
	addFlow,
	addGateway,
	addGdpr,
	addMigration,
	addModule,
	addPage,
	addPolicies,
	addPort,
	addProvisioning,
	addReadModel,
	addSeo,
	addService,
	addSurface,
	addTable,
	addTemplate,
	addWaysOfWorking,
	BACKEND_PACKAGE,
	clientProblem,
	directoryProblem,
	FIRST_PORT,
	type Formatting,
	HOST_STEPS,
	kindOf,
	leadOf,
	lineEnding,
	markOf,
	NEXT_STEPS,
	NO_SERVER_STEPS,
	newProject,
	serverProblem,
} from "@psytogen/generator";
import {
	type ClientForm,
	packedManifest,
	readPsytogenPackages,
	releaseOf,
	tarballFiles,
	VENDOR,
} from "@psytogen/mapper";
import { formatterOf } from "./commands/parse.js";
import type { AddForm, Environment, NewProject } from "./inputs.js";
import { RECIPE, RECIPE_HEAD, shellWord } from "./recipe.js";
import { firstLine } from "./text.js";

const INSTALLS = {
	flow: "the flow engine's dependencies",
	"agent-type": "the agent type's model adapter",
	corpus: "the corpus's embedding adapter",
	surface: "the MCP provider's dependency",
	gateway: "the gateway's MCP client",
	files: "the S3 API's client",
	page: "what shows a policy's text",
	client: "what the client's kind adds to the back end's package",
} as const;

const FORMATTED = /\.(?:[cm]?[jt]sx?|jsonc?|css)$/;

function formatWith(
	formatter: string,
	root: string,
	files: readonly string[],
	env: Environment | undefined,
): string | undefined {
	const kinds = files.filter((file) => FORMATTED.test(file));
	if (kinds.length === 0) return undefined;
	const ran = spawnSync(
		formatter,
		[
			"check",
			"--write",
			"--linter-enabled=false",
			"--no-errors-on-unmatched",
			...kinds,
		],
		{ cwd: root, env, stdio: "ignore" },
	);
	return ran.status === 0
		? undefined
		: `not formatted: run pnpm exec biome check --write ${kinds.join(" ")}`;
}

const SERVES: {
	readonly [F in ClientForm | "none"]: (client: string, base: string) => string;
} = {
	none: () => "the server on http://127.0.0.1:3000",
	spa: (client, base) =>
		`the server on http://127.0.0.1:3000, the client ${client} on http://localhost:${FIRST_PORT}${base === "/" ? "" : base}`,
	ssr: () => "the server and its pages on http://127.0.0.1:3000",
};

function recorded(
	root: string,
	release: () => string,
	line: readonly string[],
	written: readonly string[],
): readonly string[] {
	if (written.length === 0) return written;
	const file = join(root, RECIPE);
	const text = existsSync(file) ? readFileSync(file, "utf8") : undefined;
	const end = text === undefined ? "\n" : lineEnding(text);
	const before =
		text === undefined
			? `${RECIPE_HEAD}${end}`
			: text === "" || text.endsWith("\n")
				? ""
				: end;
	appendFileSync(
		file,
		`${before}${release()} ${line.map(shellWord).join(" ")}${end}`,
	);
	return [...written, RECIPE];
}

function copiedRelease(release: string): string | undefined {
	const { version, psytogenBuild } =
		packedManifest(join(release, "psytogen-cli.tgz")) ?? {};
	return typeof version === "string"
		? releaseOf({ version, psytogenBuild })
		: undefined;
}

function ownManifest(): { version: string; psytogenBuild?: unknown } {
	return JSON.parse(readFileSync(join(cliDirectory(), "package.json"), "utf8"));
}

const versionOf = (release: string): string => release.split("+")[0] as string;

function runningRelease(root: string): string {
	const own = ownManifest();
	const held = join(root, VENDOR);
	const as =
		typeof own.psytogenBuild === "string" || notThisBuild(held) !== undefined
			? undefined
			: copiedRelease(held);
	return as ?? releaseOf(own);
}

function nextSteps(
	dir: string,
	here: boolean,
	client: NewProject["client"],
	server: boolean,
): string[] {
	const cd = here ? [] : [`  cd ${shellWord(dir)}`];
	if (!server) {
		return ["next:", ...cd, ...NO_SERVER_STEPS.map((step) => `  ${step}`)];
	}
	const steps = NEXT_STEPS.map((step) => `  ${step}`);
	const last = steps.length - 1;
	const serves = SERVES[client?.form ?? "none"](
		client?.client ?? "",
		client?.base ?? "/",
	);
	steps[last] = `${steps[last]}  (${serves})`;
	return [
		"next:",
		...cd,
		...steps,
		"or, the server on this machine (never both at once: they take the same ports):",
		...HOST_STEPS.map((step) => `  ${step}`),
	];
}

export const RELEASE_FILES = [
	"psytogen-cli.tgz",
	"psytogen-flow.tgz",
	"psytogen-generator.tgz",
	"psytogen-mapper.tgz",
	"psytogen-model.tgz",
	"psytogen-observatory.tgz",
	"psytogen-runtime.tgz",
] as const;

const COMPILED_TEST = /^dist\/(?:.*\.(test|support)\.(js|d\.ts)|fixtures\/.*)$/;

function packedFiles(directory: string): Map<string, Buffer> {
	const manifest = JSON.parse(
		readFileSync(join(directory, "package.json"), "utf8"),
	) as { files?: unknown };
	const listed = Array.isArray(manifest.files) ? manifest.files : [];
	const files = new Map<string, Buffer>();
	const walk = (path: string): void => {
		const at = join(directory, path);
		const stat = statSync(at, { throwIfNoEntry: false });
		if (stat === undefined) return;
		if (stat.isDirectory()) {
			for (const child of readdirSync(at)) walk(`${path}/${child}`);
		} else if (stat.isFile() && !COMPILED_TEST.test(path)) {
			files.set(path, readFileSync(at));
		}
	};
	for (const entry of listed) if (typeof entry === "string") walk(entry);
	return files;
}

function releaseDifference(
	tarball: string,
	directory: string,
): string | undefined {
	const theirs = tarballFiles(tarball);
	if (theirs === undefined) return "is not a tarball";
	const ours = packedFiles(directory);
	for (const written of [
		"package.json",
		"README.md",
		"LICENSE",
		"GENERATED-FILES.md",
	]) {
		if (!theirs.delete(written)) return `differs at ${written}`;
		ours.delete(written);
	}
	const paths = [...new Set([...theirs.keys(), ...ours.keys()])].sort((a, b) =>
		a < b ? -1 : a > b ? 1 : 0,
	);
	for (const path of paths) {
		const a = theirs.get(path);
		const b = ours.get(path);
		if (a === undefined || b === undefined || !a.equals(b)) {
			return `differs at ${path}`;
		}
	}
	return undefined;
}

function copyRelease(
	release: string,
	target: string,
): { written: string[]; skipped: string[] } {
	const written: string[] = [];
	const skipped: string[] = [];
	mkdirSync(join(target, VENDOR), { recursive: true });
	for (const file of RELEASE_FILES) {
		const path = `${VENDOR}/${file}`;
		if (existsSync(join(target, path))) {
			skipped.push(path);
			continue;
		}
		copyFileSync(
			join(release, file),
			join(target, path),
			constants.COPYFILE_EXCL,
		);
		written.push(path);
	}
	return { written, skipped };
}

function cliDirectory(): string {
	return dirname(dirname(fileURLToPath(import.meta.url)));
}

function generatorDirectory(): string {
	const entry = fileURLToPath(import.meta.resolve("@psytogen/generator"));
	return dirname(dirname(entry));
}

export function newProblem(project: NewProject): string | undefined {
	const problem = newRefusal(project);
	return problem === undefined
		? undefined
		: firstLine(problem).split(project.target).join(project.dir);
}

function newRefusal(project: NewProject): string | undefined {
	const { target, release } = project;
	const directory = directoryProblem(target, project.name, project.dir);
	if (directory !== undefined) {
		return `new is refused, nothing written: ${directory}`;
	}
	const refused =
		project.client === undefined
			? undefined
			: clientProblem(target, project.client);
	if (refused !== undefined) {
		return `new --client is refused, nothing written: ${refused}`;
	}
	if (release === undefined) {
		return typeof ownManifest().psytogenBuild === "string"
			? undefined
			: "new is refused, nothing written: this is Psytogen's checkout, whose version is on no registry; give --psytogen <directory>, a release packed from it (pnpm release <version>)";
	}
	const absent = RELEASE_FILES.filter(
		(file) => !existsSync(join(release, file)),
	);
	if (absent.length > 0) {
		return `new is refused, nothing written: ${project.psytogen} holds no ${absent.join(", ")}`;
	}
	const different = notThisBuild(release);
	if (different !== undefined) {
		return `new is refused, nothing written: ${project.psytogen} is not a release of this build: ${different}; pack one from this build (pnpm release <version>, in Psytogen's checkout)`;
	}
	return undefined;
}

function notThisBuild(release: string): string | undefined {
	for (const [file, running] of [
		["psytogen-cli.tgz", cliDirectory()],
		["psytogen-generator.tgz", generatorDirectory()],
	] as const) {
		const difference = releaseDifference(join(release, file), running);
		if (difference !== undefined) return `${file} ${difference}`;
	}
	return undefined;
}

export function newWritten(project: NewProject): string {
	const { target, release } = project;
	const copied = release === undefined ? undefined : copiedRelease(release);
	const version = versionOf(copied ?? runningRelease(target));
	const kind =
		project.client === undefined ? undefined : kindOf(project.client.form);
	const made = newProject(target, {
		name: project.name,
		mapper: version,
		flow: version,
		runtime: version,
		cli: version,
		vendored: release !== undefined,
		auth: project.auth,
		server: project.server,
		harness: project.harness,
		...(kind === undefined ? {} : { backendPackage: kind.server }),
	});
	const client =
		project.client === undefined
			? undefined
			: addClient(target, project.client);
	const { written, skipped } = summary([
		made,
		...(client === undefined ? [] : [client]),
		...(release === undefined ? [] : [copyRelease(release, target)]),
	]);
	const formatter = formatterOf(target);
	const unformatted =
		formatter === undefined
			? undefined
			: formatWith(formatter, target, written, project.env);
	const all = recorded(
		target,
		() => copied ?? runningRelease(target),
		project.line,
		written,
	);
	const lines = [
		`written ${all.length} · skipped ${skipped.length}`,
		...skipped.map((path) => `  ${path}`),
		...byHand(client?.insertions ?? []),
		...replaced(client?.insertions ?? []),
		...(client?.byHand ?? []),
		...(client?.dependency === undefined
			? []
			: [`run by hand, for ${INSTALLS.client}: ${client.dependency}`]),
		...(unformatted === undefined ? [] : [unformatted]),
		...(made.written.includes("package.json")
			? nextSteps(project.dir, project.here, project.client, project.server)
			: []),
	];
	return `${lines.join("\n")}\n`;
}

function summary(
	results: readonly {
		readonly written: readonly string[];
		readonly skipped: readonly string[];
		readonly insertions?: readonly { file: string; outcome: string }[];
		readonly dependencies?: readonly string[];
	}[],
): { written: string[]; skipped: string[] } {
	const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
	const written = new Set<string>();
	for (const result of results) {
		for (const path of result.written) written.add(path);
		for (const insertion of result.insertions ?? []) {
			if (
				insertion.outcome === "inserted" ||
				insertion.outcome === "replaced"
			) {
				written.add(insertion.file);
			}
		}
		if ((result.dependencies ?? []).length > 0)
			written.add("backend/package.json");
	}
	const skipped = new Set<string>();
	for (const result of results) {
		for (const path of result.skipped) {
			if (!written.has(path)) skipped.add(path);
		}
	}
	return {
		written: [...written].sort(order),
		skipped: [...skipped].sort(order),
	};
}

function byHand(
	insertions: readonly (
		| { file: string; anchor: string; outcome: string; line: string }
		| {
				file: string;
				anchor: string;
				outcome: string;
				lines: readonly string[];
				mark?: string;
		  }
	)[],
): string[] {
	return insertions
		.filter((i) => i.outcome === "absent")
		.flatMap((i) => {
			const head = `add by hand to ${i.file} (no single ${markOf(i)}):`;
			const block = "lines" in i ? i.lines : [i.line];
			return block.length === 1
				? [`${head} ${block[0]}`]
				: [head, ...block.map((line) => `  ${line}`)];
		});
}

function replaced(insertions: Parameters<typeof byHand>[0]): string[] {
	return insertions
		.filter((i) => i.outcome === "replaced")
		.map((i) => {
			const first = "lines" in i ? (i.lines[0] as string) : i.line;
			return `replaced in ${i.file}, its words changed: ${leadOf(first) ?? first}`;
		});
}

type AddKind = Exclude<AddForm["kind"], "ways-of-working">;

type AddResult = {
	written: string[];
	skipped: string[];
	insertions: Parameters<typeof byHand>[0];
	dependencies?: string[];
	into?: string;
	dependency?: string;
};

const ADDERS: {
	[K in AddKind]: (
		target: string,
		form: Extract<AddForm, { kind: K }>,
		formatting: Formatting,
		version: string,
	) => AddResult;
} = {
	module: (target, form, formatting) =>
		addModule(target, { name: form.name, ...formatting }),
	entity: (target, form, formatting) =>
		addEntity(target, { name: form.name, ...formatting }),
	service: (target, form, formatting) =>
		addService(target, { ...form.service, ...formatting }),
	gateway: (target, form, formatting) =>
		addGateway(target, { ...form.gateway, ...formatting }),
	port: (target, form, formatting) =>
		addPort(target, { ...form.port, ...formatting }),
	adapter: (target, form, formatting) =>
		addAdapter(target, { ...form.adapter, ...formatting }),
	template: (target, form, formatting) => ({
		...addTemplate(target, { ...form.template, ...formatting }),
		insertions: [],
	}),
	surface: (target, form, formatting) =>
		addSurface(target, { ...form.surface, ...formatting }),
	flow: (target, form, formatting, version) =>
		addFlow(target, {
			module: form.module,
			name: form.name,
			flow: version,
			runtime: version,
			...(form.startOnly === true ? { startOnly: true } : {}),
			...(form.on === undefined ? {} : { on: form.on }),
			...formatting,
		}),
	eval: (target, form, formatting) =>
		addEval(target, {
			module: form.module,
			flow: form.flow,
			...formatting,
		}),
	migration: (target, form, formatting) =>
		addMigration(target, {
			module: form.module,
			flow: form.flow,
			from: form.from,
			...formatting,
		}),
	"read-model": (target, form, formatting) =>
		addReadModel(target, {
			module: form.module,
			name: form.name,
			from: form.from,
			kept: form.kept,
			tables: form.tables,
			...formatting,
		}),
	page: (target, form, formatting) =>
		addPage(target, {
			name: form.name,
			path: form.path as string,
			...(form.reads[0] === undefined ? {} : { reads: form.reads[0] }),
			...(form.access === undefined ? {} : { access: form.access }),
			tools: [...form.tools],
			...(form.streams[0] === undefined ? {} : { streams: form.streams[0] }),
			...(form.policy[0] === undefined ? {} : { policy: form.policy[0] }),
			...(form.render[0] === undefined ? {} : { render: form.render[0] }),
			...(form.client === undefined ? {} : { client: form.client }),
			...formatting,
		}),
	client: (target, form) =>
		addClient(target, {
			client: form.client,
			form: form.form,
			base: form.base,
		}),
	seo: (target, form, formatting) =>
		addSeo(target, { module: form.module, ...formatting }),
	agent: (target, form) => addAgent(target, { access: form.access }),
	corpus: (target, form, formatting, version) =>
		addCorpus(target, {
			module: form.module,
			dims: form.dims,
			read: form.read,
			write: form.write,
			flow: version,
			runtime: version,
			model: version,
			...formatting,
		}),
	"agent-type": (target, form, formatting, version) =>
		addAgentType(target, {
			module: form.module,
			name: form.name,
			flow: version,
			runtime: version,
			model: version,
			modelName: form.model,
			...formatting,
		}),
	provisioning: (target, _form, formatting) =>
		addProvisioning(target, formatting),
	files: (target, _form, formatting) => addFiles(target, formatting),
	policies: (target, _form, formatting) => addPolicies(target, formatting),
	gdpr: (target, _form, formatting, version) =>
		addGdpr(target, {
			flow: version,
			runtime: version,
			...formatting,
		}),
	backup: (target, _form, formatting, version) =>
		addBackup(target, {
			flow: version,
			runtime: version,
			...formatting,
		}),
	deploy: (target, form, formatting) =>
		addDeploy(target, { target: form.target, ...formatting }),
	table: (target, form, formatting) =>
		addTable(target, { ...form.table, ...formatting }),
};

function needsServer(
	form: Exclude<AddForm, { kind: "ways-of-working" }>,
): boolean {
	switch (form.kind) {
		case "surface":
			return form.surface.binding !== "command";
		case "gateway":
			return (
				form.gateway.delivers === true ||
				form.gateway.receives !== undefined ||
				form.gateway.mcp !== undefined
			);
		case "module":
		case "service":
		case "port":
		case "adapter":
		case "template":
			return false;
		default:
			return true;
	}
}

export function addProblem(
	root: string,
	form: Exclude<AddForm, { kind: "ways-of-working" }>,
): string | undefined {
	return needsServer(form)
		? serverProblem(root, `add ${form.kind}`)
		: undefined;
}

export function addWritten(
	root: string,
	form: AddForm,
	env: Environment | undefined,
	line: readonly string[],
): string {
	if (form.kind === "ways-of-working") return docsWritten(root, line);
	const adder = ADDERS[form.kind] as (
		target: string,
		form: AddForm,
		formatting: Formatting,
		version: string,
	) => AddResult;
	const formatter = formatterOf(root);
	const result = adder(
		root,
		form,
		{ formatted: formatter !== undefined },
		versionOf(
			readPsytogenPackages(root).packages?.["@psytogen/cli"] ??
				runningRelease(root),
		),
	);
	const { insertions } = result;
	const { written, skipped } = summary([result]);
	const unformatted =
		formatter === undefined
			? undefined
			: formatWith(formatter, root, written, env);
	const all = recorded(root, () => runningRelease(root), line, written);
	const dependency = "dependency" in result ? result.dependency : undefined;
	const dependencies = result.dependencies ?? [];
	const pieces =
		"byHand" in result ? (result as { byHand: string[] }).byHand : [];
	const installs = INSTALLS[form.kind as keyof typeof INSTALLS];
	const lines = [
		`written ${all.length} · skipped ${skipped.length}`,
		...skipped.map((path) => `  ${path}`),
		...byHand(insertions),
		...replaced(insertions),
		...pieces,
		...(dependencies.length === 0
			? []
			: [
					`run pnpm install, to install ${installs} written into ${result.into ?? BACKEND_PACKAGE}: ${dependencies.join(" ")}`,
				]),
		...(dependency === undefined
			? []
			: [`run by hand, for ${installs}: ${dependency}`]),
		...(unformatted === undefined ? [] : [unformatted]),
	];
	return `${lines.join("\n")}\n`;
}

function docsWritten(root: string, line: readonly string[]): string {
	const { written, skipped, readOrder, briefing } = addWaysOfWorking(root);
	const all = recorded(root, () => runningRelease(root), line, written);
	const lines = [
		`written ${all.length} · skipped ${skipped.length}`,
		...skipped.map((path) => `  ${path}`),
		...(readOrder === undefined
			? []
			: [
					`add by hand to ${briefing} (no "## Read in this order" section):`,
					...readOrder.map((line) => (line === "" ? "" : `  ${line}`)),
				]),
	];
	return `${lines.join("\n")}\n`;
}
