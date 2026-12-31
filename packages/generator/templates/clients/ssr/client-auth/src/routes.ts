import { layout, type RouteConfig, route } from "@react-router/dev/routes";

// This comment keeps the import below a chunk of its own, so the order holds
// whatever the project's name sorts as.

import { urls } from "@{{name}}/backend/paths/{{client}}";

export default [
	route(urls.signIn(), "./pages/SignInPage.tsx"),
	route(urls.signUp(), "./pages/SignUpPage.tsx"),
	route(urls.verifyEmail(), "./pages/VerifyEmailPage.tsx"),
	route(urls.resetPassword(), "./pages/ResetPasswordPage.tsx"),
	// psytogen:page-routes
	layout("./components/AuthRequiredRoute.tsx", [
		route(urls.home(), "./pages/HomePage.tsx"),
		// psytogen:guarded-page-routes
	]),
] satisfies RouteConfig;
