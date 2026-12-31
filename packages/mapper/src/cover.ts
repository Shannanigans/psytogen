import { SERVICE_DECLARATION } from "./layout.js";
import type { Manifest } from "./manifest.js";
import { isUnder, normalisePath } from "./tree.js";

export type Cover =
	| { by: "module"; module: string; layer: string }
	| { by: "client"; client: string; layer: string }
	| { by: "unmanaged"; module?: string; layer?: string }
	| { by: "declaration" };

const DECLARATION_FILE = SERVICE_DECLARATION;

export function declarationPath(manifest: Manifest): string {
	const service = normalisePath(manifest.service.path);
	return service === "" ? DECLARATION_FILE : `${service}/${DECLARATION_FILE}`;
}

export function coverer(
	manifest: Manifest,
): (file: string) => Cover | undefined {
	const prefixes: { path: string; cover: Cover }[] = [
		...manifest.modules.map((m) => ({
			path: normalisePath(m.path),
			cover: { by: "module", module: m.name, layer: m.layer } as const,
		})),
		...manifest.clients.map((c) => ({
			path: normalisePath(c.path),
			cover: { by: "client", client: c.name, layer: c.layer } as const,
		})),
		...manifest.unmanaged.modules.map((u) => ({
			path: normalisePath(u.path),
			cover: {
				by: "unmanaged",
				module: u.name,
				...(u.layer === undefined ? {} : { layer: u.layer }),
			} as const,
		})),
	];
	prefixes.sort((a, b) => b.path.length - a.path.length);
	const listed = new Set(manifest.unmanaged.files.map(normalisePath));
	const declaration = declarationPath(manifest);
	return (file) => {
		if (listed.has(file)) return { by: "unmanaged" };
		const hit = prefixes.find((p) => isUnder(file, p.path));
		if (hit !== undefined) return hit.cover;
		if (file === declaration) return { by: "declaration" };
		return undefined;
	};
}

export function holdingNoPart(manifest: Manifest): ReadonlySet<string> {
	const coverOf = coverer(manifest);
	const entered = new Set(
		(manifest.entryPoints ?? []).flatMap((e) => {
			const cover = coverOf(normalisePath(e.file));
			return cover?.by === "module" ? [cover.module] : [];
		}),
	);
	return new Set(
		manifest.modules
			.filter(
				(m) =>
					!entered.has(m.name) &&
					[
						m.surfaces,
						m.commands,
						m.services,
						m.flows,
						m.ports,
						m.templates,
						m.repositories,
						m.entities,
						m.readModels,
						m.tables,
					].every((held) => (held ?? []).length === 0),
			)
			.map((m) => m.name),
	);
}
