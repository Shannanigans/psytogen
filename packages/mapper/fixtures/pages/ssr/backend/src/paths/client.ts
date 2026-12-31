export const urls = {
	home: () => "/",
	card: (slug: string) => `/cards/${slug}`,
	about: () => "/about/",
	team: () => "/about/team",
	order: (id: string) => `/orders/${id}`,
	x: () => "/tools/x",
	sitemap: () => "/sitemap.xml",
	missing: () => "/missing",
};
