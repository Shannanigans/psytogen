import { type RouteConfig, route } from "@react-router/dev/routes";
import { urls } from "../../backend/src/paths/site.ts";

export default [
	route(urls.home(), "./pages/Home.tsx"),
	route(urls.news(), "./pages/News.tsx"),
	route(urls.about(), "./pages/About.tsx"),
	route(urls.order(":id"), "./pages/Order.tsx"),
	route(urls.chat(":id"), "./pages/Chat.tsx"),
] satisfies RouteConfig;
