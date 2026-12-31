import { urls } from "@{{name}}/backend/paths/{{client}}";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { expect, test } from "vitest";
import { AppRoutes } from "./app-routes.tsx";
import { HomePage } from "./pages/HomePage.tsx";

// psytogen:page-imports

test("the sign-in page is open to anyone", () => {
	const html = renderToString(
		<MemoryRouter initialEntries={[urls.signIn()]}>
			<AppRoutes />
		</MemoryRouter>,
	);
	expect(html).toContain("<h1>Sign in</h1>");
});

test("the home page waits for the session before it renders", () => {
	const html = renderToString(
		<MemoryRouter initialEntries={[urls.home()]}>
			<AppRoutes />
		</MemoryRouter>,
	);
	expect(html).not.toContain("<h1>Home</h1>");
});

test("the home page renders its heading", () => {
	const html = renderToString(
		<MemoryRouter>
			<HomePage />
		</MemoryRouter>,
	);
	expect(html).toContain("<h1>Home</h1>");
});
// psytogen:page-tests
