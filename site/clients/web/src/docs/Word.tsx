import { urls } from "@site/backend/paths/web";
import type { ReactNode } from "react";
import { Link } from "react-router";

export function Word({ id, children }: { id: string; children: ReactNode }) {
	return (
		<Link className="word" to={`${urls.docvocab()}#${id}`}>
			{children}
		</Link>
	);
}
