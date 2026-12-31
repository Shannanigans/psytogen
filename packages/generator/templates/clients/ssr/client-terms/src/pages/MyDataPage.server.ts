import type { LoaderFunctionArgs } from "react-router";
import { callerContext } from "../context.ts";
import type { Standing } from "../MyData.tsx";

export async function loadStanding(
	context: LoaderFunctionArgs["context"],
): Promise<Standing> {
	const [{ policies, owed }, request] = await Promise.all([
		context.get(callerContext).acceptance.owed({}),
		context.get(callerContext).erasure.asked({}),
	]);
	return { policies, owed, request };
}
