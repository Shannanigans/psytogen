export const urls = {
	home: () => "/",
	signIn: () => "/sign-in",
	signUp: () => "/sign-up",
	verifyEmail: () => "/verify-email",
	resetPassword: () => "/reset-password",
	chat: (id: string) => `/orders/${id}/chat`,
	// psytogen:page-urls
};
