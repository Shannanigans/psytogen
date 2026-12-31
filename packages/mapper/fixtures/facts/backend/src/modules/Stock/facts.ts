import { z } from "zod";

export const Counted = z.object({
	type: z.literal("StockCounted"),
	id: z.string(),
});

export const Fact = z.union([Counted]);

export type Fact = z.infer<typeof Fact>;
