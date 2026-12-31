export const order = {
	kind: "page",
	name: "/orders/:id",
	client: "web",
	reads: [],
	tools: ["lookup", "refund"],
};

export const orders = {
	kind: "page",
	name: "/orders",
	client: "web",
	reads: [],
	tools: ["lookup"],
};

export const stock = {
	kind: "page",
	name: "/stock",
	client: "web",
	reads: [],
	tools: ["count"],
};

export const home = {
	kind: "page",
	name: "/",
	client: "web",
	reads: [],
	tools: [],
};
