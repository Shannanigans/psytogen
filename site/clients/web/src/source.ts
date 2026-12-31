/** The release's tag in the public repository: the one place it is written. */
export const SOURCE_BASE =
	"https://github.com/Shannanigans/psytogen/blob/v0.14.0";

export function sourceHref(path: string, base = SOURCE_BASE): string {
	return `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}
