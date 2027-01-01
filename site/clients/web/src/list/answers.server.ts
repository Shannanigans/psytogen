import { ANSWERED_AFTER_MS } from "@site/backend/paths/web";
import { type ActionFunctionArgs, data } from "react-router";
import { callerContext } from "../context.ts";
import type { Answer } from "./answer.ts";

const ANSWERS: Readonly<Record<number, Answer>> = {
	400: "invalid",
	429: "tooMany",
};

async function answered(press: () => Promise<unknown>) {
	const floor = new Promise((done) => setTimeout(done, ANSWERED_AFTER_MS));
	try {
		await press();
		return data({ answer: "done" as Answer });
	} catch (error) {
		const status = error instanceof Response ? error.status : 503;
		return data({ answer: ANSWERS[status] ?? "failed" }, { status });
	} finally {
		await floor;
	}
}

type Args = Pick<ActionFunctionArgs, "context" | "request">;

export const join = ({ context, request }: Args) =>
	answered(async () => {
		const email = String((await request.formData()).get("email") ?? "");
		await context.get(callerContext).mailingList.joinStart({ email });
	});

/** The token is the address's own, never the body's: a mail program posts to a link with a body of its own. */
const tokenIn = ({ url }: Request) =>
	new URL(url).searchParams.get("token") ?? "";

export const confirm = ({ context, request }: Args) =>
	answered(() =>
		context.get(callerContext).mailingList.confirm({ token: tokenIn(request) }),
	);

export const leave = ({ context, request }: Args) =>
	answered(() =>
		context.get(callerContext).mailingList.leave({ token: tokenIn(request) }),
	);
