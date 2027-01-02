import { Caller, refuse, service } from "@psytogen/flow";
import { refuseAndTell } from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import { origin } from "../gateways/origin.ts";
import { CRAWL_REFUSED, mayCrawl } from "../rule.ts";
import { sitemapIndex, split, urlsOf } from "../seo.ts";
import { entries } from "./entries.ts";

export const sitemap = service({
	name: "sitemap",
	description:
		"The sitemap index: each file of the site's public URLs at /sitemaps/<n>.xml, with its latest change.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			if (!mayCrawl(yield* Caller)) {
				return yield* refuse(CRAWL_REFUSED.reason, CRAWL_REFUSED.next);
			}
			const at = yield* origin();
			const files = split(urlsOf(at, yield* entries.run({})));
			if (files.length === 0) {
				return yield* refuseAndTell(
					"the sitemap lists no URL yet; next: list the site's fixed pages in PAGES of seo.ts, or the module's public entries in its entries service",
					"the sitemap lists no URL yet",
					"read it again once the site has a public page",
					"not found",
				);
			}
			return sitemapIndex(files, (n) => `${at}/sitemaps/${n}.xml`);
		}),
});
