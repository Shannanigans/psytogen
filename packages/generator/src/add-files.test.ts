import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ERASED_FILE } from "@psytogen/flow";
import { afterEach, expect, test, vi } from "vitest";
import { addAgent } from "./add-agent.js";
import { addAgentType } from "./add-agent-type.js";
import { addClient } from "./add-client.js";
import { addEntity } from "./add-entity.js";
import {
	addFiles,
	DEVELOPMENT_STORE_KEY,
	GARAGE_IMAGE,
	S3_CLIENT_PACKAGE,
	S3_CLIENT_VERSION,
} from "./add-files.js";
import { addFlow } from "./add-flow.js";
import { addGdpr } from "./add-gdpr.js";
import { addModule } from "./add-module.js";
import { addPage } from "./add-page.js";
import { newProject } from "./new-project.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const tree = (dir: string, prefix = ""): Record<string, string> => {
	const out: Record<string, string> = {};
	for (const name of readdirSync(join(dir, prefix)).sort()) {
		const path = prefix === "" ? name : `${prefix}/${name}`;
		if (statSync(join(dir, path)).isDirectory()) {
			Object.assign(out, tree(dir, path));
		} else {
			out[path] = readFileSync(join(dir, path), "utf8");
		}
	}
	return out;
};

const read = (dir: string, path: string) =>
	readFileSync(join(dir, ...path.split("/")), "utf8");

const project = (options: { auth?: boolean; flow?: boolean } = {}) => {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-files-"));
	made.push(dir);
	newProject(dir, {
		name: "demo",
		mapper: "link:/m",
		flow: "link:/f",
		runtime: "link:/r",
		cli: "link:/c",
		...(options.auth === false ? { auth: false } : {}),
	});
	if (options.flow !== false) {
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addFlow(dir, {
			module: "Order",
			name: "fulfil",
			flow: "link:/f",
			runtime: "link:/r",
		});
	}
	return dir;
};

