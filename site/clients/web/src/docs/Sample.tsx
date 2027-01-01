import type { ReactNode } from "react";
import { Coloured } from "./Code.tsx";
import { SAMPLES } from "./samples.ts";

export function Sample({
	name,
	code = false,
	columns = false,
	label,
	children,
}: {
	name: keyof typeof SAMPLES;
	code?: boolean;
	columns?: boolean;
	label?: string;
	children: ReactNode;
}) {
	const text = SAMPLES[name].trimEnd();
	return (
		<figure className="sample">
			<figcaption className="label">
				{label && `${label} · `}
				{children}
			</figcaption>
			{code ? (
				<Coloured source={text} />
			) : (
				<pre className={columns ? "columns" : "wrapped"}>{text}</pre>
			)}
		</figure>
	);
}
