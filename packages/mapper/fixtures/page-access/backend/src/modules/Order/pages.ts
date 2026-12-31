const page = (name: string) => ({
	kind: "page",
	name,
	client: "web",
	reads: [],
	tools: [],
});

export const order = page("order");
export const admin = page("admin");
export const home = page("home");
export const about = page("about");

const sitePage = (name: string) => ({
	kind: "page",
	name,
	client: "site",
	reads: [],
	tools: [],
});

export const account = sitePage("account");
export const siteHome = sitePage("home");
