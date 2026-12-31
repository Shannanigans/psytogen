import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { place } from "@psytogen/mapper";
import type { FlowInsertion } from "./add-flow.js";
import {
	DECLARATION,
	type Formatting,
	hasServer,
	MODULES,
	moduleNameProblem,
	routerKey,
} from "./add-module.js";
import {
	serviceAlias,
	serviceNameProblem,
	servicePath,
	serviceText,
} from "./add-service.js";
import { OFFERS } from "./add-surface.js";
import { mergeBackendPackage } from "./backend-package.js";
import { BRIEFING_ANCHOR, briefingNamed, briefingPath } from "./new-project.js";
import { HOOKS } from "./roles.js";
import {
	fit,
	readTemplates,
	substitute,
	type TemplateSet,
	templateDirectory,
} from "./templates.js";
import {
	by,
	checkAnchors,
	insertAtAnchor,
	type PlannedInsertion,
	readerOf,
	type Served,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

export const COMMAND_RUNNER = place("host", { host: "command-runner" });

export const COMMAND_TYPES = place("provider", { provider: "command" });

export const COMMAND_SCRIPT = `node ${COMMAND_RUNNER}/main.ts`;

export const COMMAND_NAME_MAX = 32;

const ADD = "add surface";

const MANIFEST = "package.json";

const RUNNER_FORMS = {
	auth: "command-runner/auth/",
	"no-server": "command-runner/no-server/",
} as const;

export type RunnerForm = keyof typeof RUNNER_FORMS | undefined;

export type AddCommandOptions = Formatting & {
	module: string;
	name: string;
	add?: string | undefined;
} & (
		| {
				offers?: string | undefined;
				template?: undefined;
		  }
		| {
				offers?: undefined;
				template: TemplateSet;
		  }
	);

export type AddCommandResult = WriteResult & {
	insertions: FlowInsertion[];
	byHand: string[];
};

export function commandNameProblem(name: string): string | undefined {
	if (!/^[a-z][A-Za-z0-9]*$/.test(name)) {
		return `the command name "${name}" must start with a lower-case letter and hold only letters and digits`;
	}
	if (name.length > COMMAND_NAME_MAX) {
		return `the command name "${name}" is longer than ${COMMAND_NAME_MAX} characters`;
	}
	if (name === "index") {
		return `the command name "index" is refused: its file would be the module's registry, commands/index.ts`;
	}
	return undefined;
}

function performFitted(text: string, alias: string): string {
	const call = [
		`\t\tperform(io, ${alias}, (input, calling, store) =>`,
		`\t\t\trunService(${alias}, input, calling, store),`,
	];
	const fitted = fit(call[0] as string, [
		"\t\tperform(",
		"\t\t\tio,",
		`\t\t\t${alias},`,
		"\t\t\t(input, calling, store) =>",
		"\t\t\t\trunService(",
		...[alias, "input", "calling", "store"].map((each) => `\t\t\t\t\t${each},`),
		"\t\t\t\t),",
	]);
	return fitted.length === 1
		? text
		: text.replace(call.join("\n"), fitted.join("\n"));
}

export function commandFiles(
	module: string,
	name: string,
	offers: { service: string } | { template: TemplateSet },
	form: RunnerForm,
): Record<string, string> {
	const values = {
		key: routerKey(module),
		name,
		...("service" in offers
			? {
					service: offers.service,
					alias: serviceAlias(module, offers.service),
				}
			: {}),
	};
	const command = readTemplates(templateDirectory("command"));
	const chosen =
		"service" in offers
			? command
			: readTemplates(templateDirectory(offers.template));
	const [file, test] =
		"service" in offers
			? ["offer.ts", "offer.test.ts"]
			: ["command.ts", "command.test.ts"];
	const provider = readTemplates(templateDirectory("command-provider"));
	const directory = `${MODULES}/${module}/commands`;
	const text = substitute(chosen[file] as string, values);
	return {
		[`${directory}/${name}.ts`]:
			"alias" in values ? performFitted(text, values.alias) : text,
		[`${directory}/${name}.test.ts`]: substitute(
			chosen[test] as string,
			values,
		),
		[`${directory}/index.ts`]: command["module/index.ts"] as string,
		...Object.fromEntries(
			Object.entries(provider)
				.filter(([path]) =>
					Object.values(RUNNER_FORMS).every((each) => !path.startsWith(each)),
				)
				.map(([path, text]) => [
					path.startsWith("command-runner/")
						? `${COMMAND_RUNNER}/${path.slice("command-runner/".length)}`
						: `${COMMAND_TYPES}/${path.slice("command/".length)}`,
					form === undefined
						? text
						: (provider[path.replace("command-runner/", RUNNER_FORMS[form])] ??
							text),
				]),
		),
	};
}

export function commandBullet(): string[] {
	return [
		"- Commands: each in `backend/src/modules/<Module>/commands/<name>.ts`, written by `psytogen add",
		"  surface <Module>.<name> --binding command` and listed in the module's `commands/index.ts`.",
		"  `pnpm command <key>.<name> [args]` runs one. A command reads a config value with",
		"  `readConfig(<export>)` of the Env provider.",
		"  Detail: `pnpm psytogen project-commands --help`.",
	];
}

export function addCommand(
	root: string,
	options: AddCommandOptions,
): AddCommandResult {
	const { at, files, planned, bullet, briefing, manifest, script } =
		commandPlan(root, options);
	const result = writeTree(root, files);
	const insertions: FlowInsertion[] = [...planned, bullet].map((each) => ({
		file: each.file,
		anchor: each.anchor,
		lines: typeof each.lines === "string" ? [each.lines] : [...each.lines],
		outcome:
			each === bullet && briefing === undefined
				? "absent"
				: insertAtAnchor(at(each.file), each.anchor, each.lines, each.key),
	}));
	const written = [...result.written];
	const byHand: string[] = [];
	if (script === undefined) {
		writeFileSync(
			at(MANIFEST),
			mergeBackendPackage(manifest, {
				dependencies: {},
				devDependencies: {},
				scripts: { command: COMMAND_SCRIPT },
			}),
		);
		written.push(MANIFEST);
		written.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
	} else if (script !== COMMAND_SCRIPT) {
		byHand.push(
			`add by hand to ${MANIFEST} (scripts): "command": "${COMMAND_SCRIPT}"`,
		);
	}
	return { written, skipped: result.skipped, insertions, byHand };
}

export function withCommand<
	T extends WriteResult & { insertions: FlowInsertion[]; byHand?: string[] },
>(root: string, options: AddCommandOptions, done: T): T {
	const command = addCommand(root, options);
	const sorted = (paths: readonly string[]) =>
		[...paths].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
	const byHand = [...(done.byHand ?? []), ...command.byHand];
	const written = sorted([...done.written, ...command.written]);
	return {
		...done,
		written,
		skipped: sorted(
			[...new Set([...done.skipped, ...command.skipped])].filter(
				(path) => !written.includes(path),
			),
		),
		insertions: [...done.insertions, ...command.insertions],
		...(done.byHand === undefined && byHand.length === 0 ? {} : { byHand }),
	};
}

export function commandPlan(
	root: string,
	options: AddCommandOptions,
	pending: Readonly<Record<string, string>> = {},
) {
	const { module, name, offers, template } = options;
	const add = options.add ?? ADD;
	const offered = template === undefined ? (offers ?? name) : undefined;
	const problem =
		moduleNameProblem(module, options) ??
		commandNameProblem(name) ??
		(offered === undefined ? undefined : serviceNameProblem(offered, options));
	if (problem !== undefined) throw new Error(problem);
	const at = (path: string) => join(root, ...path.split("/"));
	const held = (path: string) =>
		existsSync(at(path)) || Object.hasOwn(pending, path);
	if (!existsSync(at(DECLARATION))) {
		throw new Error(
			`${add} needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	const directory = `${MODULES}/${module}`;
	const moduleFile = `${directory}/module.ts`;
	if (!held(moduleFile)) {
		throw new Error(
			`the module "${module}" is not in this project: no ${moduleFile} (add it with psytogen add module ${module})`,
		);
	}
	const service =
		offered === undefined ? undefined : servicePath(module, offered);
	if (offers !== undefined && service !== undefined && !held(service)) {
		throw new Error(
			`--offers ${offers} names no service of ${module}: no ${service} (add it with psytogen add service ${module}.${offers})`,
		);
	}
	const server = hasServer(root);
	if (offered !== undefined && server && !existsSync(at(OFFERS))) {
		throw new Error(
			`${add} is refused, nothing written: ${OFFERS} is absent, the offers a command runs its service through, as psytogen new writes it`,
		);
	}
	if (!existsSync(at(MANIFEST))) {
		throw new Error(
			`${add} needs ${MANIFEST} under the root, as psytogen new writes it, to write its script`,
		);
	}
	const manifest = readFileSync(at(MANIFEST), "utf8");
	let script: unknown;
	try {
		const json = JSON.parse(manifest) as { scripts?: Record<string, unknown> };
		script = json?.scripts?.command;
	} catch {
		throw new Error(`${add} cannot write its script: ${MANIFEST} is not JSON`);
	}

	const reader = readerOf(add, root);
	const commandFile = `${directory}/commands/${name}.ts`;
	const registry = `${directory}/commands/index.ts`;
	const entry: Served = {
		anchor: "command-entries",
		key: by.element(`${name}Command`),
	};
	if (
		existsSync(at(commandFile)) &&
		!reader.has(registry, entry.anchor, entry.key)
	) {
		throw new Error(
			`the command "${name}" is refused: ${commandFile} is already there and ${registry} does not list it`,
		);
	}
	const key = routerKey(module);
	const files = {
		...(offers === undefined && service !== undefined && !held(service)
			? { [service]: serviceText(offered as string) }
			: {}),
		...commandFiles(
			module,
			name,
			template === undefined ? { service: offered as string } : { template },
			!server ? "no-server" : existsSync(at(HOOKS)) ? "auth" : undefined,
		),
	};
	const runner = `${COMMAND_RUNNER}/commands.ts`;
	const spread: Served = {
		anchor: "registries",
		key: by.element(`${key}Commands`),
	};
	const planned: PlannedInsertion[] = wantedOf(reader, [
		...[COMMAND_TYPES, COMMAND_RUNNER].map((path) => ({
			file: DECLARATION,
			anchor: "modulePaths",
			lines: [`"${path}",`],
			key: by.element(path),
		})),
		{
			file: runner,
			anchor: "registry-imports",
			lines: [
				`import { COMMANDS as ${key}Commands } from "../../modules/${module}/commands/index.ts";`,
			],
			key: by.imported(
				[`${key}Commands`],
				`../../modules/${module}/commands/index.ts`,
			),
			usedBy: [spread],
		},
		{
			file: runner,
			anchor: "registries",
			lines: [`...${key}Commands,`],
			key: spread.key,
		},
		{
			file: registry,
			anchor: "command-imports",
			lines: [`import { command as ${name}Command } from "./${name}.ts";`],
			key: by.imported([`${name}Command`], `./${name}.ts`),
			usedBy: [entry],
		},
		{
			file: registry,
			anchor: "command-entries",
			lines: [`${name}Command,`],
			key: entry.key,
		},
	]);
	const briefing = briefingPath(root);
	const bullet: PlannedInsertion = {
		file: briefing ?? briefingNamed(root),
		anchor: BRIEFING_ANCHOR,
		lines: commandBullet(),
	};
	checkAnchors(add, root, { ...pending, ...files }, [
		...planned,
		...(briefing === undefined ? [] : [bullet]),
	]);
	return { at, files, planned, bullet, briefing, manifest, script };
}
