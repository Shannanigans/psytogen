import { posix } from "node:path";
import { placeUnder } from "../../layout.js";
import type { ClientForm } from "../../vocabulary.js";
import type { PageReading, PageRule, ReadPage } from "./rule.js";
import { readSpaPages } from "./spa.js";
import { readSsrPages } from "./ssr.js";

export type {
	PageCall,
	PageReading,
	PageRule,
	PageSighting,
	ReadPage,
} from "./rule.js";

export const PAGE_RULES: Readonly<Record<ClientForm, PageRule>> = {
	spa: readSpaPages,
	ssr: readSsrPages,
};

export type ClientToRead = { name: string; path: string; form: ClientForm };

export function readClientPages(
	root: string,
	server: string,
	clients: readonly ClientToRead[],
	reading: PageReading,
): ReadPage[] {
	return clients.flatMap((c) =>
		PAGE_RULES[c.form](
			root,
			posix.join(c.path, placeUnder("clientSource", "client")),
			posix.join(
				server,
				placeUnder("clientPaths", "source", { client: c.name }),
			),
			reading,
		),
	);
}
