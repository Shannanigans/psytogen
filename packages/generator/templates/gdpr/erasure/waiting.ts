import { Duration } from "effect";

export const runsAt = (now: Date, waiting: Duration.Input): string =>
	new Date(now.getTime() + Duration.toMillis(waiting)).toISOString();
