import { Outlet, Route, Routes } from "react-router-dom";
import { urls } from "../../backend/src/paths/web.ts";
import { Guard } from "./Guard.tsx";
import { HomePage } from "./HomePage.tsx";
import { ItemPage } from "./ItemPage.tsx";
import { Layout } from "./Layout.tsx";
import { SignedIn } from "./SignedIn.tsx";

export function AppRoutes() {
	return (
		<Routes>
			<Route path={urls.home()} element={<HomePage />} />
			<Route
				element={
					<SignedIn>
						<Layout>
							<Outlet />
						</Layout>
					</SignedIn>
				}
			>
				<Route
					path={urls.item(":id")}
					element={
						<Guard>
							<ItemPage />
						</Guard>
					}
				/>
			</Route>
		</Routes>
	);
}
