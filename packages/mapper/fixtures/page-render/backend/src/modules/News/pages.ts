const page = (name: string) => ({
	kind: "page",
	name,
	client: "site",
	reads: [],
	tools: [],
});

export const news = page("news");
export const home = page("home");
export const about = page("about");
export const order = page("order");
export const chat = page("chat");
