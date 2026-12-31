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
				const [first, second] = linked ? (feature.docs ?? []) : [];
				return (
					<div className="feature" key={feature.name}>
						<dt>
							{first === undefined ? (
								feature.name
							) : (
								<Link to={first}>{feature.name}</Link>
							)}
						</dt>
						<dd>
							<Says text={feature.says} />
							{second === undefined ? null : (
								<>
									{" "}
									<span className="also">
										Also: <Link to={second}>{docPage(second).title}</Link>
									</span>
								</>
							)}
						</dd>
					</div>
				);
			})}
		</dl>
	);
}
