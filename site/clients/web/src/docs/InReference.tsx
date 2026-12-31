import { urls } from "@site/backend/paths/web";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { External } from "../External.tsx";
import { sourceHref } from "../source.ts";

/** A command's reference is read on the site, a topic's in the repository. */
export function InReference({
	file,
	under,
	children,
}: {
	file: string;
	under?: string | undefined;
	children: ReactNode;
}) {
	const command = /^commands\/(.+)\.md$/.exec(file)?.[1];
	if (command !== undefined)
		return <Link to={`${urls.docroot()}#${command}`}>{children}</Link>;
	const at = under === undefined ? "" : `#${under}`;
	return (
		<External to={`${sourceHref(`packages/cli/reference/${file}`)}${at}`}>
			{children}
		</External>
	);
}
