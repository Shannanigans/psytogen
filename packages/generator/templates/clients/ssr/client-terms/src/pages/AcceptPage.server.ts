import type { LoaderFunctionArgs } from "react-router";
import type { Asked } from "../AskedPolicies.tsx";
import { callerContext } from "../context.ts";

export async function loadAsked(
	context: LoaderFunctionArgs["context"],
): Promise<readonly Asked[]> {
	return (await context.get(callerContext).acceptance.owed({})).owed;
}
