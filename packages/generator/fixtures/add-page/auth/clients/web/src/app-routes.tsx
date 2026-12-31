import { urls } from "@demo/backend/paths/web";
import { Route, Routes } from "react-router";
import { AuthRequiredRoute } from "./components/AuthRequiredRoute.tsx";
import { AboutPage } from "./pages/AboutPage.tsx";
import { HomePage } from "./pages/HomePage.tsx";
import { OrderPage } from "./pages/OrderPage.tsx";
import { ResetPasswordPage } from "./pages/ResetPasswordPage.tsx";
import { SignInPage } from "./pages/SignInPage.tsx";
import { SignUpPage } from "./pages/SignUpPage.tsx";
import { VerifyEmailPage } from "./pages/VerifyEmailPage.tsx";
// psytogen:page-imports

export function AppRoutes() {
	return (
		<Routes>
			<Route path={urls.signIn()} element={<SignInPage />} />
			<Route path={urls.signUp()} element={<SignUpPage />} />
			<Route path={urls.verifyEmail()} element={<VerifyEmailPage />} />
			<Route path={urls.resetPassword()} element={<ResetPasswordPage />} />
			<Route path={urls.about()} element={<AboutPage />} />
			{/* psytogen:page-routes */}
			<Route element={<AuthRequiredRoute />}>
				<Route path={urls.home()} element={<HomePage />} />
				<Route path={urls.order(":id")} element={<OrderPage />} />
				{/* psytogen:guarded-page-routes */}
			</Route>
		</Routes>
	);
}
