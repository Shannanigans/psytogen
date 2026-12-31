import { sourceHref } from "../source.ts";
import { anchorOf, commandAt } from "./groups.ts";

export type Inline =
	| { readonly kind: "text" | "code" | "strong"; readonly text: string }
	| { readonly kind: "link"; readonly text: string; readonly to: string };

export type Block =
	| { readonly kind: "heading"; readonly text: string }
	| { readonly kind: "code"; readonly text: string }
	| { readonly kind: "paragraph"; readonly inlines: readonly Inline[] }
	| { readonly kind: "list"; readonly items: readonly (readonly Inline[])[] };

const REFERENCE = "packages/cli/reference";

/** A heading's own address in its file, as the repository's pages make it. */
export const slugOf = (heading: string): string =>
	heading
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s_-]/gu, "")
		.replaceAll(" ", "-");

function linkOf(target: string): string {
	if (target.startsWith("#")) return target;
	const command = /^([a-z-]+)\.md$/.exec(target)?.[1];
	const known = command === undefined ? undefined : commandAt(command);
	if (known !== undefined) return `#${anchorOf(known)}`;
	if (/^https?:/.test(target)) return target;
	const { pathname, hash } = new URL(target, `file:///${REFERENCE}/commands/`);
	return `${sourceHref(pathname)}${hash}`;
}

export function inlinesOf(text: string): readonly Inline[] {
	const found: Inline[] = [];
	let from = 0;
	for (const hit of text.matchAll(
		/(`+)([\s\S]+?)\1(?!`)|\[((?:`[^`]*`|[^\]])*)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|(?<![\w*])\*([^*\s](?:[^*]*[^*\s])?)\*(?![\w*])/g,
	)) {
		if (hit.index > from)
			found.push({ kind: "text", text: text.slice(from, hit.index) });
		const [all, , code, label, target, strong, stressed] = hit;
		if (code !== undefined) found.push({ kind: "code", text: code });
		else if (label !== undefined && target !== undefined)
			found.push({
				kind: "link",
				text: label.replaceAll("`", ""),
				to: linkOf(target),
			});
		else if (strong !== undefined) found.push({ kind: "strong", text: strong });
		else found.push(...inlinesOf(stressed ?? ""));
		from = hit.index + all.length;
	}
	if (from < text.length) found.push({ kind: "text", text: text.slice(from) });
	return found;
}

/** A command's reference file, whole, but for its title, which the pane's own heading says. */
export function blocksOf(source: string): readonly Block[] {
	const lines = source.trimEnd().split("\n");
	const blocks: Block[] = [];
	const joined = (from: number, stop: (line: string) => boolean) => {
		let to = from;
		while (to < lines.length && !stop(lines[to] ?? "")) to += 1;
		return to;
	};
	const ends = (line: string) =>
		line.trim() === "" || /^(#+ |```|- )/.test(line);
	const inline = (from: number, to: number) =>
		inlinesOf(
			lines
				.slice(from, to)
				.map((line) => line.trim())
				.join(" "),
		);
	for (let at = lines[0]?.startsWith("# ") ? 1 : 0; at < lines.length; ) {
		const line = lines[at] ?? "";
		if (line.trim() === "") at += 1;
		else if (line.startsWith("```")) {
			const to = joined(at + 1, (each) => each.startsWith("```"));
			blocks.push({ kind: "code", text: lines.slice(at + 1, to).join("\n") });
			at = to + 1;
		} else if (/^#+ /.test(line)) {
			blocks.push({
				kind: "heading",
				text: line.replace(/^#+ /, "").replaceAll("`", ""),
			});
			at += 1;
		} else if (line.startsWith("- ")) {
			const items: (readonly Inline[])[] = [];
			while (lines[at]?.startsWith("- ")) {
				lines[at] = (lines[at] ?? "").slice(2);
				const to = Math.max(at + 1, joined(at + 1, ends));
				items.push(inline(at, to));
				at = to;
			}
			blocks.push({ kind: "list", items });
		} else {
			const to = Math.max(at + 1, joined(at + 1, ends));
			blocks.push({ kind: "paragraph", inlines: inline(at, to) });
			at = to;
		}
	}
	return blocks;
}
