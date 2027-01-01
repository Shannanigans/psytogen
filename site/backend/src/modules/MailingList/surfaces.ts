import { defineSurface } from "@psytogen/mapper/declare";

export const joinStartSurface = defineSurface({
	name: "mailingList.joinStart",
	module: "MailingList",
});
export const confirmSurface = defineSurface({
	name: "mailingList.confirm",
	module: "MailingList",
});
export const leaveSurface = defineSurface({
	name: "mailingList.leave",
	module: "MailingList",
});
export const sitemapSurface = defineSurface({
	name: "GET /sitemap.xml",
	module: "MailingList",
});
export const sitemapFileSurface = defineSurface({
	name: "GET /sitemaps/:file",
	module: "MailingList",
});
export const robotsSurface = defineSurface({
	name: "GET /robots.txt",
	module: "MailingList",
});
export const feedSurface = defineSurface({
	name: "GET /rss.xml",
	module: "MailingList",
});
// psytogen:surfaces
