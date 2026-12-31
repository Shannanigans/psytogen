import {
	currentSegment,
	type Store,
	type StoreError,
	segmentsOf,
} from "@psytogen/flow";
import { Effect } from "effect";
import { oneLine } from "./text.js";

export const reached = (asked: string, segment: string): string =>
	asked === segment ? segment : `${segment} (the current segment of ${asked})`;

export const segmentShown = (
	store: Pick<Store, "current">,
	flowId: string,
): Effect.Effect<string | undefined, StoreError> =>
	Effect.map(currentSegment(store, flowId), (current) => {
		const segments = segmentsOf(current);
		const [first] = segments;
		return segments.length === 1
			? undefined
			: oneLine(
					`${flowId} is segment ${segments.indexOf(flowId) + 1} of ${segments.length}, the current one ${current}; next: read another by its own id, ${first} or ${first}#<n>`,
				);
	});
