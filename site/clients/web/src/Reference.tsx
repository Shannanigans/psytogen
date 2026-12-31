import { External } from "./External.tsx";
import { sourceHref } from "./source.ts";

export function Reference({ path }: { path: string }) {
	return (
		<External to={sourceHref(path)}>
			<code>{path}</code>
		</External>
	);
}
