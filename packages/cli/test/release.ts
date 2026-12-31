import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const PACK = fileURLToPath(
	new URL("../../../scripts/pack.mjs", import.meta.url),
);

const PACK_MS = 30_000;

export function packRelease(directory: string): string {
	const packed = spawnSync(process.execPath, [PACK, "0.0.0", directory], {
		encoding: "utf8",
		timeout: PACK_MS,
	});
	if (packed.status !== 0) {
		throw new Error(
			`scripts/pack.mjs exited ${packed.status ?? packed.signal}: ${packed.stderr}${packed.stdout}`,
		);
	}
	return directory;
}
