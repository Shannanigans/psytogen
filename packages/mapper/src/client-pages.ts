import type { ManifestClient } from "./manifest.js";
import type { PageSighting, ReadPage } from "./readers/pages/rule.js";
import { isUnder, normalisePath } from "./tree.js";
import type { Client, Page } from "./vocabulary.js";

export type PageStatus =
	| "declared and sighted"
	| "sighted, not declared"
	| "declared, not sighted"
	| "declared";

export type ClientPage<P extends PageSighting = ReadPage> =
	| {
			readonly status: Exclude<PageStatus, "sighted, not declared">;
			readonly declared: Page;
			readonly read?: P;
	  }
	| { readonly status: "sighted, not declared"; readonly read: P };

export function clientOfPage<C extends Pick<Client, "path">>(
	clients: readonly C[],
	root: string,
): C | undefined {
	const at = normalisePath(root);
	let best: C | undefined;
	for (const c of clients) {
		const dir = normalisePath(c.path);
		if (!isUnder(at, dir)) continue;
		if (best === undefined || dir.length > normalisePath(best.path).length)
			best = c;
	}
	return best;
}

export function clientPages<P extends PageSighting = ReadPage>(
	clients: readonly ManifestClient[],
	reading: {
		readonly pages: readonly P[];
		readonly clients?: readonly string[] | undefined;
	} | null,
): {
	readonly clients: readonly {
		readonly client: ManifestClient;
		readonly pages: readonly ClientPage<P>[];
	}[];
	readonly stray: readonly {
		readonly text: string;
		readonly pages: readonly P[];
	}[];
} {
	const owned = new Map<ManifestClient, P[]>();
	const stray = new Map<string, P[]>();
	const looked = new Set((reading?.clients ?? []).map(normalisePath));
	for (const page of reading?.pages ?? []) {
		const owner = clientOfPage(clients, page.client);
		const list =
			owner === undefined
				? (stray.get(page.client) ?? [])
				: (owned.get(owner) ?? []);
		if (list.some((x) => x.name === page.name)) continue;
		list.push(page);
		if (owner === undefined) stray.set(page.client, list);
		else owned.set(owner, list);
	}
	return {
		clients: clients.map((client) => {
			const sighted = owned.get(client) ?? [];
			const names = new Set(client.pages.map((p) => p.name));
			const read = looked.has(normalisePath(client.path));
			return {
				client,
				pages: [
					...client.pages.map((declared): ClientPage<P> => {
						const twin = sighted.find((s) => s.name === declared.name);
						return twin !== undefined
							? { status: "declared and sighted", declared, read: twin }
							: read
								? { status: "declared, not sighted", declared }
								: { status: "declared", declared };
					}),
					...sighted
						.filter((p) => !names.has(p.name))
						.map(
							(p): ClientPage<P> => ({
								status: "sighted, not declared",
								read: p,
							}),
						),
				],
			};
		}),
		stray: [...stray].map(([text, pages]) => ({ text, pages })),
	};
}
