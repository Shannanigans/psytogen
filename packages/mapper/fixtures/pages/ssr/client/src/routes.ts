import {
	index,
	layout,
	prefix,
	type RouteConfig,
	route as r,
} from "@react-router/dev/routes";
import { flatRoutes } from "@react-router/fs-routes";
import { urls } from "../../backend/src/paths/client.ts";

const extra = "/extra";

export default [
	r(urls.home(), "./pages/Home.tsx"),
	r(urls.card(":slug"), "./pages/Card.tsx", { id: "card" }),
	r(urls.about(), "./pages/About.tsx", [r(urls.team(), "./pages/Team.tsx")]),
	layout("./components/AuthRequiredRoute.tsx", [
		r(urls.order(":id"), "./pages/Order.tsx"),
		layout("./components/Plain.tsx", [r(urls.x(), "./pages/X.tsx")]),
	]),
	r(urls.sitemap(), "./api/sitemap.ts"),
	r(urls.missing(), "./pages/Missing.tsx"),
	r("/deck", "./pages/Deck.tsx"),
	r(urls.nowhere(), "./pages/Deck.tsx"),
	r(extra, "./pages/Extra.tsx"),
	r(`/t/${extra}`, "./pages/T.tsx"),
	index("./pages/Tools.tsx"),
	...prefix("/tools", [r(urls.x(), "./pages/X.tsx")]),
	...flatRoutes(),
	something(),
] satisfies RouteConfig;
