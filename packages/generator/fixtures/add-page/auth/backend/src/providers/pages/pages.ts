import { definePage } from "@psytogen/mapper/declare";
// psytogen:pages-imports

export const webHomePage = definePage({
	name: "home",
	client: "web",
	reads: [],
	tools: [],
});
export const webSignInPage = definePage({
	name: "signIn",
	client: "web",
	reads: [],
	tools: [],
});
export const webSignUpPage = definePage({
	name: "signUp",
	client: "web",
	reads: [],
	tools: [],
});
export const webVerifyEmailPage = definePage({
	name: "verifyEmail",
	client: "web",
	reads: [],
	tools: [],
});
export const webResetPasswordPage = definePage({
	name: "resetPassword",
	client: "web",
	reads: [],
	tools: [],
});
export const webOrderPage = definePage({
	name: "order",
	client: "web",
	reads: ["Order"],
	tools: [],
});
export const webAboutPage = definePage({
	name: "about",
	client: "web",
	reads: [],
	tools: [],
});
// psytogen:pages
