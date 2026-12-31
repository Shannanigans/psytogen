import { describeFailure, type Store } from "@psytogen/flow";
import { Cause, Effect, Exit } from "effect";
import { moduleTroubles } from "./module-health.js";
import { pausedSince } from "./pause.js";
import { troubleOf } from "./trouble.js";
import { unansweredStarts, workerStoppedSince } from "./worker.js";

export const ANSWERED_WITHIN = 2_000;

const UNANSWERED = `it did not answer within ${ANSWERED_WITHIN / 1000} s`;

export const ASKED_EVERY = 1_000;

interface Found {
	readonly databaseSilent?: boolean;
	readonly workerStopped?: boolean;
	readonly paused?: boolean;
	readonly partsWrong?: boolean;
}

export type HealthState = "starting" | "ready" | "paused" | "degraded";

export function stateAfter(was: HealthState, found: Found): HealthState {
	const serves =
		!found.databaseSilent && (!found.workerStopped || found.paused === true);
	if (was === "starting" && !serves) return "starting";
	if (serves && found.paused) return "paused";
	return serves && !found.partsWrong ? "ready" : "degraded";
}

export type Health = { readonly state: HealthState };

export const databaseAnsweredIn = (): number | undefined => answeredIn;

let answeredIn: number | undefined;

type Asked = Pick<Store, "clock">;

export function healthOf(worker: {
	readonly stoppedSince: () => Date | undefined;
	readonly unanswered: () => readonly unknown[];
	readonly pausedSince?: () => Date | undefined;
	readonly modules?: () => readonly string[];
}) {
	const trouble = troubleOf("health: the database");
	let state: HealthState = "starting";
	let silent = true;
	let again: NodeJS.Timeout | undefined;

	const askOf = (store: Asked) => {
		let asking = false;
		return () => {
			if (asking) return;
			asking = true;
			const began = new Date();
			const from = performance.now();
			const mine = again;
			const failed = (why: string) => {
				if (mine !== again) return;
				silent = true;
				answeredIn = ANSWERED_WITHIN;
				trouble.found(why, began);
			};
			let late = false;
			const waiting = setTimeout(() => {
				late = true;
				failed(UNANSWERED);
			}, ANSWERED_WITHIN);
			void Effect.runPromiseExit(
				Effect.timeout(store.clock, ANSWERED_WITHIN),
			).then((exit) => {
				clearTimeout(waiting);
				asking = false;
				if (Exit.isFailure(exit)) {
					if (!late) failed(describeFailure(Cause.squash(exit.cause)));
					return;
				}
				if (mine !== again) return;
				silent = false;
				answeredIn = performance.now() - from;
				trouble.over();
			});
		};
	};

	return {
		use: (store: Asked | undefined): void => {
			clearInterval(again);
			again = undefined;
			silent = true;
			if (store === undefined) return;
			const ask = askOf(store);
			again = setInterval(ask, ASKED_EVERY);
			again.unref();
			ask();
		},
		read: Effect.sync((): Health => {
			state = stateAfter(state, {
				databaseSilent: silent,
				workerStopped: worker.stoppedSince() !== undefined,
				paused: worker.pausedSince?.() !== undefined,
				partsWrong:
					worker.unanswered().length > 0 ||
					(worker.modules?.() ?? []).length > 0,
			});
			return { state };
		}),
		databaseSilent: () => silent,
	};
}

const own = healthOf({
	stoppedSince: workerStoppedSince,
	unanswered: unansweredStarts,
	pausedSince,
	modules: moduleTroubles,
});

export const useHealthStore = own.use;

export const serverHealth: Effect.Effect<Health> = own.read;

export const databaseSilent = own.databaseSilent;
