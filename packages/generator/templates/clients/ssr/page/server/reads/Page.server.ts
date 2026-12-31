import type { LoaderFunctionArgs } from "react-router";
import { callerContext } from "../context.ts";

export type Answer = { state: unknown; seq: number };

export async function load{{Name}}(
	context: LoaderFunctionArgs["context"],
	id: string,
): Promise<Answer> {
	return context.get(callerContext).{{key}}.get({ id });
}
