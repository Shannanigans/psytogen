import {
	closeSync,
	constants,
	fstatSync,
	openSync,
	readFileSync,
} from "node:fs";

export function regularText(
	path: string,
	links: "followed" | "not followed",
): string | undefined {
	let fd: number;
	try {
		fd = openSync(
			path,
			constants.O_RDONLY |
				constants.O_NONBLOCK |
				(links === "followed" ? 0 : constants.O_NOFOLLOW),
		);
	} catch {
		return undefined;
	}
	try {
		return fstatSync(fd).isFile() ? readFileSync(fd, "utf8") : undefined;
	} catch {
		return undefined;
	} finally {
		closeSync(fd);
	}
}
