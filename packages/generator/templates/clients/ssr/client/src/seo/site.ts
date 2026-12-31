import type { MetaDescriptor } from "react-router";

export const ORIGIN: string =
	import.meta.env.SITE_ORIGIN ?? "http://127.0.0.1:3000";

export const S_MAXAGE = 300;

export const STALE_WHILE_REVALIDATE = 86400;

export const CACHE = `public, s-maxage=${S_MAXAGE}, stale-while-revalidate=${STALE_WHILE_REVALIDATE}`;

export const PRIVATE = "private, no-store";

export function headersFor(access: string) {
	return (): Record<string, string> => ({
		"Cache-Control": access === "anyone" ? CACHE : PRIVATE,
	});
}

export function shareable(cacheControl: string | null): boolean {
	const directives = (cacheControl ?? "")
		.split(",")
		.map((directive) => directive.trim().toLowerCase());
	return !directives.includes("private") && !directives.includes("no-store");
}

export function pageMeta(title: string, description: string) {
	return ({
		location,
	}: {
		location: { pathname: string; search: string };
	}): MetaDescriptor[] => [
		{ title },
		{ name: "description", content: description },
		{
			tagName: "link",
			rel: "canonical",
			href: `${ORIGIN}${location.pathname.replace(/(.)\/+$/, "$1")}`,
		},
		...(location.search === "" ? [] : [{ name: "robots", content: "noindex" }]),
	];
}
