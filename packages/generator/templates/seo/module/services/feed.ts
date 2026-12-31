import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { origin } from "../gateways/origin.ts";
import { CRAWL_REFUSED, mayCrawl } from "../rule.ts";
import { itemsOf, rss, SITE_NAME } from "../seo.ts";
import { entries } from "./entries.ts";

export const feed = service({
	name: "feed",
	description:
		"The site's feed, RSS 2.0: its latest public entries, newest first.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			if (!mayCrawl(yield* Caller)) {
				return yield* refuse(CRAWL_REFUSED.reason, CRAWL_REFUSED.next);
			}
			const at = yield* origin();
			return rss(SITE_NAME, `${at}/`, itemsOf(at, yield* entries.run({})));
		}),
});
