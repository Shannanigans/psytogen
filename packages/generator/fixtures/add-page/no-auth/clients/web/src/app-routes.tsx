import { urls } from "@demo/backend/paths/web";
import { Route, Routes } from "react-router";
import { AboutPage } from "./pages/AboutPage.tsx";
import { HomePage } from "./pages/HomePage.tsx";
import { OrderPage } from "./pages/OrderPage.tsx";
// psytogen:page-imports

export function AppRoutes() {
	return (
		<Routes>
			<Route path={urls.home()} element={<HomePage />} />
			<Route path={urls.order(":id")} element={<OrderPage />} />
			<Route path={urls.about()} element={<AboutPage />} />
			{/* psytogen:page-routes */}
		</Routes>
	);
}
