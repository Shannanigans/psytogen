import { urls } from "@demo/backend/paths/web";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { expect, test } from "vitest";
import { AppRoutes } from "./app-routes.tsx";

test("the home page renders at its path", () => {
	const html = renderToString(
		<MemoryRouter initialEntries={[urls.home()]}>
			<AppRoutes />
		</MemoryRouter>,
	);
	expect(html).toContain("<h1>Home</h1>");
});
test("the order page renders at its path", () => {
	const html = renderToString(
		<MemoryRouter initialEntries={[urls.order("one")]}>
			<AppRoutes />
		</MemoryRouter>,
	);
	expect(html).toContain("<h1>Order</h1>");
});
test("the about page renders at its path", () => {
	const html = renderToString(
		<MemoryRouter initialEntries={[urls.about()]}>
			<AppRoutes />
		</MemoryRouter>,
	);
	expect(html).toContain("<h1>About</h1>");
});
// psytogen:page-tests
