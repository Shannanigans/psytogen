import type { LoaderFunctionArgs } from "react-router";
import { callerContext } from "../context.ts";

export async function loadPrivacy(context: LoaderFunctionArgs["context"]) {
	return context.get(callerContext).policies.read({ name: "privacy" });
}
