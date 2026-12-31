export const order = {
	kind: "page",
	name: "/orders/:id",
	client: "web",
	reads: [],
	tools: [],
	streams: ["Order.ship"],
};

export const drafts = {
	kind: "page",
	name: "/drafts",
	client: "web",
	reads: [],
	tools: [],
	streams: ["Order.draft"],
};

export const stock = {
	kind: "page",
	name: "/stock",
	client: "web",
	reads: [],
	tools: [],
	streams: ["Stock.recount", "Order.nothere"],
};

export const home = {
	kind: "page",
	name: "/",
	client: "web",
	reads: [],
	tools: [],
};
