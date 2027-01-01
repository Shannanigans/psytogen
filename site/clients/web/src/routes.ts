import { type RouteConfig, route } from "@react-router/dev/routes";

// This comment keeps the import below a chunk of its own, so the order holds
// whatever the project's name sorts as.

import { urls } from "@site/backend/paths/web";

export default [
	route(urls.home(), "./pages/HomePage.tsx"),
	route(urls.harness(), "./pages/HarnessPage.tsx"),
	route(urls.observatory(), "./pages/ObservatoryPage.tsx"),
	route(urls.future(), "./pages/FuturePage.tsx"),
	route(urls.docs(), "./pages/DocsPage.tsx"),
	route(urls.docevents(), "./pages/DoceventsPage.tsx"),
	route(urls.docreadmodel(), "./pages/DocreadmodelPage.tsx"),
	route(urls.docflows(), "./pages/DocflowsPage.tsx"),
	route(urls.docwaits(), "./pages/DocwaitsPage.tsx"),
	route(urls.docagents(), "./pages/DocagentsPage.tsx"),
	route(urls.docthreads(), "./pages/DocthreadsPage.tsx"),
	route(urls.docevals(), "./pages/DocevalsPage.tsx"),
	route(urls.docmodels(), "./pages/DocmodelsPage.tsx"),
	route(urls.docvocab(), "./pages/DocvocabPage.tsx"),
	route(urls.docchanging(), "./pages/DocchangingPage.tsx"),
	route(urls.docsignin(), "./pages/DocsigninPage.tsx"),
	route(urls.docpersonal(), "./pages/DocpersonalPage.tsx"),
	route(urls.docdeploying(), "./pages/DocdeployingPage.tsx"),
	route(urls.docbackups(), "./pages/DocbackupsPage.tsx"),
	route(urls.docwatching(), "./pages/DocwatchingPage.tsx"),
	route(urls.privacy(), "./pages/PrivacyPage.tsx"),
	route(urls.gives(), "./pages/GivesPage.tsx"),
	route(urls.reading(), "./pages/ReadingPage.tsx"),
	route(urls.yours(), "./pages/YoursPage.tsx"),
	route(urls.start(), "./pages/StartPage.tsx"),
	route(urls.docroot(), "./pages/DocrootPage.tsx"),
	route(urls.doclifecycle(), "./pages/DoclifecyclePage.tsx"),
	route(urls.docguarantees(), "./pages/DocguaranteesPage.tsx"),
	route(urls.mailinglist(), "./pages/MailinglistPage.tsx"),
	route(urls.confirm(), "./pages/ConfirmPage.tsx"),
	route(urls.leave(), "./pages/LeavePage.tsx"),
	// psytogen:page-routes
] satisfies RouteConfig;
