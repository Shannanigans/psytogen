export function requestUrl(request: {
	readonly url: string;
	readonly protocol: string;
	readonly host: string;
}): URL | undefined {
	const origin = URL.parse(`${request.protocol}://${request.host}`);
	if (origin === null || origin.href !== `${origin.origin}/`) return undefined;
	if (!request.url.startsWith("/")) return undefined;
	return URL.parse(`${origin.origin}${request.url}`) ?? undefined;
}

export const NO_URL =
	"the request names no URL: its Host header is not a host alone, or its target not a path";

export function headersOf(
	node: Readonly<Record<string, string | string[] | undefined>>,
): Headers {
	const headers = new Headers();
	for (const [key, value] of Object.entries(node)) {
		for (const one of Array.isArray(value) ? value : [value]) {
			if (one !== undefined) headers.append(key, one);
		}
	}
	return headers;
}

export function sendResponse<R>(
	reply: {
		status(code: number): unknown;
		header(key: string, value: string | string[]): unknown;
		send(body: string | ReadableStream | null): R;
	},
	response: Response,
	body: string | ReadableStream | null = response.body,
): R {
	reply.status(response.status);
	for (const [key, value] of response.headers) {
		if (key !== "set-cookie") reply.header(key, value);
	}
	const cookies = response.headers.getSetCookie();
	if (cookies.length > 0) reply.header("set-cookie", cookies);
	return reply.send(body);
}
