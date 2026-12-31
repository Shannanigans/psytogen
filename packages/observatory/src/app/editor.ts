export const EDITORS = [
	{ editor: "none", name: "None", scheme: undefined },
	{ editor: "vscode", name: "VS Code", scheme: "vscode" },
	{ editor: "cursor", name: "Cursor", scheme: "cursor" },
] as const;

export type Editor = (typeof EDITORS)[number]["editor"];

const unsafe = (text: string): boolean =>
	[...text].some((c) => {
		const n = c.codePointAt(0) ?? 0;
		return n < 0x20 || n === 0x7f || c === "\\";
	});

function underRoot(file: string): string[] | undefined {
	const parts = file.split("/");
	return file === "" ||
		unsafe(file) ||
		parts.some((p) => p === "" || p === "." || p === "..")
		? undefined
		: parts;
}

export function editorLink(
	editor: Editor,
	root: string | undefined,
	file: string,
	line?: number,
): string | undefined {
	const scheme = EDITORS.find((e) => e.editor === editor)?.scheme;
	const parts = underRoot(file);
	if (scheme === undefined || root === undefined || parts === undefined)
		return undefined;
	if (unsafe(root.replaceAll("\\", "/")) || root === "") return undefined;
	const base = root
		.replaceAll("\\", "/")
		.split("/")
		.filter((p, i) => i === 0 || p !== "");
	if (base.some((p) => p === "." || p === "..")) return undefined;
	const path = [...base, ...parts].map(encodeURIComponent).join("/");
	const at =
		line !== undefined && Number.isSafeInteger(line) && line > 0
			? `:${line}`
			: "";
	return `${scheme}://file${path.startsWith("/") ? path : `/${path}`}${at}`;
}
