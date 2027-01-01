import { PassThrough } from "node:stream";
import { createReadableStreamFromReadable } from "@react-router/node";
import { isbot } from "isbot";
import { renderToPipeableStream } from "react-dom/server";
import {
	type EntryContext,
	type HandleErrorFunction,
	isRouteErrorResponse,
	type RouterContextProvider,
	ServerRouter,
} from "react-router";
import { Nonce, nonceContext } from "./context.ts";
import { PRIVATE, shareable } from "./seo/site.ts";

export { callerContext, nonceContext, sessionContext } from "./context.ts";
export { refusalPage } from "./refusalPage.tsx";

/** Under Vite's development server every page keeps its nonce: no digest can name the styles Vite injects. */
export default function handleRequest(
	request: Request,
	status: number,
	headers: Headers,
	context: EntryContext,
	loadContext: RouterContextProvider,
) {
	keepErrorsPrivate(status, headers);
	const whole =
		import.meta.env.PROD &&
		loadContext.get(nonceContext) !== "" &&
		shareable(headers.get("Cache-Control"));
	if (whole) loadContext.set(nonceContext, "");
	const nonce = loadContext.get(nonceContext);
	const nonced = nonce === "" ? {} : { nonce };
	return new Promise<Response>((resolve, reject) => {
		const ready =
			whole || isbot(request.headers.get("user-agent") ?? "")
				? "onAllReady"
				: "onShellReady";
		const { pipe } = renderToPipeableStream(
			<Nonce value={nonce}>
				<ServerRouter context={context} url={request.url} {...nonced} />
			</Nonce>,
			{
				...nonced,
				[ready]() {
					const body = new PassThrough();
					headers.set("Content-Type", "text/html");
					resolve(
						new Response(createReadableStreamFromReadable(body), {
							status,
							headers,
						}),
					);
					pipe(body);
				},
				onShellError: reject,
			},
		);
	});
}

/** React Router gives a loader's thrown `notFound()` no page's `headers`: a shared cache could keep a signed-in page's 404. A page that fails as it is drawn keeps its own, and a cache would show the failure on. */
export function keepErrorsPrivate(status: number, headers: Headers): void {
	if (status >= 500 || (status >= 400 && !headers.has("Cache-Control"))) {
		headers.set("Cache-Control", PRIVATE);
	}
}

/** React Router gives the data of a refused page that page's `headers`: a shared cache would hand one person's refusal to the next. */
export function handleDataRequest(response: Response): Response {
	if (response.status >= 400) response.headers.set("Cache-Control", PRIVATE);
	return response;
}

export const handleError: HandleErrorFunction = (error, { request }) => {
	if (request.signal.aborted) return;
	if (isRouteErrorResponse(error) && error.status === 404) return;
	console.error(error);
};
