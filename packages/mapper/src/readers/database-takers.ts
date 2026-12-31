import { posix } from "node:path";
import { BACKEND_LAYOUT, placeUnder } from "../layout.js";
import { compareText } from "../tree.js";
import type { DatabaseTaker } from "../vocabulary.js";
import { ANY_TEST_FILE, importCandidates } from "./shapes.js";
import { ENGINE, parse } from "./syntax.js";
import type { ReaderUnit, UnitInput } from "./unit.js";
import { fileBindings } from "./walk.js";

const DRIVER = "pg";

const provider = (name: string) =>
	placeUnder("provider", "source", { provider: name });
const host = (name: string) => placeUnder("host", "source", { host: name });
const auth = placeUnder("module", "source", { Module: "Auth" });

const CLIENT = `${provider("database")}/client.ts`;

const GENERATED: Readonly<Record<string, readonly string[]>> = {
	[CLIENT]: [DRIVER, "PrismaClient"],
	[BACKEND_LAYOUT.offers]: ["postgresStore"],
	[`${host("server")}/index.ts`]: ["databasePool", "prismaClient"],
	[`${host("command-runner")}/main.ts`]: ["openStore", "prismaClient"],
	[`${host("worker")}/worker.ts`]: ["openStore"],
	[`${auth}/auth.ts`]: ["PrismaClient"],
	[`${auth}/generate.ts`]: ["prismaClient"],
};

function namesTaken(root: string, file: string, specifier: string): string[] {
	const { imports, reexported } = fileBindings(parse(root, file));
	const names = [...imports.values(), ...reexported.values()]
		.filter((b) => b.specifier === specifier)
		.map((b) => b.name);
	return names.includes(undefined)
		? []
		: [...new Set(names as string[])].sort(compareText);
}

export function readDatabaseTakers(input: UnitInput): DatabaseTaker[] {
	const { root, service, tree, options } = input;
	const server =
		options.server ?? posix.join(service, placeUnder("source", "service"));
	const places: readonly { from: string; names?: readonly string[] }[] = [
		{ from: posix.join(server, CLIENT) },
		{
			from: posix.join(service, "generated/prisma/client.ts"),
			names: ["PrismaClient"],
		},
		{ from: posix.join(server, BACKEND_LAYOUT.offers), names: ["openStore"] },
		{ from: ENGINE, names: ["postgresStore"] },
	];
	const found: DatabaseTaker[] = [];
	for (const { path, imports } of tree.files) {
		if (ANY_TEST_FILE.test(path)) continue;
		const generated = GENERATED[posix.relative(server, path)] ?? [];
		const takes = imports.flatMap((specifier): string[] => {
			if (specifier === DRIVER)
				return generated.includes(DRIVER) ? [] : [DRIVER];
			const place = places.find(({ from }) =>
				specifier.startsWith(".")
					? importCandidates(path, specifier).includes(from)
					: specifier === from,
			);
			if (place === undefined) return [];
			const { from, names } = place;
			const taken = namesTaken(root, path, specifier);
			if (taken.length === 0)
				return names === undefined ? [`everything of ${from}`] : [];
			const told = taken.filter(
				(name) => !generated.includes(name) && (names?.includes(name) ?? true),
			);
			return told.length === 0 ? [] : [`${told.join(", ")} of ${from}`];
		});
		if (takes.length > 0) found.push({ file: path, takes });
	}
	return found.sort((a, b) => compareText(a.file, b.file));
}

export const databaseTakers: ReaderUnit = {
	name: "database-takers",
	read(input) {
		const takers = readDatabaseTakers(input);
		return {
			reading: {
				sightings: [],
				sessions: false,
				tables: [],
				pages: [],
				unresolved: [],
				writes: [],
				...(takers.length === 0 ? {} : { databaseTakers: takers }),
			},
			scope: { clients: [] },
		};
	},
};
