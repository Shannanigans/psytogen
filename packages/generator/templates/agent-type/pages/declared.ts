import type { Page } from "@psytogen/mapper/declare";
import * as pages from "./pages.ts";
import { URLS } from "./urls.ts";

export type DeclaredPage = Pick<Page, "reads" | "tools"> & {
	readonly name: string;
	readonly path: string;
};

const exported: Readonly<Record<string, Page>> = pages;

const own = <T>(record: Readonly<Record<string, T>>, key: string) =>
	Object.hasOwn(record, key) ? record[key] : undefined;

const pathOf = (page: Page): string => {
	const urls = own(URLS, page.client);
	const url = urls === undefined ? undefined : own(urls, page.name);
	if (url === undefined) {
		throw new Error(
			`the page ${page.name} of the client ${page.client} is no url of backend/src/paths/${page.client}.ts`,
		);
	}
	return url(":id");
};

const declaredAt = new Map<string, Page>();
for (const page of Object.values(exported)) {
	const path = pathOf(page);
	const other = declaredAt.get(path);
	if (other !== undefined) {
		throw new Error(
			`the pages ${other.name} of the client ${other.client} and ${page.name} of the client ${page.client} are both at ${path}`,
		);
	}
	declaredAt.set(path, page);
}

export const declaredPages: ReadonlyMap<string, DeclaredPage> = new Map(
	[...declaredAt].map(([path, page]): [string, DeclaredPage] => [
		path,
		{ name: path, path, reads: page.reads, tools: page.tools },
	]),
);
