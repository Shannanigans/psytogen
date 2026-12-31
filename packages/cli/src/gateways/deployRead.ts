import { join } from "node:path";
import { gateway } from "@psytogen/flow";
import { PRE_DEPLOY } from "@psytogen/generator";
import { Effect } from "effect";
import { rolloutOf, settingsUnset } from "../pipeline.js";
import { hostText, stepsIn } from "../plan.js";
import { regularText } from "../regular-text.js";
import { firstLineOf } from "../text.js";

const HOST_WITHIN = "10 seconds";

async function hostOf(root: string): Promise<string> {
	try {
		const rollout = await rolloutOf(root);
		return rollout === undefined
			? "not known: no deploy adapter; psytogen add deploy writes one"
			: hostText(await Effect.runPromise(Effect.timeout(rollout, HOST_WITHIN)));
	} catch (error) {
		return `not known: ${firstLineOf(error)}`;
	}
}

export const deployRead = gateway(
	(root: string) =>
		Effect.promise(async () => {
			const script = regularText(join(root, PRE_DEPLOY), "followed");
			return {
				steps: script === undefined ? undefined : stepsIn(script),
				host: script === undefined ? undefined : await hostOf(root),
				unset: await settingsUnset(root),
			};
		}),
	{ sends: false, reaches: "the file system" },
);
