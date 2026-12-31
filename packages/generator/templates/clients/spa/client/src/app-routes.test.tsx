import { urls } from "@{{name}}/backend/paths/{{client}}";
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
// psytogen:page-tests
