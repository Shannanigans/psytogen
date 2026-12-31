import { Fragment, type ReactNode } from "react";
import { Link } from "react-router";
import { docPage } from "./docs/pages.ts";
import type { Feature } from "./features.ts";

export function Says({ text }: { text: string }) {
	const parts: ReactNode[] = [];
	let at = 0;
	let code = false;
	for (const part of text.split("`")) {
		if (part !== "")
			parts.push(
				code ? (
					<code key={at}>{part}</code>
				) : (
					<Fragment key={at}>{part}</Fragment>
				),
			);
		at += part.length + 1;
		code = !code;
	}
	return <>{parts}</>;
}

export function FeatureRows({
	features,
	linked = false,
}: {
	features: readonly Feature[];
	linked?: boolean;
}) {
	return (
		<dl className="features">
			{features.map((feature) => {
				const docs = linked ? (feature.docs ?? []) : [];
				const own = docs.find((path) => docPage(path).title === feature.name);
				const others = docs.filter((path) => path !== own);
				return (
					<div className="feature" key={feature.name}>
						<dt>
							{own === undefined ? (
								feature.name
							) : (
								<Link to={own}>{feature.name}</Link>
							)}
						</dt>
						<dd>
							<Says text={feature.says} />
							{others.length > 0 && (
								<span className="also">
									{" "}
									See{" "}
									{others.map((path, i) => (
										<Fragment key={path}>
											{i > 0 && ", "}
											<Link to={path}>{docPage(path).title}</Link>
										</Fragment>
									))}
								</span>
							)}
						</dd>
					</div>
				);
			})}
		</dl>
	);
}
