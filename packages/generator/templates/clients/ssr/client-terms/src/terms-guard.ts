import { type MiddlewareFunction, redirect } from "react-router";
import { callerContext } from "./context.ts";
import { takenIn } from "./terms.ts";

export const termsAsked: MiddlewareFunction = async ({
	context,
	request,
	url,
}) => {
	const asked = await context.get(callerContext).acceptance.owed({});
	const to = takenIn(asked, url, request.headers.get("cookie"));
	if (to !== undefined) throw redirect(to);
};
