import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { origin } from "../gateways/origin.ts";
import { CRAWL_REFUSED, mayCrawl } from "../rule.ts";

export const robots = service({
	name: "robots",
	description:
		"robots.txt: every crawler may read every path, and the sitemap is at /sitemap.xml.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			if (!mayCrawl(yield* Caller)) {
				return yield* refuse(CRAWL_REFUSED.reason, CRAWL_REFUSED.next);
			}
			const at = yield* origin();
			return `User-agent: *\nAllow: /\nSitemap: ${at}/sitemap.xml\n`;
		}),
});
