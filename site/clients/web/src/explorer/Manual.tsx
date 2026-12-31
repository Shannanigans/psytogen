import { useEffect, useState } from "react";
import { External } from "../External.tsx";
import first from "../printed/reference/add-entity.md?raw";
import { type Block, blocksOf, type Inline, slugOf } from "./blocks.ts";
import { printedOf } from "./files.ts";
import { anchorOf, type Command } from "./groups.ts";

export const FIRST: Command = "add entity";

const REFERENCES = import.meta.glob<string>("../printed/reference/*.md", {
	query: "?raw",
	import: "default",
});

const kept = new Map<Command, string>([[FIRST, first]]);

async function referenceOf(command: Command): Promise<string> {
	const load =
		REFERENCES[`../printed/reference/${anchorOf(command)}.md`] ??
		(() => Promise.reject(new Error(`${command}: no reference`)));
	const text = kept.get(command) ?? (await load());
	kept.set(command, text);
	return text;
}

function Part({ of }: { of: Inline }) {
	switch (of.kind) {
		case "text":
			return of.text;
		case "code":
			return <code>{of.text}</code>;
		case "strong":
			return <strong>{of.text}</strong>;
		case "link":
			return of.to.startsWith("#") ? (
				<a href={of.to}>{of.text}</a>
			) : (
				<External to={of.to}>{of.text}</External>
			);
	}
}

function Inlines({ of }: { of: readonly Inline[] }) {
	return of.map((each, i) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: a part is its place in the sentence
		<Part key={i} of={each} />
	));
}

function Shown({ block }: { block: Block }) {
	switch (block.kind) {
		case "heading":
			return <h3 id={slugOf(block.text)}>{block.text}</h3>;
		case "code":
			return <pre>{block.text}</pre>;
		case "paragraph":
			return (
				<p>
					<Inlines of={block.inlines} />
				</p>
			);
		case "list":
			return (
				<ul>
					{block.items.map((item) => (
						<li key={item.map((each) => each.text).join("")}>
							<Inlines of={item} />
						</li>
					))}
				</ul>
			);
	}
}

export function Manual({ command }: { command: Command }) {
	const [text, setText] = useState<string | undefined>(() => kept.get(command));
	useEffect(() => {
		let shown = true;
		setText(kept.get(command));
		referenceOf(command).then(
			(loaded) => shown && setText(loaded),
			() =>
				shown &&
				setText("The reference could not be loaded. Load the page again."),
		);
		return () => {
			shown = false;
		};
	}, [command]);
	const { run } = printedOf(command);
	const before = command === "new" ? "pnpm dlx @psytogen/cli" : "pnpm psytogen";
	return (
		<div className="doc">
			{run !== undefined && (
				<p className="run">
					{before} {run}
				</p>
			)}
			{text !== undefined &&
				blocksOf(text).map((block, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a block is its place in the file
					<Shown key={`${command} ${i}`} block={block} />
				))}
		</div>
	);
}
