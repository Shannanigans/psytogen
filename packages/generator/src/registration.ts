import { place } from "@psytogen/mapper";
import { MODULES, routerKey } from "./add-module.js";
import { readTemplates, templateDirectory } from "./templates.js";
import { by, type PlannedInsertion, type Served } from "./write.js";

export type RegistrationInsertion = PlannedInsertion & { lines: string[] };

export const WORKER_HOST = place("host", { host: "worker" });

export const COMPOSITION = `${WORKER_HOST}/registrations.ts`;

export function registrationOf(module: string): string {
	return `${MODULES}/${module}/registration.ts`;
}

export function registrationFile(module: string): Record<string, string> {
	return {
		[registrationOf(module)]: readTemplates(templateDirectory("flow"))[
			"module/registration.ts"
		] as string,
	};
}

export function compositionInsertions(module: string): RegistrationInsertion[] {
	const name = `${routerKey(module)}Registration`;
	const source = `../../modules/${module}/registration.ts`;
	const entry: Served = { anchor: "registrations", key: by.element(name) };
	return [
		{
			file: COMPOSITION,
			anchor: "registration-imports",
			lines: [`import { registration as ${name} } from "${source}";`],
			key: by.imported([name], source),
			usedBy: [entry],
		},
		{ file: COMPOSITION, ...entry, lines: [`${name},`] },
	];
}

export function factsInsertions(module: string): RegistrationInsertion[] {
	const file = registrationOf(module);
	const entry: Served = { anchor: "facts", key: by.property("facts") };
	return [
		{
			file,
			anchor: "registration-imports",
			lines: ['import * as facts from "./facts.ts";'],
			key: by.imported(["facts"], "./facts.ts"),
			usedBy: [entry],
		},
		{ file, ...entry, lines: ["facts,"] },
		...compositionInsertions(module),
	];
}

export function ungatedInsertions(
	module: string,
	names: readonly string[],
): PlannedInsertion[] {
	const file = registrationOf(module);
	const entry = { anchor: "facts", key: by.property("ungated") };
	return [
		...names.map((name) => ({
			file,
			anchor: "registration-imports",
			lines: [`import { ${name} } from "./services/${name}.ts";`],
			key: by.imported([name], `./services/${name}.ts`),
			usedBy: [entry],
		})),
		{ file, ...entry, lines: [`ungated: [${names.join(", ")}],`] },
	];
}
