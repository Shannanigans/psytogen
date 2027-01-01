import type { FastifyInstance } from "fastify";
import {
	handle,
	// psytogen:offer-imports
} from "../../providers/offers/offers.ts";
import { RSS, TEXT, XML } from "./seo.ts";
import { feed as mailingListFeed } from "./services/feed.ts";
import { robots as mailingListRobots } from "./services/robots.ts";
import { sitemap as mailingListSitemap } from "./services/sitemap.ts";
import { sitemapFile as mailingListSitemapFile } from "./services/sitemapFile.ts";
// psytogen:imports

export function registerRoutes(app: FastifyInstance): void {
	app.route({
		method: "GET",
		url: "/sitemap.xml",
		handler: handle(mailingListSitemap, XML),
	});
	app.route({
		method: "GET",
		url: "/sitemaps/:file",
		handler: handle(mailingListSitemapFile, XML),
	});
	app.route({
		method: "GET",
		url: "/robots.txt",
		handler: handle(mailingListRobots, TEXT),
	});
	app.route({
		method: "GET",
		url: "/rss.xml",
		handler: handle(mailingListFeed, RSS),
	});
	// psytogen:routes
}
