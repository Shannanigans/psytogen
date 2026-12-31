import { urls } from "@site/backend/paths/web";
import text from "../printed/features.json?raw";

export interface Supported {
	readonly file: string;
	readonly name: string;
	readonly says: string;
}

interface Group {
	readonly id: string;
	readonly title: string;
	readonly pages: readonly string[];
	readonly entries: readonly Supported[];
}

const printed: readonly Group[] = JSON.parse(text);

/** The commands and topics of the reference, grouped, each group with the pages here that explain it. */
export const SUPPORTED: readonly Group[] = printed.map((group) => ({
	...group,
	pages: Object.entries<(id: string) => string>(urls)
		.filter(([name]) => group.pages.includes(name))
		.map(([, url]) => url("")),
}));
