import type { Calling } from "@psytogen/flow";

export const isOperator = ({ source }: Calling): boolean =>
	source === "command";
