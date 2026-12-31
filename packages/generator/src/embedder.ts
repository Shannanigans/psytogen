import { place } from "@psytogen/mapper";

export const EMBEDDER_FILE = place("embedder");

export function embedderDims(
	read: (path: string) => string | undefined,
): number | undefined {
	const held = /^export const DIMS = (\d+);?$/m.exec(read(EMBEDDER_FILE) ?? "");
	return held === null ? undefined : Number(held[1]);
}
