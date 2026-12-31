import type { ReactNode } from "react";
import { excerpt, tokens } from "./excerpt.ts";

export function Coloured({ source }: { source: string }) {
	const parts: ReactNode[] = [];
	let at = 0;
	for (const { kind, text } of tokens(source)) {
		parts.push(
			kind === null ? (
				text
			) : (
				<span key={at} className={`s-${kind}`}>
					{text}
				</span>
			),
		);
		at += text.length;
	}
	return <pre className="code">{parts}</pre>;
}

export function Code({ file, name }: { file: string; name: string }) {
	return <Coloured source={excerpt(file, name)} />;
}
