import { policy } from "@psytogen/runtime";

export const privacy = policy({
	name: "privacy",
	asks: "nothing",
	versions: [
		{
			version: 1,
			from: "2026-12-30",
			text: new URL("./policies/privacy/1.md", import.meta.url),
			askAgain: false,
		},
	],
});
