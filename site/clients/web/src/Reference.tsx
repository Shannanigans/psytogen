import { sourceHref } from "./source.ts";

export function Reference({ path }: { path: string }) {
	return (
		<a href={sourceHref(path)}>
			<code>{path}</code>
		</a>
	);
}
