import { matchesGlob } from "node:path";
import { CASES_DIR } from "@psytogen/flow";
import {
	type CheckOutput,
	evalDirectory,
	evalResultFile,
	type Manifest,
	placeUnder,
	SERVICE_DECLARATION,
} from "@psytogen/mapper";

export const COALESCE_MS = 100;

export function remaps(
	file: string,
	mapped: {
		manifest: Pick<Manifest, "service" | "modules">;
		check?: Pick<CheckOutput, "options"> | undefined;
	},
): boolean {
	const path = file.split("\\").join("/");
	if (
		path
			.split("/")
			.some(
				(s) =>
					s === "node_modules" ||
					s === "dist" ||
					s === ".psytogen" ||
					s === ".git",
			)
	)
		return false;
	const external = (mapped.check?.options.external ?? []).map((d) =>
		d.replace(/\/+$/, ""),
	);
	if (external.some((d) => path === d || path.startsWith(`${d}/`)))
		return false;
	const include = mapped.check?.options.include ?? [];
	const globs = include.length > 0 ? include : ["**/*.ts", "**/*.tsx"];
	if (globs.some((glob) => matchesGlob(path, glob))) return true;
	const service = mapped.manifest.service.path.replace(/\/+$/, "");
	const within = (name: string): string =>
		service === "" || service === "." ? name : `${service}/${name}`;
	if (
		path === within(SERVICE_DECLARATION) ||
		path === within(placeUnder("schema", "service"))
	)
		return true;
	return mapped.manifest.modules.some((m) =>
		(m.evals ?? []).some((e) => {
			const cases = `${evalDirectory(m.path, e.name)}/${CASES_DIR}`;
			return (
				path === evalResultFile(m.path, e.name) ||
				path === cases ||
				path.startsWith(`${cases}/`)
			);
		}),
	);
}
