import { createHash } from "node:crypto";
import { basename } from "node:path";
import {
	type Answered,
	type Checkout,
	type DatabasePlace,
	readAs,
	type WorktreeDatabase,
	type WorktreeRow,
} from "@psytogen/observatory/model";
import { decodedOf } from "./text.js";

export type Listed = {
	readonly path: string;
	readonly head: string | null;
	readonly branch: string | null;
	readonly bare: boolean;
	readonly locked: boolean;
	readonly prunable: boolean;
};

export type Listing = readonly (Listed & {
	readonly id: string;
	readonly checkout: Checkout;
	readonly root: string;
})[];

export const WORKTREE_ID = /^[0-9a-f]{16}$/;

export const idOf = (path: string): string =>
	createHash("sha256").update(path).digest("hex").slice(0, 16);

export type Worktree = WorktreeRow & { readonly root: string };

export type Located =
	| Exclude<WorktreeDatabase, { readonly named: "located" }>
	| ({ readonly named: "located" } & DatabasePlace);

export function worktreesOf(porcelain: string): Listed[] {
	const out: Listed[] = [];
	let at: { -readonly [K in keyof Listed]: Listed[K] } | undefined;
	const end = () => {
		if (at !== undefined) out.push(at);
		at = undefined;
	};
	for (const field of porcelain.split("\0")) {
		const space = field.indexOf(" ");
		const name = space < 0 ? field : field.slice(0, space);
		const value = space < 0 ? "" : field.slice(space + 1);
		if (name === "worktree") {
			end();
			at = {
				path: value,
				head: null,
				branch: null,
				bare: false,
				locked: false,
				prunable: false,
			};
		} else if (field === "") end();
		else if (at === undefined) continue;
		else if (name === "HEAD")
			at.head = /^[0-9a-f]{40,64}$/.test(value) ? value : null;
		else if (name === "branch")
			at.branch = value.startsWith("refs/heads/")
				? value.slice("refs/heads/".length)
				: value;
		else if (name === "bare") at.bare = true;
		else if (name === "locked") at.locked = true;
		else if (name === "prunable") at.prunable = true;
	}
	end();
	return out;
}

export const shown = (text: string): string =>
	text.replace(/\p{Cc}/gu, "\ufffd");

export function locationOf(url: string | undefined): Located {
	if (url === undefined) return { named: "none" };
	const parsed = URL.parse(url.trim());
	if (parsed === null) return { named: "not a URL" };
	const last = (key: string) => parsed.searchParams.getAll(key).at(-1);
	const hostname = parsed.hostname.replace(/^\[(.+)\]$/, "$1");
	return {
		named: "located",
		host: shown(last("host") ?? (decodedOf(hostname) || "localhost")),
		port: shown(last("port") ?? (parsed.port || "5432")),
		name: shown(
			last("dbname") ?? decodedOf(parsed.pathname.replace(/^\//, "")),
		),
	};
}

export const projectRoots = (listing: Answered<Listing>): string[] =>
	listing.state === "failed" ? [] : listing.read.map((l) => l.root);

export function worktreesFrom(
	listing: Answered<Listing>,
	databases: readonly Located[],
): Answered<Worktree[]> {
	if (listing.state === "failed") return listing;
	const trees = listing.read;
	const label = (l: Listed) => shown(l.branch ?? basename(l.path));
	const placeOf = (d: Located | undefined) =>
		d?.named === "located"
			? JSON.stringify([d.host, d.port, d.name])
			: undefined;
	return readAs(
		trees.map((l, i): Worktree => {
			const database = databases[i] ?? { named: "none" };
			const place = placeOf(database);
			return {
				id: l.id,
				name: shown(basename(l.path)),
				branch: l.branch === null ? null : shown(l.branch),
				head: l.head?.slice(0, 7) ?? null,
				checkout: l.checkout,
				locked: l.locked,
				database:
					database.named !== "located"
						? database
						: {
								...database,
								shared: trees.flatMap((other, j) =>
									j !== i &&
									place !== undefined &&
									placeOf(databases[j]) === place
										? [label(other)]
										: [],
								),
							},
				root: l.root,
			};
		}),
	);
}

export const rowsOf = (trees: readonly Worktree[]): WorktreeRow[] =>
	trees.map(({ root: _, ...row }) => row);
