import { Config, Option, Redacted } from "effect";
import { defineConfig } from "prisma/config";
import {
	DATABASE_URL,
	loadEnv,
	readConfig,
	requireAddress,
} from "./src/providers/env/env.ts";

loadEnv();

const url = Option.getOrUndefined(readConfig(Config.option(DATABASE_URL)));
if (url) requireAddress(url);

export default defineConfig({
	schema: "prisma/schema.prisma",
	migrations: { path: "prisma/migrations" },
	// psytogen:prisma-config
	// No `DATABASE_URL` outside development leaves the URL empty: `prisma
	// generate` needs none, and a migrate command fails rather than reach the
	// compose database.
	datasource: {
		url: url ? Redacted.value(url) : "",
	},
});
