import { urls } from "@site/backend/paths/web";
import type { ReactNode } from "react";
import { Link } from "react-router";
import type { WordId } from "./words.ts";

export function Word({ id, children }: { id: WordId; children: ReactNode }) {
	return (
		<Link className="word" to={`${urls.docvocab()}#${id}`}>
			{children}
		</Link>
	);
}
