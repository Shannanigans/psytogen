import { layout, type RouteConfig, route } from "@react-router/dev/routes";
import { urls } from "../../backend/src/paths/site.ts";

export default [
	route(urls.account(), "./pages/Account.tsx"),
	layout("./components/AuthRequiredRoute.tsx", [
		route(urls.home(), "./pages/Home.tsx"),
	]),
] satisfies RouteConfig;
