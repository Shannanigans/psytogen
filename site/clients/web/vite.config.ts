import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { reactRouter } from "@react-router/dev/vite";
import { defineConfig, type Plugin } from "vite";
import { siteTokensCss } from "./src/tokens.ts";

function siteTokens(): Plugin {
	const id = "virtual:site-tokens.css";
	return {
		name: "site-tokens",
		resolveId: (source) => (source === id ? `\0${id}` : undefined),
		load: (resolved) => (resolved === `\0${id}` ? siteTokensCss() : undefined),
	};
}

function rootEnv(): NodeJS.Dict<string> {
	try {
		return parseEnv(
			readFileSync(new URL("../../.env", import.meta.url), "utf8"),
		);
	} catch {
		return {};
	}
}

function either(
	shell: string | undefined,
	file: string | undefined,
): string | undefined {
	return [shell, file].find((value) => (value ?? "").trim() !== "");
}

export default defineConfig(({ mode }) => {
	const file = rootEnv();
	const origin = either(process.env.SITE_ORIGIN, file.SITE_ORIGIN);
	const port = either(process.env.PORT, file.PORT) ?? "3000";
	if (mode === "production" && origin === undefined) {
		throw new Error(
			"pnpm build needs SITE_ORIGIN set: the site's public origin, as https://example.com",
		);
	}
	return {
		plugins: [siteTokens(), reactRouter()],
		define: {
			"import.meta.env.SITE_ORIGIN": JSON.stringify(
				(origin ?? `http://127.0.0.1:${port}`).replace(/\/+$/, ""),
			),
		},
	};
});
