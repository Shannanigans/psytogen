import type { ReactNode } from "react";
import { DocFrame, References } from "./DocFrame.tsx";

export const LIVE_SECTIONS = [
	{ id: "what-it-is", title: "What it is" },
	{ id: "an-example", title: "An example" },
	{ id: "how-it-works", title: "How it works" },
	{ id: "what-it-does-not-do", title: "What it does not do" },
	{ id: "reference", title: "Reference" },
] as const;

export function LivePage({
	path,
	what,
	example,
	how,
	not,
	reference,
}: {
	path: string;
	what: ReactNode;
	example: ReactNode;
	how: ReactNode;
	not: ReactNode;
	reference: readonly string[];
}) {
	const bodies: Record<(typeof LIVE_SECTIONS)[number]["id"], ReactNode> = {
		"what-it-is": what,
		"an-example": example,
		"how-it-works": <ol className="sequence">{how}</ol>,
		"what-it-does-not-do": not,
		reference: <References files={reference} />,
	};
	return (
		<DocFrame
			path={path}
			parts={LIVE_SECTIONS.map((section) => ({
				...section,
				body: bodies[section.id],
			}))}
		/>
	);
}
