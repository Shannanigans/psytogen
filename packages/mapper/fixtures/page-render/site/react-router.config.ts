import type { Config } from "@react-router/dev/config";
import { urls } from "../backend/src/paths/site.ts";

export default {
	appDirectory: "src",
	ssr: true,
	prerender: [urls.about()],
} satisfies Config;
