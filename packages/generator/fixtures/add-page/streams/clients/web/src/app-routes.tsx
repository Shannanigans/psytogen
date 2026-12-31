import { urls } from "@demo/backend/paths/web";
import { Route, Routes } from "react-router";
import { AuthRequiredRoute } from "./components/AuthRequiredRoute.tsx";
import { ChatPage } from "./pages/ChatPage.tsx";
import { HomePage } from "./pages/HomePage.tsx";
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
			{/* psytogen:page-routes */}
			<Route element={<AuthRequiredRoute />}>
				<Route path={urls.home()} element={<HomePage />} />
				<Route path={urls.chat(":id")} element={<ChatPage />} />
				{/* psytogen:guarded-page-routes */}
			</Route>
		</Routes>
	);
}
