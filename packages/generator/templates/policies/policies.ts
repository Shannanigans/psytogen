import { policy } from "@psytogen/runtime";

export const terms = policy({
	name: "terms",
	asks: "acceptance",
	versions: [
		{
			version: 1,
			from: "2026-01-01",
			text: new URL("./policies/terms/1.md", import.meta.url),
			askAgain: false,
		},
	],
});
