import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { origin } from "../gateways/origin.ts";
import { CRAWL_REFUSED, mayCrawl } from "../rule.ts";
import { split, urlset, urlsOf } from "../seo.ts";
import { entries } from "./entries.ts";

export const sitemapFile = service({
	name: "sitemapFile",
	description:
		"One file of the sitemap, <n>.xml: at most 50,000 of the site's public URLs.",
	input: Schema.Struct({ file: Schema.String }),
	run: ({ file }) =>
		Effect.gen(function* () {
			if (!mayCrawl(yield* Caller)) {
				return yield* refuse(CRAWL_REFUSED.reason, CRAWL_REFUSED.next);
			}
			const at = yield* origin();
			const n = /^([1-9][0-9]*)\.xml$/.exec(file)?.[1];
			const files = split(urlsOf(at, yield* entries.run({})));
			const urls = n === undefined ? undefined : files[Number(n) - 1];
			if (urls === undefined) {
				return yield* refuse(
					`the sitemap has no file ${file}`,
					"read /sitemap.xml for its files",
					"not found",
				);
			}
			return urlset(urls);
		}),
});
