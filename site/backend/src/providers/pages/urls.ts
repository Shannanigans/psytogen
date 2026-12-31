import { urls as webUrls } from "../../paths/web.ts";
// psytogen:client-urls-imports

export const URLS: Readonly<Record<string, Urls>> = {
	web: webUrls,
	// psytogen:client-urls
};

type Urls = Readonly<Record<string, (id: string) => string>>;
