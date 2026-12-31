import type { LoaderFunctionArgs } from "react-router";
import { callerContext } from "../context.ts";
import type { PolicyRead } from "../PolicyDocument.tsx";

export async function load{{Name}}(
	context: LoaderFunctionArgs["context"],
	version: number | undefined,
): Promise<PolicyRead> {
	const asked = { name: "{{policy}}", version };
	return context.get(callerContext).policies.read(asked);
}
