import { type RouteConfig, route } from "@react-router/dev/routes";

// This comment keeps the import below a chunk of its own, so the order holds
// whatever the project's name sorts as.

import { urls } from "@{{name}}/backend/paths/{{client}}";

export default [
	route(urls.home(), "./pages/HomePage.tsx"),
	// psytogen:page-routes
] satisfies RouteConfig;
