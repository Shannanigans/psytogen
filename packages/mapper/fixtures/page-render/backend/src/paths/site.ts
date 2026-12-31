export const urls = {
	home: () => "/",
	news: () => "/news",
	about: () => "/about",
	order: (id: string) => `/orders/${id}`,
	chat: (id: string) => `/chat/${id}`,
};
