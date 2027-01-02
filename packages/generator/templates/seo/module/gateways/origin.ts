import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { readConfig, SITE_ORIGIN } from "../../../providers/env/env.ts";

export const origin = gateway(
	() => Effect.sync(() => String(readConfig(SITE_ORIGIN)).replace(/\/+$/, "")),
	{ sends: false, reaches: "the environment" },
);
