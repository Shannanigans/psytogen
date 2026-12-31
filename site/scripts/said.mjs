/** Each sentence is shortened from one paragraph of the reference: `passages.mjs` refuses any other. */
export const FEATURES = [
	{
		id: "start",
		title: "What a project starts with",
		pages: [],
		entries: {
			"commands/new.md":
				"Write a new project: the workspace, a server on Fastify and tRPC, Postgres by compose and better-auth, and `docs/`, the way of working.",
			"topics/project.md":
				"A generated project's database, schema, modules and scripts.",
		},
	},
	{
		id: "sign-in",
		title: "Sign-in and access",
		pages: ["docsignin"],
		entries: {
			"topics/project-auth.md":
				"An address is proved before it signs in: a sign-up makes no session; it sends the address a link, good for an hour.",
			"topics/access.md":
				"A surface's gate is anyone or signed-in; a role is asked in the rule of the service a surface offers.",
			"commands/add-provisioning.md":
				"Add the commands that make a user and give a role.",
		},
	},
	{
		id: "data",
		title: "Modules, entities and tables",
		pages: ["docevents", "docreadmodel"],
		entries: {
			"commands/add-module.md":
				"Add a declared module, its router and its rule to a project.",
			"commands/add-entity.md":
				"Add an entity's core, its facts, fold and repository, to a module.",
			"commands/add-table.md":
				"Add an ordinary table to a module: rows with no history.",
			"commands/add-read-model.md":
				"Add a read model of a module's entity, with its derived table, its projector and its test.",
			"topics/project-read-models.md":
				"Read models, each kept `inline`, `after`, `on-read` or as a `snapshot`, and declared with the derived table it keeps; `on-read` keeps none.",
			"topics/tables.md": "Tables, their owners and relations.",
			"topics/the-store.md":
				"The store's tables: the shape `@psytogen/flow` requires of a database.",
		},
	},
	{
		id: "services",
		title: "Services and what reaches them",
		pages: [],
		entries: {
			"commands/add-service.md":
				"Add a service to a module, which any surface offers in one line.",
			"topics/the-service-layer.md":
				"A service is one piece of a module's logic, written once and offered by any surface in one line.",
			"commands/add-surface.md":
				"Add a procedure, a route, an MCP tool, an agent's tool or a command offering a service.",
			"topics/project-commands.md":
				"Commands, each written by `psytogen add surface` and run by `pnpm command` through the command runner.",
			"topics/project-mcp.md":
				"A generated project's MCP provider, which serves the project's tools.",
			"commands/add-gateway.md":
				"Add one function reaching a system outside the project: an API, a mail sender, a payment provider.",
			"commands/add-port.md":
				"Add a port: one seam a module reaches a system outside the project through, answered by any of several adapters.",
			"commands/add-adapter.md": "Add one more way of answering a port.",
			"commands/add-template.md":
				"Add a template to a module: its text, its slots and a test.",
		},
	},
	{
		id: "clients",
		title: "Clients and pages",
		pages: [],
		entries: {
			"commands/add-client.md":
				"Add a client: `spa` on Vite, React and React Router, or `ssr`, rendered inside the server.",
			"topics/project-client.md":
				"A project's clients, each of the form `spa` or `ssr`, each named and served by the server under its base.",
			"commands/add-page.md":
				"Add a page to a client: its component, route, url, declaration and test.",
			"commands/add-seo.md":
				"Add, for the client of form `ssr`, the sitemap index and its files, `robots.txt` and the feed.",
			"topics/project-seo.md":
				"`/sitemap.xml`, `/robots.txt` and `/rss.xml`: routes of the module, each offering a service.",
		},
	},
	{
		id: "flows",
		title: "Durable flows",
		pages: [
			"docflows",
			"doclifecycle",
			"docguarantees",
			"docwaits",
			"docthreads",
			"docchanging",
			"docevals",
		],
		entries: {
			"commands/add-flow.md":
				"Add a flow to a module: one step and one recorded wait, its unit test and its kill test; the server's worker runs it.",
			"topics/project-flows.md":
				"The body runs again from its top on every resume, a step the journal holds answering from it and running nothing.",
			"topics/the-flow-at-run-time.md":
				"Writes, child flows, closes, signals and waits.",
			"commands/add-migration.md":
				"Add how an instance started at an older version of a flow crosses to its own.",
			"commands/add-eval.md":
				"Add an eval of a flow: its recorded history, cut at a point and run forward under a change.",
			"commands/eval.md":
				"Run an eval's cases at its points under its changes, only when asked.",
			"topics/project-evals.md":
				"A flow's recorded history, cut at a point and run forward under a change, its waits answered as recorded, then by a person, and graded by a judge.",
		},
	},
	{
		id: "agents",
		title: "Agents and models",
		pages: ["docagents", "docmodels"],
		entries: {
			"commands/add-agent.md":
				"Add the agents an admin records, once a project.",
			"topics/project-agents.md":
				"Which agents exist and how each is configured are data an admin records, never code.",
			"commands/add-agent-type.md":
				"Add an agent type to a module: a flow that asks a model, its tools and its models.",
			"topics/project-agent-types.md":
				"An agent's behaviour is code, stating its tools, its models and rates, its caps, and who answers each wait.",
			"topics/asks-tools-and-cost.md":
				"A call that needs a person is one request: a tool marked `approval: true` is chosen as any tool is, and opens a request in place of running.",
			"topics/project-limits.md":
				"Every cap a generated project sets on what its flows may start, spend and take.",
		},
	},
	{
		id: "retrieval",
		title: "Retrieval",
		pages: [],
		entries: {
			"commands/add-corpus.md":
				"Add a corpus: its documents, an index and its retrieval, through the project's embedding model.",
			"topics/project-retrieval.md":
				"A corpus module: a document's facts, its ingestion, a step a stage, and the vectors from the project's embedder.",
		},
	},
	{
		id: "personal-data",
		title: "Files, policies and GDPR",
		pages: ["docpersonal"],
		entries: {
			"commands/add-files.md":
				"Add the store that keeps a person's files through the S3 API.",
			"commands/add-policies.md":
				"Add the policies a project puts to its people, which anyone may read.",
			"topics/project-policies.md":
				"A project's policies: what it puts to its people, each version dated.",
			"commands/add-gdpr.md":
				"Add GDPR support to a project with sign-in: who accepted which policy.",
			"topics/project-gdpr.md":
				"Who accepted which policy, and what a person still owes.",
			"commands/backfill.md":
				"The facts already recorded, read for whose personal data each stream holds.",
		},
	},
	{
		id: "live",
		title: "Deployment, backups and telemetry",
		pages: ["docdeploying", "docbackups", "docwatching"],
		entries: {
			"commands/add-deploy.md":
				"Add a project's image and the port a provider deploys it by.",
			"topics/project-deploy.md":
				"A project's image, the steps before a version goes live, a provider's blueprint.",
			"commands/plan.md":
				"What a deploy of this code would meet on the database it is deployed to, and whether it may go ahead.",
			"commands/add-backup.md":
				"Add copies of a project's database, taken on a schedule and restored from a shell.",
			"topics/project-backup.md": "What a copy holds, its schedule, a restore.",
			"topics/project-telemetry.md":
				"What a server counts, times and traces, and where it sends it.",
			"topics/project-upgrade.md":
				"A flow changed while its instances run, a newer Psytogen under a project.",
		},
	},
	{
		id: "reads",
		title: "Reading and checking a project",
		pages: [],
		entries: {
			"commands/check.md":
				"Run the extractor, the reader and the checker, and print every deviation with its detail.",
			"commands/map.md":
				"Write the manifest, its text render and site map, or its page.",
			"commands/diff.md":
				"The manifest at two commits and the difference, drawn as a map.",
			"commands/view.md":
				"Serve the map as a page on this machine and open it in the browser.",
			"commands/drift.md":
				"The project's recipe replayed beside it; each file that the project changed or lacks.",
			"topics/readers.md":
				"A reader is a named list of rule units, run in list order, their readings merged.",
			"topics/the-walk.md": "A flow in its one form, and a command's needs.",
			"topics/declarations.md": "What is declared and what read.",
			"topics/mapping-options.md": "The options of check, map and diff.",
			"topics/settings.md":
				"`psytogen.ts` may export settings, the defaults for its service.",
			"topics/design-language.md":
				"The one look of the pages and the painted commands.",
		},
	},
	{
		id: "running",
		title: "Operating a running system",
		pages: [],
		entries: {
			"commands/trace.md": "A flow instance's trace, read from its journal.",
			"commands/history.md":
				"A flow instance's recorded history, read from its journal a page at a time.",
			"commands/versions.md":
				"The count of the journal's facts at each version, and each flow's open instances at each.",
			"commands/migrate.md":
				"A flow instance, or every open instance of a flow, shown as it would cross to the version its code states now; with `--apply`, crossed.",
			"commands/resume.md":
				"A held flow instance resumed by a retry, or every held instance of an agent type.",
			"commands/end.md":
				"A flow instance ended for good, who ended it and why recorded on its journal.",
			"commands/refold.md":
				"Each flow instance's row held against its journal, and each wrong one told, or with `--apply` written from it.",
			"commands/reprice.md":
				"Recorded model calls priced again by the rates the code has now.",
		},
	},
	{
		id: "work",
		title: "The commands and the way of working",
		pages: [],
		entries: {
			"commands/add-ways-of-working.md":
				"Write `docs/`, the way of working: its documents, the board, the brief template, a roadmap and a model to fill in.",
			"commands/board.md":
				"The rows of the board, written from each open brief's file name and front matter.",
			"topics/the-add-commands.md": "What `new` and every `add` share.",
			"topics/exit-codes.md": "Every command's exit codes.",
			"topics/scripts.md": "Each script's whole text.",
		},
	},
];

