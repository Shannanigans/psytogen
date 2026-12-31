export const book = {
	kind: "entity",
	name: "Book",
	module: "Books",
	history: true,
	tables: ["Fact"],
};

export const shelves = {
	kind: "readmodel",
	name: "Shelves",
	module: "Books",
	from: ["Book"],
	kept: ["inline"],
	tables: ["Shelf"],
	rebuild: "backend/src/modules/Books/rebuild.ts",
};

export const tallies = {
	kind: "readmodel",
	name: "Tallies",
	module: "Books",
	from: ["Book"],
	kept: ["inline"],
	tables: ["Tally"],
	rebuild: "backend/src/modules/Books/missing.ts",
};

export const summaries = {
	kind: "readmodel",
	name: "Summaries",
	module: "Books",
	from: ["Shelves"],
	kept: ["after"],
	tables: ["Summary"],
	after: "Shelves",
	also: "a nightly refresh from the catalogue file",
};

export const search = {
	kind: "readmodel",
	name: "Search",
	module: "Books",
	from: ["Book"],
	kept: ["on-read"],
	tables: [],
};
