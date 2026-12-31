import type { Readable } from "node:stream";
import { Effect, Stream } from "effect";

export interface DownloadFile {
	readonly type: string;
	readonly size: number;
	readonly name: string;
}

export type Download = Stream.Stream<Uint8Array, unknown> & {
	readonly file: DownloadFile;
	readonly close: () => void;
};

export const download = (body: Readable, file: DownloadFile): Download => {
	const close = (): void => {
		body.destroy();
	};
	return Object.assign(
		Stream.fromAsyncIterable<Uint8Array, unknown>(body, (error) => error).pipe(
			Stream.ensuring(Effect.sync(close)),
		),
		{ file, close },
	);
};

export const isDownload = (answer: unknown): answer is Download =>
	Stream.isStream(answer) && "file" in answer;

export const savedAs = (name: string): string => {
	const plain = name.replace(/[^ -~]|["\\%]/g, "_");
	const said = `attachment; filename="${plain}"`;
	if (plain === name) return said;
	const encoded = encodeURIComponent(name.toWellFormed()).replace(
		/['()*]/g,
		(each) => `%${each.charCodeAt(0).toString(16).toUpperCase()}`,
	);
	return `${said}; filename*=UTF-8''${encoded}`;
};
