import { tool } from "@psytogen/flow";

const kind = "fund";

export const refund = tool({
	name: `re${kind}`,
	description: "Refund an order",
	run: () => undefined,
});
