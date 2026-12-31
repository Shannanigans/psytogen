export const urls = {
	home: () => "/",
	signIn: () => "/sign-in",
	signUp: () => "/sign-up",
	verifyEmail: () => "/verify-email",
	resetPassword: () => "/reset-password",
	order: (id: string) => `/orders/${id}`,
	about: () => "/about",
	// psytogen:page-urls
};
