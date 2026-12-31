import type { Effect } from "effect";
import { refuse } from "./service.js";
import type { StaleWrite, StoreError } from "./store.js";
import type { Refusal, RefusalKind } from "./tool.js";

export const plain: Refusal = { reason: "no", next: "ask later" };
export const conflict: Refusal = {
	reason: "taken",
	next: "pick another",
	kind: "conflict",
};
export const refused: Effect.Effect<never, Refusal> = refuse("no", "ask later");
export const found: Effect.Effect<never, Refusal | StaleWrite | StoreError> =
	refuse("gone", "look again", "not found");

// @ts-expect-error a kind is one of the five
export const teapot = refuse("no", "ask later", "teapot");

export const gone: Refusal = {
	reason: "gone",
	next: "look again",
	// @ts-expect-error a kind is one of the five
	kind: "missing",
};

export const statuses = {
	forbidden: 403,
	"not found": 404,
	conflict: 409,
	invalid: 400,
	unavailable: 503,
} satisfies Record<RefusalKind, number>;

export const short = {
	forbidden: 403,
	"not found": 404,
	conflict: 409,
	invalid: 400,
	// @ts-expect-error a surface that answers each kind answers every one
} satisfies Record<RefusalKind, number>;
