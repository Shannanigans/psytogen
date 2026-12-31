import { type Calling, flowOn } from "@psytogen/flow";

const NAME = "Backup.schedule";

export const isOperator = ({ source, flow }: Calling): boolean =>
	source === "command" ||
	(source === "step" && flow?.startsWith(flowOn(NAME, "")) === true);
