export const shelf = {
	kind: "readmodel",
	name: "shelf",
	module: "Books",
	from: ["Book"],
	kept: ["inline"],
	tables: ["shelf"],
};

export const tally = {
	kind: "readmodel",
	name: "tally",
	module: "Books",
	from: ["Book"],
	kept: ["inline"],
	tables: ["tally"],
};

export const badge = {
	kind: "readmodel",
	name: "badge",
	module: "Books",
	from: ["Book"],
	kept: ["inline"],
	tables: ["badge"],
};

export const feed = {
	kind: "readmodel",
	name: "feed",
	module: "Books",
	from: ["Book"],
	kept: ["after"],
	tables: ["feed"],
};

export const summary = {
	kind: "readmodel",
	name: "summary",
	module: "Books",
	from: ["Book"],
	kept: ["snapshot"],
	tables: ["summary"],
};

export const total = {
	kind: "readmodel",
	name: "total",
	module: "Books",
	from: ["Book"],
	kept: ["on-read"],
	tables: [],
};
