import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { normalisePath } from "../tree.js";
import {
	POLICY_ASKS,
	type PolicyAsks,
	type PolicyVersion,
	type WrittenPolicy,
} from "../vocabulary.js";
import type { UnreadText } from "./prisma.js";
import { ANY_TEST_FILE } from "./shapes.js";
import {
	type AnyNode,
	asArray,
	asObject,
	identifierName,
	isFile,
	isNode,
	keyName,
	RUNTIME,
	staticMember,
	stringValue,
	unwrap,
} from "./syntax.js";
import { sha256 } from "./templates.js";
import type { ReaderUnit, UnitInput } from "./unit.js";
import {
	eachExportCall,
	exportOf,
	firstLineOf,
	moduleFiles,
	namespaceCalls,
} from "./walk.js";

const FILE = "policies.ts";

export const POLICY_FORM = `a policy is export const <name> = policy({ name: "<name>", asks: "${POLICY_ASKS.join("|")}", versions: [{ version: <n>, from: "<yyyy-mm-dd>", text: new URL("./<path>.md", import.meta.url), askAgain: <true|false> }] }), in its module's ${FILE}`;

function fieldsOf(
	node: unknown,
	keys: readonly string[],
): Map<string, unknown> | undefined {
	const properties = asObject(node)?.properties;
	if (properties?.length !== keys.length) return undefined;
	const fields = new Map<string, unknown>();
	for (const p of properties) {
		const key = p.type === "Property" ? keyName(p) : undefined;
		if (key === undefined || !keys.includes(key)) return undefined;
		fields.set(key, (p as { value: unknown }).value);
	}
	return fields.size === keys.length ? fields : undefined;
}

function literal(node: unknown): unknown {
	const n = unwrap(node);
	return isNode(n) && n.type === "Literal"
		? (n as unknown as { value: unknown }).value
		: undefined;
}

function textPath(node: unknown): string | undefined {
	const n = unwrap(node) as { type?: string; callee?: unknown } | undefined;
	if (n?.type !== "NewExpression" || identifierName(n.callee) !== "URL") {
		return undefined;
	}
	const [path, base, ...more] = (n as { arguments?: unknown[] })
		.arguments as unknown[];
	const at = staticMember(base);
	const meta = unwrap(at?.object);
	const written = stringValue(path);
	return more.length === 0 &&
		identifierName(at?.property) === "url" &&
		isNode(meta) &&
		meta.type === "MetaProperty" &&
		written !== undefined &&
		/^\.(?:\/[\w-][\w.-]*)+\.md$/.test(written)
		? written
		: undefined;
}

type Read = { policy: WrittenPolicy } | { unread: string };

function versionsOf(
	root: string,
	file: string,
	node: unknown,
): { versions: PolicyVersion[] } | { missing: string } | undefined {
	const versions: PolicyVersion[] = [];
	const elements = asArray(node)?.elements ?? [];
	for (const element of elements) {
		const fields = fieldsOf(element, ["version", "from", "text", "askAgain"]);
		const version = literal(fields?.get("version"));
		const from = literal(fields?.get("from"));
		const askAgain = literal(fields?.get("askAgain"));
		const path = textPath(fields?.get("text"));
		if (
			typeof version !== "number" ||
			typeof from !== "string" ||
			!/^\d{4}-\d{2}-\d{2}$/.test(from) ||
			typeof askAgain !== "boolean" ||
			path === undefined
		) {
			return undefined;
		}
		const text = posix.join(posix.dirname(file), path);
		if (!isFile(root, text)) return { missing: text };
		const hash = sha256(
			readFileSync(join(root, text), "utf8").replaceAll("\r\n", "\n"),
		);
		versions.push({ version, from, askAgain, text, hash });
	}
	return versions.length === 0 ? undefined : { versions };
}

function policyOf(
	root: string,
	file: string,
	module: string,
	call: Record<string, unknown>,
	exported: string | undefined,
): Read | undefined {
	const [stated, ...more] = call.arguments as unknown[];
	const fields = fieldsOf(stated, ["name", "asks", "versions"]);
	const name = literal(fields?.get("name"));
	const asks = literal(fields?.get("asks"));
	const read = versionsOf(root, file, fields?.get("versions"));
	if (
		more.length > 0 ||
		typeof name !== "string" ||
		name !== exported ||
		!(POLICY_ASKS as readonly unknown[]).includes(asks) ||
		read === undefined
	) {
		return undefined;
	}
	return "missing" in read
		? {
				unread: `the policy ${name} names a text that is no file: ${read.missing}`,
			}
		: {
				policy: {
					name,
					module,
					asks: asks as PolicyAsks,
					file,
					versions: read.versions,
				},
			};
}

export function readPolicies(input: UnitInput): {
	policies: WrittenPolicy[];
	unresolved: UnreadText[];
} {
	const { root, tree, manifest } = input;
	const inModules = moduleFiles(input);
	const paths = new Map(
		manifest.modules.map((m) => [m.name, normalisePath(m.path)]),
	);
	const policies: WrittenPolicy[] = [];
	const unresolved: UnreadText[] = [];
	for (const { path: file, imports } of tree.files) {
		if (!imports.includes(RUNTIME) || ANY_TEST_FILE.test(file)) continue;
		const b = inModules.bindingsOf(file);
		const source = inModules.sourceOf(file);
		const module = inModules.moduleOf(file);
		const placed =
			module !== undefined &&
			file === posix.join(paths.get(module) ?? "", FILE);
		const other = (node: AnyNode) =>
			unresolved.push({
				file,
				text: `${POLICY_FORM}: ${firstLineOf(source, node)}`,
			});
		let called = false;
		eachExportCall(source, b, RUNTIME, (call, name, bound) => {
			if (name !== "policy") return;
			called = true;
			const exported =
				bound !== undefined && b.exported.get(bound) === bound
					? bound
					: undefined;
			const read = placed
				? policyOf(root, file, module, call, exported)
				: undefined;
			if (read === undefined) {
				other(call);
				return;
			}
			if ("unread" in read) {
				unresolved.push({ file, text: read.unread });
				return;
			}
			const first = policies.find((p) => p.name === read.policy.name);
			if (first === undefined) policies.push(read.policy);
			else
				unresolved.push({
					file,
					text: `a second policy named ${read.policy.name}: ${first.file} holds the first; name it otherwise`,
				});
		});
		for (const call of namespaceCalls(source.program, b, RUNTIME, "policy"))
			other(call);
		if (
			!called &&
			[...b.imports.keys()].some(
				(local) => exportOf(b, local, RUNTIME) === "policy",
			)
		) {
			unresolved.push({
				file,
				text: `${POLICY_FORM}: policy is imported and never called`,
			});
		}
	}
	return { policies, unresolved };
}

export const policies: ReaderUnit = {
	name: "policies",
	read(input) {
		const read = readPolicies(input);
		return {
			reading: {
				sightings: [],
				sessions: false,
				tables: [],
				pages: [],
				unresolved: read.unresolved,
				writes: [],
				...(read.policies.length === 0 ? {} : { policies: read.policies }),
			},
			scope: { clients: [] },
		};
	},
};
