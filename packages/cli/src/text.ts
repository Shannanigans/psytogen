export function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

export function firstLine(text: string): string {
	return text.split("\n")[0] ?? "";
}

export function firstLineOf(error: unknown): string {
	return firstLine(messageOf(error));
}

export const oneLine = (text: string): string =>
	text.replace(/[\n\r]/g, (end) => (end === "\n" ? "\\n" : "\\r"));

const SHOWN = 100;

export const cut = (text: string): string =>
	text.length > SHOWN ? `${text.slice(0, SHOWN)}…` : text;

export const NAMED = 5;

export const listed = (names: readonly string[]): string =>
	names.length === 0
		? "none"
		: [
				names.slice(0, NAMED).join(", "),
				...(names.length > NAMED ? [`and ${names.length - NAMED} more`] : []),
			].join(" ");

export const decodedOf = (text: string): string => {
	try {
		return decodeURIComponent(text);
	} catch {
		return text;
	}
};

export function redact(line: string, url: string): string {
	if (url.trim() === "") return line;
	const parsed = URL.parse(url);
	const password = parsed?.password ?? "";
	const user = parsed?.username ?? "";
	let out = line.split(url).join("<DATABASE_URL>");
	for (const secret of [password, decodedOf(password)]) {
		if (secret !== "") out = out.split(secret).join("***");
	}
	for (const name of [user, decodedOf(user)]) {
		if (name === "") continue;
		for (const said of ["user", "role"]) {
			out = out.split(`${said} "${name}"`).join(`${said} "<user>"`);
		}
		out = out
			.split(`credentials for \`${name}\``)
			.join("credentials for `<user>`");
	}
	return out;
}