test("add files writes the Files module, its store's settings, caps and compose service, and gives the worker its files; again, it writes nothing", () => {
	const dir = project();
	const first = addFiles(dir);
	expect(first.written).toEqual(
		expect.arrayContaining([
			"backend/src/modules/Files/files.ts",
			"backend/src/modules/Files/gateways/erase.ts",
			"backend/src/modules/Files/gateways/put.test.ts",
			"backend/src/modules/Files/gateways/put.ts",
			"backend/src/modules/Files/gateways/read.ts",
			"backend/src/modules/Files/module.ts",
			"backend/src/modules/Files/objects.test.ts",
			"backend/src/modules/Files/objects.ts",
			"backend/src/modules/Files/rule.ts",
			"backend/src/modules/Files/services/upload.ts",
			"backend/test/integrated/Files.test.ts",
			"storage/garage.toml",
			".env.example",
		]),
	);
	expect(
		first.insertions.flatMap(({ outcome, lines }) =>
			outcome === "inserted" ? [] : [[outcome, ...lines]],
		),
	).toEqual([
		[
			"present",
			'import { registerRoutes as registerFilesRoutes } from "../../modules/Files/routes.ts";',
		],
		["present", "registerFilesRoutes(app);"],
		["present", "handle,"],
	]);
	expect(first.dependencies).toEqual([
		`${S3_CLIENT_PACKAGE}@${S3_CLIENT_VERSION}`,
	]);
	const compose = read(dir, "compose.yaml");
	expect(compose).toContain(`    image: ${GARAGE_IMAGE}`);
	expect(compose).toContain("    S3_ENDPOINT: http://storage:3900");
	expect(compose).toMatch(/\n {2}storage:\n {2}# psytogen:volume-names\n/);
	expect(read(dir, "backend/src/providers/env/env.ts")).toContain(
		'export const S3_ENDPOINT = Config.String("S3_ENDPOINT").pipe(',
	);
	const limits = read(dir, "backend/src/modules/Journal/limits.ts");
	expect(limits).toContain("export const MAX_FILE_BYTES = 10 * 1024 * 1024;");
	expect(limits).toContain("export const MOST_MESSAGE_FILES = 10;");
	expect(limits).toContain("export const FILE_TYPES = [");
	const index = read(dir, "backend/src/wiring/server/index.ts");
	expect(index).toContain(
		'import { files } from "../../modules/Files/files.ts";',
	);
	expect(index).toMatch(/\n\t\tfiles,\n\t\t\/\/ psytogen:worker\n/);
	expect(index).toMatch(/\n\tobjectStore\(\);\n\t\/\/ psytogen:start\n/);
	expect(read(dir, ".env.example")).toContain(
		`S3_ACCESS_KEY_ID=${DEVELOPMENT_STORE_KEY}`,
	);
	expect(JSON.parse(read(dir, "backend/package.json")).dependencies).toEqual(
		expect.objectContaining({ [S3_CLIENT_PACKAGE]: S3_CLIENT_VERSION }),
	);
	expect(
		readdirSync(join(dir, "backend/src/modules/Files/services")).sort(),
	).toEqual(["open.test.ts", "open.ts", "upload.test.ts", "upload.ts"]);
	const before = tree(dir);
	const again = addFiles(dir);
	expect(again.written).toEqual([]);
	expect(again.insertions.map((each) => each.outcome)).toEqual(
		again.insertions.map(() => "present"),
	);
	expect(again.dependencies).toBeUndefined();
	expect(again.byHand).toBeUndefined();
	expect(tree(dir)).toEqual(before);
});

test("add files is refused, nothing written, in a project with no sign-in, with no flow engine, or whose Files module it did not write", () => {
	const own = project();
	mkdirSync(join(own, "backend/src/modules/Files"), { recursive: true });
	writeFileSync(
		join(own, "backend/src/modules/Files/module.ts"),
		"export const mine = 1;\n",
	);
	const bare = project();
	addModule(bare, { name: "Files" });
	for (const [dir, words] of [
		[
			bare,
			"this command did not write it (no mayKeep in backend/src/modules/Files/rule.ts): give that module another name",
		],
		[
			own,
			"add files is refused, nothing written: backend/src/modules/Files/module.ts is there, and add module did not write it",
		],
		[
			project({ auth: false }),
			"add files is refused, nothing written: this project was written --no-auth, and a file is kept for a person signed in",
		],
		[
			project({ flow: false }),
			"add files is refused, nothing written: the flow engine reads a person's files, and this project has none (no backend/src/modules/Journal/limits.ts): run psytogen add flow first",
		],
	] as const) {
		const before = tree(dir);
		expect(() => addFiles(dir)).toThrow(words);
		expect(tree(dir)).toEqual(before);
	}
});

test("add files offers upload at POST /api/files behind the session and bounds the server's body by MAX_FILE_BYTES; the sends and the chat panel take files the same whether written before add files or after it, the page showing an erased file in the engine's words", () => {
	const talk = (dir: string) => {
		addAgent(dir, { now: new Date("2026-11-04T12:00:00Z") });
		addAgentType(dir, {
			module: "Order",
			name: "triage",
			flow: "link:/f",
			runtime: "link:/r",
			model: "link:/model",
		});
		addClient(dir, { client: "web", form: "spa", base: "/" });
		addPage(dir, { name: "talk", path: "/talk/:id", streams: "Order.triage" });
	};
	const before = project();
	talk(before);
	addFiles(before);
	const after = project();
	addFiles(after);
	talk(after);
	const taking = [
		"backend/src/modules/Order/services/triageSend.ts",
		"backend/src/modules/Agent/services/send.ts",
		"clients/web/src/ConversationPanel.tsx",
		"clients/web/src/upload.ts",
		"backend/src/modules/Files/routes.ts",
		"backend/src/wiring/server/app.ts",
		"backend/src/modules/Files/services/held.ts",
		"backend/src/modules/Files/services/held.test.ts",
	];
	for (const file of taking.filter((each) => !each.endsWith("app.ts"))) {
		expect(read(after, file)).toBe(read(before, file));
	}
	expect(read(before, taking[0] as string)).toContain(
		"\t\t\t\tkept: yield* held.run({ files: payload.files ?? [] }),\n\t\t\t\t// psytogen:files\n",
	);
	expect(read(before, taking[1] as string)).toContain(
		'import { held } from "../../Files/services/held.ts";',
	);
	expect(read(before, taking[2] as string)).toMatch(
		/import \{ upload \} from "\.\/upload\.ts";[\s\S]*\tupload,\n\t\/\/ psytogen:files\n/,
	);
	expect(read(before, "clients/web/src/chat.ts")).toContain(
		`export const ERASED_FILE = ${JSON.stringify(ERASED_FILE)};`,
	);
	expect(read(before, taking[4] as string)).toContain(
		'\t\turl: "/api/files",\n\t\tonRequest: [requireSession],\n\t\thandler: handle(filesUpload),',
	);
	expect(read(before, taking[5] as string)).toMatch(
		/\ttakeFiles\(app\);\n[\s\S]*\t\/\/ psytogen:routes\n/,
	);
	const none = project();
	talk(none);
	expect(read(none, taking[0] as string)).not.toContain("held");
	expect(read(none, taking[2] as string)).not.toContain("upload,");
});

test("add files offers open at GET /api/files/:sha256 with no session asked by the route; with GDPR support, whichever came first, the project holds the same files, the module's registration leaves open open to whoever owes terms, and neither command run again writes anything", () => {
	const linked = {
		flow: "link:/f",
		runtime: "link:/r",
		now: new Date("2026-11-04T12:00:00Z"),
	};
	const first = project();
	addFiles(first);
	expect(read(first, "backend/src/modules/Files/routes.ts")).toContain(
		'\t\turl: "/api/files/:sha256",\n\t\thandler: handle(filesOpen),',
	);
	expect(readdirSync(join(first, "backend/src/modules/Files"))).not.toContain(
		"registration.ts",
	);
	addGdpr(first, linked);
	const second = project();
	addGdpr(second, linked);
	addFiles(second);
	const inOrderAdded = [
		"backend/psytogen.ts",
		"backend/src/wiring/trpc/appRouter.ts",
	];
	const written = (dir: string) =>
		Object.fromEntries(
			Object.entries(tree(dir)).map(([path, text]) => [
				path,
				inOrderAdded.includes(path) ? text.split("\n").sort() : text,
			]),
		);
	expect(written(second)).toEqual(written(first));
	expect(read(first, "backend/src/modules/Files/registration.ts")).toContain(
		"\tungated: [open],\n",
	);
	for (const dir of [first, second]) {
		const before = tree(dir);
		expect(addFiles(dir).written).toEqual([]);
		expect(addGdpr(dir, linked).written).toEqual([]);
		expect(tree(dir)).toEqual(before);
	}
});
