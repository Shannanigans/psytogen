import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

export type PolicyRead = {
	readonly version: number;
	readonly from: string;
	readonly text: string;
	readonly versions: readonly {
		readonly version: number;
		readonly from: string;
	}[];
};

export function versionAsked(query: URLSearchParams): number | undefined {
	const asked = query.get("version") ?? "";
	return /^\d{1,9}$/.test(asked) ? Number(asked) : undefined;
}

const PLUGINS = [remarkGfm];

export function PolicyDocument({ policy }: { policy: PolicyRead }) {
	const [current, ...earlier] = policy.versions;
	return (
		<>
			<p id="version">{`Version ${policy.version}, from ${policy.from}`}</p>
			{current === undefined || current.version === policy.version ? null : (
				<p>
					<a href="?">{`Version ${current.version} is in force`}</a>
				</p>
			)}
			<article>
				<Markdown remarkPlugins={PLUGINS}>{policy.text}</Markdown>
			</article>
			{earlier.length === 0 ? null : (
				<nav aria-label="Earlier versions">
					<h2>Earlier versions</h2>
					<ul>
						{earlier.map(({ version, from }) => (
							<li key={version}>
								<a href={`?version=${version}`}>
									{`Version ${version}, from ${from}`}
								</a>
							</li>
						))}
					</ul>
				</nav>
			)}
		</>
	);
}
