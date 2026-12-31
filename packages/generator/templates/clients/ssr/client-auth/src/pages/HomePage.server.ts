import type { LoaderFunctionArgs } from "react-router";
import { callerContext } from "../context.ts";

export async function home(context: LoaderFunctionArgs["context"]) {
	return { email: await context.get(callerContext).auth.me({}) };
}
