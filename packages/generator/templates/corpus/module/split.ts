import { createHash } from "node:crypto";
import type { Chunk } from "./state.ts";

export const CHUNK_SIZE = 800;

export const CHUNK_OVERLAP = 100;

export const hashOf = (text: string): string =>
	createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16);

/** Change the ingest flow's `version` with it. */
export function split(text: string): Chunk[] {
	const chunks: Chunk[] = [];
	let start = 0;
	while (start < text.length) {
		let end = Math.min(text.length, start + CHUNK_SIZE);
		const space = text.lastIndexOf(" ", end);
		if (end < text.length && space > start + CHUNK_OVERLAP) end = space;
		const piece = text.slice(start, end).trim();
		if (piece !== "") {
			chunks.push({
				index: chunks.length,
				start,
				end,
				hash: hashOf(piece),
				text: piece,
			});
		}
		if (end >= text.length) break;
		start = Math.max(end - CHUNK_OVERLAP, start + 1);
	}
	return chunks;
}
