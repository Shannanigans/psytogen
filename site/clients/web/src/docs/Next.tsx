import { useLocation } from "react-router";
import { PageLink } from "../PageLink.tsx";
import { pathOf, READING_ORDER } from "../sections.ts";

export function Next() {
	const at = READING_ORDER.indexOf(pathOf(useLocation().pathname));
	if (at === -1) return null;
	const previous = READING_ORDER[at - 1];
	const next = READING_ORDER[at + 1];
	return (
		<nav className="sub ref adjacent" aria-label="Previous and next page">
			{previous && (
				<div>
					<span className="label">Previous</span>
					<PageLink to={previous} />
				</div>
			)}
			{next && (
				<div className="next">
					<span className="label">Next</span>
					<PageLink to={next} />
				</div>
			)}
		</nav>
	);
}
