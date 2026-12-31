import { redirect } from "react-router";

export function notFound(): Response {
	return new Response("Not Found", { status: 404, statusText: "Not Found" });
}

export function forbidden(message: string): Response {
	return Response.json({ message }, { status: 403, statusText: "Forbidden" });
}

export function movedTo(url: string): Response {
	return redirect(url, 301);
}

export function gone(): Response {
	return new Response("Gone", { status: 410, statusText: "Gone" });
}

export function idSlug(id: string, slug: string): string {
	return `${encodeURIComponent(id)}/${slug}`;
}
