import type { KeptFile, Upload } from "./ChatPanel.tsx";
import { reached } from "./live.ts";

export const upload: Upload = async (file) => {
	const answer = await reached(
		fetch("/api/files", {
			method: "POST",
			headers: { "content-type": "application/octet-stream" },
			body: file,
		}),
	);
	const body: unknown = await answer.json().catch(() => undefined);
	if (answer.ok) return body as KeptFile;
	if (answer.status === 413) {
		throw new Error("the file is larger than this site keeps");
	}
	const said = (body as { message?: unknown } | undefined)?.message;
	throw new Error(
		typeof said === "string" ? said : `the upload failed (${answer.status})`,
	);
};
