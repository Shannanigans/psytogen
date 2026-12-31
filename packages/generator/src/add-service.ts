import { existsSync } from "node:fs";
import { join } from "node:path";
import {
	DECLARATION,
	type Formatting,
	MODULES,
	moduleNameProblem,
	routerKey,
	UNFORMATTED,
} from "./add-module.js";
import {
	HOOKS,
	type RoleInserted,
	roleConstant,
	roleInsertions,
	roleNameProblem,
	roleRefused,
	roleRule,
	roleRuleInsertions,
} from "./roles.js";
import { fit, importLines } from "./templates.js";
import {
	checkAnchors,
	compareModuleNames,
	insertAtAnchor,
	readerOf,
	shownOf,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

const RESERVED = new Set([
	"await",
	"break",
	"case",
	"catch",
	"class",
	"const",
	"continue",
	"debugger",
	"default",
	"delete",
	"do",
	"else",
	"enum",
	"export",
	"extends",
	"false",
	"finally",
	"for",
	"function",
	"if",
	"implements",
	"import",
	"in",
	"instanceof",
	"interface",
	"let",
	"new",
	"null",
	"package",
	"private",
	"protected",
	"public",
	"return",
	"static",
	"super",
	"switch",
	"this",
	"throw",
	"true",
	"try",
	"typeof",
	"var",
	"void",
	"while",
	"with",
	"yield",
]);

const BOUND = {
	service: ["service", "refuse"],
	gateway: ["gateway"],
	port: ["port", "bind", "gateway", "bound", "development"],
	adapter: ["adapter", "bind", "gateway", "bound", "test"],
	template: ["template"],
} as const;

export const SERVICE_NAME_MAX = 32;

export function definerNameProblem(
	kind: keyof typeof BOUND,
	name: string,
	formatting: Formatting = {},
): string | undefined {
	if (!/^[a-z][A-Za-z0-9]*$/.test(name)) {
		return `the ${kind} name "${name}" must start with a lower-case letter and hold only letters and digits`;
	}
	if (formatting.formatted !== true && name.length > SERVICE_NAME_MAX) {
		return `the ${kind} name "${name}" is longer than ${SERVICE_NAME_MAX} characters${UNFORMATTED}`;
	}
	if (RESERVED.has(name) || (BOUND[kind] as readonly string[]).includes(name)) {
		return `the ${kind} name "${name}" is refused: it is a word JavaScript reserves, or a name the ${kind}'s file binds`;
	}
	return undefined;
}

export function serviceNameProblem(
	name: string,
	formatting: Formatting = {},
): string | undefined {
	return definerNameProblem("service", name, formatting);
}

export function servicePath(module: string, name: string): string {
	return `${MODULES}/${module}/services/${name}.ts`;
}

export function serviceTestPath(module: string, name: string): string {
	return `${MODULES}/${module}/services/${name}.test.ts`;
}

export function roleRuleOf(
	module: string,
	role: string,
	text: (file: string) => string | undefined,
) {
	const rules = `${MODULES}/${module}/rule.ts`;
	const held = text(rules);
	if (held === undefined) {
		throw new Error(
			`--access role:${role} is refused in the module ${module}: it has no ${rules}, where a service's role is asked`,
		);
	}
	return [...roleInsertions(role), ...roleRuleInsertions(role, rules, held)];
}

export function serviceAlias(module: string, name: string): string {
	return `${routerKey(module)}${name.slice(0, 1).toUpperCase()}${name.slice(1)}`;
}

export function serviceTestText(
	name: string,
	role: string,
	input: "id" | "none" = "id",
): string {
	const constant = roleConstant(role);
	const refused = roleRefused(role);
	const given = input === "id" ? '{ id: "one" }' : "{}";
	const expected = `{ _tag: "Failure", failure: ${refused} }`;
	return [
		'import { type Calling, memoryStore, runService } from "@psytogen/flow";',
		'import { Effect } from "effect";',
		'import { expect, test } from "vitest";',
		...importLines([constant], "../../../providers/procedures/roles.ts"),
		...importLines([refused], "../rule.ts"),
		`import { ${name} } from "./${name}.ts";`,
		"",
		`test("${name} answers a person holding the role ${role} and refuses any other", async () => {`,
		'\tconst users: ReadonlyArray<[Calling["user"], boolean]> = [',
		"\t\t[undefined, false],",
		'\t\t[{ id: "ada", role: null }, false],',
		`\t\t[{ id: "ada", role: ${constant} }, true],`,
		"\t];",
		"\tfor (const [user, admitted] of users) {",
		'\t\tconst caller: Calling = { source: "command", user };',
		"\t\tconst ran = await Effect.runPromise(",
		...fit(
			`\t\t\tEffect.result(runService(${name}, ${given}, caller, memoryStore())),`,
			[
				"\t\t\tEffect.result(",
				`\t\t\t\trunService(${name}, ${given}, caller, memoryStore()),`,
				"\t\t\t),",
			],
		),
		"\t\t);",
		"\t\texpect(ran, JSON.stringify(user)).toMatchObject(",
		...fit(`\t\t\tadmitted ? { _tag: "Success" } : ${expected},`, [
			"\t\t\tadmitted",
			'\t\t\t\t? { _tag: "Success" }',
			`\t\t\t\t: ${expected},`,
		]),
		"\t\t);",
		"\t}",
		"});",
		"",
	].join("\n");
}

export type ServiceForm = {
	input?: "id" | "none" | undefined;
	stream?: boolean | undefined;
	role?: string | undefined;
};

export function serviceText(name: string, form: ServiceForm = {}): string {
	const { input = "id", stream = false, role } = form;
	const answer = input === "id" ? "{ id }" : "{ ok: true }";
	const told = input === "id" ? "the id it is given" : "ok";
	const description = stream
		? `Sends ${told} once.`
		: `Answers ${input === "id" ? told : "ok"}.`;
	const schema =
		input === "id"
			? "Schema.Struct({ id: Schema.String })"
			: "Schema.Struct({})";
	const parameter = input === "id" ? "({ id })" : "()";
	const answered = stream ? `Stream.make(${answer})` : answer;
	const effects = stream ? "Effect, Schema, Stream" : "Effect, Schema";
	const imports = [
		role === undefined
			? 'import { service } from "@psytogen/flow";'
			: 'import { Caller, refuse, service } from "@psytogen/flow";',
		`import { ${effects} } from "effect";`,
		...(role === undefined
			? []
			: importLines(
					[roleRefused(role), roleRule(role)].sort(compareModuleNames),
					"../rule.ts",
				)),
	];
	const refused = roleRefused(role ?? "");
	const guard =
		role === undefined
			? []
			: [
					`\t\t\tif (!${roleRule(role)}(yield* Caller)) {`,
					...fit(
						`\t\t\t\treturn yield* refuse(${refused}.reason, ${refused}.next);`,
						[
							"\t\t\t\treturn yield* refuse(",
							`\t\t\t\t\t${refused}.reason,`,
							`\t\t\t\t\t${refused}.next,`,
							"\t\t\t\t);",
						],
					),
					"\t\t\t}",
				];
	const run = [
		`\trun: ${parameter} =>`,
		"\t\tEffect.gen(function* () {",
		...guard,
		`\t\t\treturn ${answered};`,
		"\t\t}),",
	];
	return [
		...imports,
		"",
		"/** The placeholder the module's logic replaces. */",
		`export const ${name} = service({`,
		`\tname: "${name}",`,
		`\tdescription: "${description}",`,
		`\tinput: ${schema},`,
		...run,
		"});",
		"",
	].join("\n");
}

export type AddServiceOptions = Formatting & {
	module: string;
	name: string;
	access?: string | undefined;
	stream?: boolean | undefined;
};

export type AddServiceResult = WriteResult & {
	insertions: RoleInserted[];
};

export function serviceOptionsProblem(
	options: AddServiceOptions,
): string | undefined {
	const problem =
		moduleNameProblem(options.module, options) ??
		serviceNameProblem(options.name, options);
	if (problem !== undefined) return problem;
	const { access } = options;
	if (access === undefined) return undefined;
	if (!access.startsWith("role:")) {
		return `--access for add service must be role:<name>, got "${access}": signed-in and anyone are a surface's gate (psytogen add surface --access)`;
	}
	return roleNameProblem(access.slice("role:".length));
}

export function addService(
	root: string,
	options: AddServiceOptions,
): AddServiceResult {
	const problem = serviceOptionsProblem(options);
	if (problem !== undefined) throw new Error(problem);
	const { module, name } = options;
	const at = (path: string) => join(root, ...path.split("/"));
	if (!existsSync(at(DECLARATION))) {
		throw new Error(
			`add service needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	const moduleFile = `${MODULES}/${module}/module.ts`;
	if (!existsSync(at(moduleFile))) {
		throw new Error(
			`the module "${module}" is not in this project: no ${moduleFile} (add it with psytogen add module ${module})`,
		);
	}
	const role = options.access?.slice("role:".length);
	if (role !== undefined && !existsSync(at(HOOKS))) {
		throw new Error(
			`--access ${options.access} needs auth: this project has no sign-in (no ${HOOKS}), so a service names no role`,
		);
	}
	const files: Record<string, string> = {
		[servicePath(module, name)]: serviceText(name, {
			stream: options.stream,
			role,
		}),
		...(role === undefined
			? {}
			: { [serviceTestPath(module, name)]: serviceTestText(name, role) }),
	};
	const reader = readerOf("add service", root);
	const planned = wantedOf(
		reader,
		role === undefined
			? []
			: roleRuleOf(module, role, (file) => reader.text(file)),
	);
	checkAnchors("add service", root, files, planned);
	const result = writeTree(root, files);
	return {
		...result,
		insertions: planned.map((i) => ({
			...shownOf(i),
			outcome: insertAtAnchor(at(i.file), i.anchor, i.lines, i.key),
		})),
	};
}
