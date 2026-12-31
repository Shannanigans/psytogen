import { migration } from "@psytogen/flow";
import type { Input } from "./walk.ts";

export const from2 = migration<Input>({
	transform: () => ({ input: {}, passed: [], open: [] }),
});
