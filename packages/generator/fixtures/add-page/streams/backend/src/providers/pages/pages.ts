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
export const webChatPage = definePage({
	name: "chat",
	client: "web",
	reads: [],
	tools: ["get"],
	streams: ["Order.ship"],
});
// psytogen:pages
