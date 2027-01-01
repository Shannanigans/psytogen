import { expect, test } from "vitest";
import { urls } from "./web.ts";

test("every page's path", () => {
	expect(urls.home()).toBe("/");
	expect(urls.harness()).toBe("/harness");
	expect(urls.observatory()).toBe("/observatory");
	expect(urls.future()).toBe("/future");
	expect(urls.docs()).toBe("/docs");
	expect(urls.docevents()).toBe("/docs/event-store");
	expect(urls.docreadmodel()).toBe("/docs/read-models");
	expect(urls.docflows()).toBe("/docs/durable-flows");
	expect(urls.docwaits()).toBe("/docs/waits");
	expect(urls.docagents()).toBe("/docs/agents");
	expect(urls.docthreads()).toBe("/docs/threads");
	expect(urls.docevals()).toBe("/docs/evals");
	expect(urls.docmodels()).toBe("/docs/models");
	expect(urls.docvocab()).toBe("/docs/vocabulary");
	expect(urls.docchanging()).toBe("/docs/changing-flows");
	expect(urls.docsignin()).toBe("/docs/sign-in");
	expect(urls.docpersonal()).toBe("/docs/personal-data");
	expect(urls.docdeploying()).toBe("/docs/deploying");
	expect(urls.docbackups()).toBe("/docs/backups");
	expect(urls.docwatching()).toBe("/docs/watching");
	expect(urls.privacy()).toBe("/privacy");
	expect(urls.gives()).toBe("/consolidation");
	expect(urls.reading()).toBe("/reading-a-branch");
	expect(urls.yours()).toBe("/fixed-and-yours");
	expect(urls.start()).toBe("/start");
	expect(urls.docroot()).toBe("/docs/root");
	expect(urls.doclifecycle()).toBe("/docs/flow-lifecycle");
	expect(urls.docguarantees()).toBe("/docs/flow-guarantees");
	expect(urls.mailinglist()).toBe("/mailing-list");
	expect(urls.confirm()).toBe("/mailing-list/confirm");
	expect(urls.leave()).toBe("/mailing-list/leave");
	// psytogen:page-urls
});