const w = (id, word, file, says) => ({ id, word, file, says });

export const WORDS = [
	{
		id: "what-a-project-holds",
		title: "What a project holds",
		words: [
			w(
				"entity",
				"Entity",
				"commands/add-entity.md",
				"The record whose facts are its history.",
			),
			w(
				"read-model",
				"Read model",
				"commands/add-read-model.md",
				"A model of a module's entity, with its derived table, its projector and its test.",
			),
			w(
				"child-table",
				"Child table",
				"topics/tables.md",
				"A table of a read model that another of its tables relates to by a key in the schema.",
			),
			w("table", "Table", "commands/add-table.md", "Rows with no history."),
			w(
				"upcaster",
				"Upcaster",
				"topics/project-flows.md",
				"A changed shape bumps its kind's version and adds one upcaster, reading a fact recorded at `from` as one at `from + 1`.",
			),
			w(
				"policy",
				"Policy",
				"topics/readers.md",
				"A document the project puts to its people: its terms, its privacy notice, a consent.",
			),
			w(
				"template",
				"Template",
				"topics/declarations.md",
				"One directory directly under its module's templates root, named by the directory's name and read in place, never declared.",
			),
			w(
				"client",
				"Client",
				"topics/project-client.md",
				"A project's client is of the form `spa` or `ssr`; a project holds any number, each named, served by the server under its base.",
			),
			w(
				"rule",
				"Rule",
				"topics/access.md",
				"A module's rules are its `rule.ts`, each built from the words `@psytogen/flow` exports and nothing else.",
			),
			w(
				"platform-part",
				"Platform part",
				"topics/declarations.md",
				"A module of the layer `providers` or `wiring`. It says in one sentence what it does for the server and why it exists.",
			),
		],
	},
	{
		id: "services",
		title: "Services and what they reach",
		words: [
			w(
				"service",
				"Service",
				"topics/the-service-layer.md",
				"One piece of a module's logic, written once and offered by any surface in one line.",
			),
			w(
				"service-layer",
				"Service layer",
				"topics/the-service-layer.md",
				"A module's services together.",
			),
			w(
				"surface",
				"Surface",
				"commands/add-surface.md",
				"A procedure, a route, an MCP tool, an agent's tool or a command offering a service.",
			),
			w(
				"repository-function",
				"Repository function",
				"topics/the-service-layer.md",
				"One function of one entity's data that reads it or stages a write to it.",
			),
			w(
				"gateway",
				"Gateway",
				"topics/the-service-layer.md",
				"A function that reaches a system outside the project.",
			),
			w(
				"outside-system",
				"Outside system",
				"topics/the-service-layer.md",
				"A system outside the project, such as a model's API, reached through a gateway.",
			),
			w(
				"port",
				"Port",
				"commands/add-port.md",
				"One seam a module reaches a system outside the project through, answered by any of several adapters, each held to the port's contract.",
			),
			w(
				"adapter",
				"Adapter",
				"commands/add-adapter.md",
				"One more way of answering a port.",
			),
			w(
				"library",
				"Library",
				"topics/the-service-layer.md",
				"A package the service or its pure code imports and calls as any code.",
			),
			w(
				"requirement",
				"Requirement",
				"topics/the-service-layer.md",
				"A value an Effect needs, named in its type.",
			),
			w(
				"service-declaration",
				"Project's `service` declaration",
				"topics/the-service-layer.md",
				"The back end `psytogen.ts` declares.",
			),
			w(
				"compose-service",
				"Compose service",
				"topics/the-service-layer.md",
				"A service of `compose.yaml`.",
			),
			w(
				"registry",
				"Registry",
				"topics/the-service-layer.md",
				"A top-level `const` object literal whose every property is an object literal of names bound to repository functions.",
			),
		],
	},
	{
		id: "flows",
		title: "Flows",
		words: [
			w(
				"flow",
				"Flow",
				"topics/project-flows.md",
				"Code that reaches outside only through a `step`, and runs again from its top on every resume.",
			),
			w(
				"step",
				"Step",
				"topics/project-flows.md",
				"On a resume, a step the journal holds answers from it, running nothing.",
			),
			w(
				"lint-door",
				"Lint door",
				"topics/project-flows.md",
				"Flow code is under the lint door: no `Date`, `Math.random`, `fetch`, `process` or Node module.",
			),
			w(
				"instance",
				"Instance",
				"topics/project-upgrade.md",
				"An instance is started at the `version` its flow's call states, and that version alone runs it.",
			),
			w(
				"version",
				"Version",
				"topics/project-upgrade.md",
				"A change to the body that a waiting instance would not replay raises `version`.",
			),
			w(
				"drain",
				"Drain",
				"topics/project-upgrade.md",
				"To let each instance finish on the version it started at.",
			),
			w(
				"migrate",
				"Migrate",
				"topics/project-upgrade.md",
				"To carry an instance to the new version from the step it stands at.",
			),
			w(
				"held",
				"Held flow",
				"topics/project-flows.md",
				"The fifth failed run holds the flow, needing a person, until a signal `retry` resumes it.",
			),
			w(
				"follow",
				"Follow",
				"topics/project-limits.md",
				"A streamed answer that a page keeps open to be sent a flow's or an entity's events as they land.",
			),
			w(
				"cap",
				"Cap",
				"topics/project-limits.md",
				"A cap a project sets on what its flows may start, spend and take.",
			),
			w(
				"party",
				"Party",
				"topics/the-store.md",
				"A party is named by its party id: a user, a flow, an agent or an outside system.",
			),
			w(
				"eval",
				"Eval",
				"topics/project-evals.md",
				"A flow's recorded history, cut at a point, run forward under a change, and graded by a judge.",
			),
			w(
				"case",
				"Case",
				"commands/eval.md",
				"A recorded history, beside the eval's file.",
			),
		],
	},
	{
		id: "agents",
		title: "Agents and models",
		words: [
			w(
				"agent",
				"Agent",
				"topics/project-agents.md",
				"Which agents exist and how each is configured are data an admin records, never code.",
			),
			w(
				"kind",
				"Agent type",
				"commands/add-agent-type.md",
				"A flow that asks a model for the agent it is started for, with its tools and its models.",
			),
			w(
				"delegate",
				"Delegate",
				"topics/project-agent-types.md",
				"A conversation of the same agent type, acting for the same starter, or for itself under its own configuration's role.",
			),
			w(
				"request",
				"Request",
				"topics/asks-tools-and-cost.md",
				"A call that needs a person: a tool marked `approval: true` is chosen as any tool is, and opens a request in place of running.",
			),
			w(
				"note",
				"Note",
				"topics/project-agent-types.md",
				"The agent's own words, and they may hold what a tool answered, which nothing else of memory keeps.",
			),
			w(
				"timer",
				"Timer",
				"topics/project-agent-types.md",
				"A flow of the project's that waits and sends.",
			),
			w(
				"corpus",
				"Corpus",
				"commands/add-corpus.md",
				"A module of documents' facts, their ingestion, an index of a row a chunk and its retrieval, through the project's embedding model.",
			),
			w(
				"embedding-model",
				"Embedding model",
				"topics/asks-tools-and-cost.md",
				"A contract of its own: it answers one vector of `dimensions` numbers per value, in the values' order.",
			),
			w(
				"rate",
				"Rate",
				"topics/asks-tools-and-cost.md",
				"A function of one call's input, output and its UTC instant, answered in credits.",
			),
			w(
				"correction",
				"Correction",
				"commands/reprice.md",
				"A fact beside the call's, never a change to it, and every reader of a cost reads the corrected one.",
			),
		],
	},
	{
		id: "reading-a-project",
		title: "Reading a project",
		words: [
			w(
				"map",
				"Map",
				"commands/map.md",
				"The manifest, its text render and site map, or its page.",
			),
			w(
				"check",
				"Check",
				"commands/check.md",
				"The extractor, the reader and the checker, printing every deviation with its detail.",
			),
			w(
				"diff",
				"Diff",
				"commands/diff.md",
				"The manifest at two commits and the difference from a to b, drawn as a map.",
			),
			w(
				"observatory-page",
				"Observatory's page",
				"commands/view.md",
				"The map as a page on this machine.",
			),
			w(
				"declaration",
				"Declaration",
				"topics/declarations.md",
				"It is read from the service's `psytogen.ts` and, directly inside each directory `modulePaths` lists, the files `module.ts`, `entities.ts`, `surfaces.ts`, `pages.ts`, `flows.ts`, `readModels.ts` and `evals.ts`, and from nowhere else.",
			),
			w(
				"reader",
				"Reader",
				"topics/readers.md",
				"A named list of rule units, run in list order, their readings merged.",
			),
			w(
				"coverage",
				"Coverage",
				"commands/check.md",
				"The tree's T files and the M of them under a declared module or client.",
			),
			w(
				"unmanaged-code",
				"Unmanaged code",
				"topics/tables.md",
				"A file no declared module covers.",
			),
			w(
				"opt-out",
				"Opt-out",
				"topics/settings.md",
				"`optOuts` lists each file outside its form that is allowed, with why.",
			),
			w(
				"entry-point",
				"Entry point",
				"topics/readers.md",
				"Each entry of a workspace package's `package.json` `exports` map.",
			),
			w(
				"statement",
				"Statement",
				"topics/tables.md",
				"A tagged template under the tag of `@psytogen/flow`'s store.",
			),
			w(
				"recipe",
				"Recipe",
				"topics/the-add-commands.md",
				"`new` and every `add` that writes a file append one line to the recipe: the release that ran the command, then the command.",
			),
			w(
				"anchor",
				"Anchor",
				"topics/the-add-commands.md",
				"A whole line the generator wrote, its trimmed text `// psytogen:<name>`.",
			),
			w(
				"theme",
				"Theme",
				"topics/design-language.md",
				"The properties a theme may set are one list, and a theme is one CSS file setting those properties and nothing else.",
			),
		],
	},
	{
		id: "live",
		title: "Once it is live",
		words: [
			w(
				"plan",
				"Plan",
				"commands/plan.md",
				"What a deploy of this code would meet on the database it is deployed to, and whether it may go ahead.",
			),
			w(
				"copy",
				"Copy",
				"topics/project-backup.md",
				"The whole database as one moment has it, everybody's data, sign-in's sessions and hashes too.",
			),
			w(
				"live-trace",
				"Live trace",
				"topics/project-telemetry.md",
				"What a running server sends as it works.",
			),
		],
	},
];

/** Phrases in the shape of a definition that define no term. */
export const NOT_A_WORD = [
	"document's lifecycle",
	"service whose answer",
	"row",
	"entry inserted",
	"client's base",
	"instance refused",
	"package imported",
	"count of deviations",
	"model's reply",
	"text answer",
	"held call",
	"copy that fails",
	"batch",
	"proxy's answer",
	"page's follow",
	"failed run",
	"stage that",
	"withdrawal",
	"address",
	"new version",
	"user deleted later",
	"request whose target",
	"database client's call",
	"sweep",
	"comment line",
	"fixture file that",
	"stale write",
	"cost",
	"rule named",
	"start read otherwise",
	"index with either",
	"person's reading",
	"message sent afterwards",
	"reacting flow renamed",
];
