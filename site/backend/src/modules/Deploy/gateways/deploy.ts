import { bind, gateway, refuse } from "@psytogen/flow";
import { Effect } from "effect";
import { DEPLOY, environment } from "../../../providers/env/env.ts";
import { settingsMissing } from "../../../providers/env/needed.ts";
import { railway } from "../adapters/deploy/railway/index.ts";
import { deployPort } from "../ports/deploy.ts";

// psytogen:imports

const bound = bind(
	deployPort,
	{
		railway,
		// psytogen:adapters
	},
	DEPLOY,
);

export const rollout = gateway(bound.rollout, {
	sends: false,
	reaches: "the deploy port's adapters",
});

export const prepareHost = gateway(bound.prepare, {
	sends: true,
	reaches: "the deploy port's adapters",
});

export const missingOnHost = gateway(
	() =>
		environment() === "development"
			? refuse(
					"under NODE_ENV=development every setting has a value, so none is seen to be missing",
					"run it with NODE_ENV unset",
					"invalid",
				)
			: Effect.map(bound.held(), settingsMissing),
	{ sends: false, reaches: "the deploy port's adapters" },
);

export const putLive = gateway(bound.live, {
	sends: true,
	reaches: "the deploy port's adapters",
});

export const readLog = gateway(bound.logs, {
	sends: false,
	reaches: "the deploy port's adapters",
});

export const openShell = gateway(bound.shell, {
	sends: true,
	reaches: "the deploy port's adapters",
});
