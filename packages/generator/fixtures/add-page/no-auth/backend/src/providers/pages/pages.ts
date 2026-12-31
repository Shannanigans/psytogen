import { definePage } from "@psytogen/mapper/declare";
// psytogen:pages-imports

export const webHomePage = definePage({
	name: "home",
	client: "web",
	reads: [],
	tools: [],
});
export const webOrderPage = definePage({
	name: "order",
	client: "web",
	reads: ["Order"],
	tools: [],
});
export const webAboutPage = definePage({
	name: "about",
	client: "web",
	reads: [],
	tools: [],
});
// psytogen:pages
