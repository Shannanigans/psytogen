import type { ReactNode } from "react";

/** Every link that leaves the site. */
export function External({
	to,
	children,
}: {
	to: string;
	children: ReactNode;
}) {
	return (
		<a className="external" href={to} target="_blank" rel="noopener noreferrer">
			{children}
			<svg role="img" aria-label=", opens in a new tab" viewBox="0 0 10 10">
				<path d="M1.5 8.5L8.5 1.5M3 1.5H8.5V7" />
			</svg>
		</a>
	);
}
