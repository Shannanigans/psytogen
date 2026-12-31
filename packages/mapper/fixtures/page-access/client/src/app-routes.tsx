import { Route, Routes } from "react-router";
import { urls } from "../../backend/src/paths/web.ts";
import { AuthRequiredRoute } from "./components/AuthRequiredRoute.tsx";

const Page = () => null;

export function AppRoutes() {
	return (
		<Routes>
			<Route path={urls.about()} element={<Page />} />
			<Route path={urls.order(":id")} element={<Page />} />
			<Route element={<AuthRequiredRoute />}>
				<Route path={urls.home()} element={<Page />} />
				<Route path={urls.admin()} element={<Page />} />
			</Route>
		</Routes>
	);
}
