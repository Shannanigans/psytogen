import { registerHooks } from "node:module";

const source = new URL("../../src/", import.meta.url).href;
const built = new URL("../../dist/", import.meta.url).href;

registerHooks({
	resolve(specifier, context, nextResolve) {
		const url =
			specifier.startsWith(".") && context.parentURL
				? new URL(specifier, context.parentURL).href
				: "";
		return url.startsWith(source)
			? nextResolve(built + url.slice(source.length), context)
			: nextResolve(specifier, context);
	},
});
