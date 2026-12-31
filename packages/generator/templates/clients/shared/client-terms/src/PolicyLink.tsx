import { policyPages } from "./policy-pages.ts";

export const titleOf = (policy: string): string =>
	`${policy.slice(0, 1).toUpperCase()}${policy.slice(1)}`.replace(/[-_]/g, " ");

export function PolicyLink({
	policy,
	version,
	again,
}: {
	policy: string;
	version: number;
	again: boolean;
}) {
	const page = policyPages[policy];
	const title = titleOf(policy);
	return (
		<>
			{page === undefined ? (
				title
			) : (
				<a href={`${page}?version=${version}`}>{title}</a>
			)}
			{again
				? `, version ${version}, changed since you answered it`
				: `, version ${version}`}
		</>
	);
}
