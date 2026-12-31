import { Duration } from "effect";

export const SWEEP_INTERVAL: Duration.Duration = Duration.seconds(2);

export const WAKE_GATHER: Duration.Duration = Duration.millis(50);

export const retryDelay = (n: number): number =>
	Math.min(1000 * 2 ** (n - 1), 100_000);

export const HOLD_AFTER = 5;

export const STALE_AFTER = 10;

export const HOLD_ACT_TRIES = 5;

export const RETRY = "retry";

export const MESSAGE_WAIT = "message";

export const RENEW_WAIT = "renew";

export const EVERY = "*";

/** Raised with any change to what `deliveryFlow`'s body asks, with a migration from the version before. */
export const DELIVERY_VERSION = "2";

export const NAMED_PAGE = 50;

export const STEP_TIMEOUT: Duration.Duration = Duration.minutes(10);

export const NO_STEP_TIMEOUT: Duration.Duration = Duration.infinity;

/** The longest start measured, on a pool filled by appends of 500 facts, took 3.4 s. */
export const START_TIMEOUT: Duration.Duration = Duration.seconds(30);
