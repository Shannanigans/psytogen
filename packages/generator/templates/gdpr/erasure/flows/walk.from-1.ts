import { migration } from "@psytogen/flow";
import type { Input } from "./walk.ts";

export const from1 = migration<Input>({
	transform: () => ({ input: {}, passed: [], open: [] }),
});
