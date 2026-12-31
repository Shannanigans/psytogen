import { existsSync, readdirSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import type { ReaderName } from "../check-output.js";
import { placeUnder } from "../layout.js";
import { normalisePath } from "../tree.js";
import { commandRegistry } from "./command-registry.js";
import { databaseTakers } from "./database-takers.js";
import { entryPoints } from "./entry-points.js";
import { facts } from "./facts.js";
import { readScope, readService } from "./fastify-trpc.js";
import { policies } from "./policies.js";
import { portCalls } from "./port-calls.js";
import { templateCalls } from "./template-calls.js";
import {
	composeReadings,
	type ReaderUnit,
	type UnitInput,
	type UnitReading,
} from "./unit.js";

function holdsPrismaFiles(root: string, dir: string): boolean {
	const at = join(root, dir);
	if (!(existsSync(at) && statSync(at).isDirectory())) return false;
	return readdirSync(at, { recursive: true, withFileTypes: true }).some(
		(e) => e.isFile() && e.name.endsWith(".prisma"),
	);
}

export const fastifyTrpc: ReaderUnit = {
	name: "fastify-trpc",
	read({ root, service, tree, manifest, options }) {
		const server =
			options.server ?? posix.join(service, placeUnder("source", "service"));
		const at = join(root, server);
		if (!(existsSync(at) && statSync(at).isDirectory())) {
			throw new Error(
				`the reader fastify-trpc found no server at ${server}; the service's path is "${service}"`,
			);
		}
		const schema =
			options.schema ?? posix.join(service, placeUnder("schema", "service"));
		const folder = posix.join(posix.dirname(schema), "schema");
		const file = join(root, schema);
		if (
			!(existsSync(file) && statSync(file).isFile()) &&
			holdsPrismaFiles(root, folder)
		) {
			throw new Error(
				`the reader fastify-trpc reads one schema file, ${schema}; it found the folder ${folder}`,
			);
		}
		const modules = manifest.modules.map((m) => normalisePath(m.path));
		const reading = readService(
			root,
			{ ...options, server, schema, modules },
			tree,
		);
		return { reading, scope: readScope(root, options) };
	},
};

export const READER_UNITS: Readonly<
	Record<Exclude<ReaderName, "none">, readonly [ReaderUnit, ...ReaderUnit[]]>
> = {
	"fastify-trpc": [
		fastifyTrpc,
		entryPoints,
		templateCalls,
		facts,
		commandRegistry,
		portCalls,
		databaseTakers,
		policies,
	],
};

export function readWith(
	reader: Exclude<ReaderName, "none">,
	input: UnitInput,
): UnitReading {
	return composeReadings(
		READER_UNITS[reader].map((unit) => ({
			name: unit.name,
			answer: unit.read(input),
		})),
	);
}
