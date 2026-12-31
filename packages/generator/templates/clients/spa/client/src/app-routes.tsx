import { urls } from "@{{name}}/backend/paths/{{client}}";
import { Route, Routes } from "react-router";
import { HomePage } from "./pages/HomePage.tsx";
// psytogen:page-imports

export function AppRoutes() {
	return (
		<Routes>
			<Route path={urls.home()} element={<HomePage />} />
			{/* psytogen:page-routes */}
		</Routes>
	);
}
