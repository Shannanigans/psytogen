import type { Config } from "@react-router/dev/config";
import { urls } from "@site/backend/paths/web";
// psytogen:imports

export default {
	appDirectory: "src",
	ssr: true,
	prerender: [
		urls.harness(),
		urls.observatory(),
		urls.future(),
		urls.docs(),
		urls.docevents(),
		urls.docreadmodel(),
		urls.docflows(),
		urls.docwaits(),
		urls.docagents(),
		urls.docthreads(),
		urls.docevals(),
		urls.docmodels(),
		urls.docvocab(),
		urls.docchanging(),
		urls.docsignin(),
		urls.docpersonal(),
		urls.docdeploying(),
		urls.docbackups(),
		urls.docwatching(),
		urls.gives(),
		urls.reading(),
		urls.yours(),
		urls.start(),
		urls.docroot(),
		urls.doclifecycle(),
		urls.docguarantees(),
		// psytogen:prerender
	],
} satisfies Config;
