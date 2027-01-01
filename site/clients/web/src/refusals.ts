export interface Told {
	readonly title: string;
	readonly says: string;
	/** Whether the same address is worth asking for again. */
	readonly again: boolean;
}

const soon = (wait: number | undefined): string =>
	wait === undefined
		? "Try again in a minute."
		: `Try again in ${wait} second${wait === 1 ? "" : "s"}.`;

/** What a visitor is told of a page they are not shown: the status and the wait alone, never what the server said of it. */
export function toldOf(status: number, wait?: number): Told {
	if (status === 404 || status === 410)
		return {
			title: "There is no page at this address",
			says: "The address may be mistyped, or the page may have moved.",
			again: false,
		};
	if (status === 429)
		return {
			title: "Too many requests",
			says: `This site answers only so many requests from one network in a minute, and yours has passed that. ${soon(wait)}`,
			again: true,
		};
	if (status === 503)
		return {
			title: "The site is being updated",
			says: `It takes nothing in while that runs. ${soon(wait)}`,
			again: true,
		};
	if (status >= 500)
		return {
			title: "This page could not be shown",
			says: "Something failed on the server. Try again, and if it fails again, come back in a few minutes.",
			again: true,
		};
	return {
		title: "This request could not be read",
		says: "Part of it is missing, too large or not in a form this site takes.",
		again: false,
	};
}

/** React Router hands an error page the refusal's body and no header, and the wait is in both. */
export function waitIn(body: unknown): number | undefined {
	const text = typeof body === "string" ? body : JSON.stringify(body ?? "");
	const [, seconds] = /try again in (\d+) second/.exec(text) ?? [];
	return seconds === undefined ? undefined : Number(seconds);
}
