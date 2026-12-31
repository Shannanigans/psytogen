import { type Calling, flowOn, flowParty } from "@psytogen/flow";

const NAME = "Erasure.walk";

export const WALK = flowParty(flowOn(NAME, "standing"));

/** Whether `caller` is a step of the walk: only the engine names a caller's flow, so no caller passes for it. */
export const isWalk = ({ source, flow }: Calling): boolean =>
	source === "step" && flow?.startsWith(flowOn(NAME, "")) === true;
