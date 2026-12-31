import { setTimeout as sleep } from "node:timers/promises";
import { mark } from "./counter.ts";

const FAKE_MS = Number(process.env.FAKE_MS ?? 4000);
export const PAUSE_MS = Number(process.env.PAUSE_MS ?? 30000);
const VARIANT = process.env.FAKE_VARIANT;

export async function fakeModel(step: string): Promise<string> {
	mark(`start ${step}`);
	await sleep(FAKE_MS);
	mark(`return ${step}`);
	if (process.env.PAUSE_AFTER_RETURN === step) {
		mark(`pause-k4 ${step}`);
		await sleep(PAUSE_MS);
	}
	return VARIANT ? `answer-${step}-${VARIANT}` : `answer-${step}`;
}
