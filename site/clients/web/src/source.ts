export const REPOSITORY = "https://github.com/Shannanigans/psytogen";

/** The release's tag in the public repository: the one place it is written. */
export const SOURCE_BASE = `${REPOSITORY}/blob/v0.14.0`;

export function sourceHref(path: string, base = SOURCE_BASE): string {
	return `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}
