import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { addAgent } from "./add-agent.js";
import { addEntity, samplesFile, samplesOf } from "./add-entity.js";
import {
	addFlow,
	entityReads,
	flowBullet,
	flowFiles,
	flowNameProblem,
	reactionFiles,
	WORKER,
	WORKER_CONFIG,
	WORKER_VARIABLE,
} from "./add-flow.js";
import { addModule } from "./add-module.js";
import { addReadModel } from "./add-read-model.js";
import { addSurface } from "./add-surface.js";
import {
	EFFECT_VERSION,
	FLOW_PACKAGE,
	RUNTIME_PACKAGE,
} from "./backend-package.js";
import { fixtureTree } from "./fixtures.support.js";
import { ENV_FILE, newProject } from "./new-project.js";
import { readTemplates, substitute, templateDirectory } from "./templates.js";
import { insertAtAnchor, leadOf, sortImports, writeTree } from "./write.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const FIXTURE = join(import.meta.dirname, "..", "fixtures", "add-flow");

const SPEC = "link:/f";
const RUNTIME = "link:/r";

const FLOWS = "backend/src/modules/Order/flows";

const FIVE = [
	`${FLOWS}/biome.json`,
	`${FLOWS}/fulfil.test.ts`,
	`${FLOWS}/fulfil.ts`,
	"backend/test/integrated/Order.fulfil.kill.test.ts",
	"backend/test/integrated/Order.fulfil.worker.ts",
];

const MODULE_FLOWS = "backend/src/modules/Order/flows.ts";

const SIGNAL = "backend/src/modules/Journal/services/signal.ts";

const FACTS_TEST = "backend/src/modules/Order/facts.test.ts";

const ENTITY_FILES = [
	"backend/src/modules/Order/entity.test.ts",
	"backend/src/modules/Order/services/follow.ts",
	"backend/src/modules/Order/services/get.ts",
];

const PROCEDURES_TEST = "backend/src/modules/Journal/procedures.test.ts";

const TWENTY = [
	"backend/src/modules/Journal/follow.ts",
	"backend/src/modules/Journal/from.test.ts",
	"backend/src/modules/Journal/from.ts",
	"backend/src/modules/Journal/limits.ts",
	PROCEDURES_TEST,
	SIGNAL,
	"backend/src/modules/Order/deps.ts",
	"backend/src/modules/Order/entity.test.ts",
	"backend/src/modules/Order/facts.test.ts",
	MODULE_FLOWS,
	`${FLOWS}/biome.json`,
	`${FLOWS}/fulfil.test.ts`,
	`${FLOWS}/fulfil.ts`,
	"backend/src/modules/Order/fulfil.start.test.ts",
	"backend/src/modules/Order/services/follow.ts",
	"backend/src/modules/Order/services/fulfilFollow.ts",
	"backend/src/modules/Order/services/fulfilList.ts",
	"backend/src/modules/Order/services/fulfilSignal.ts",
	"backend/src/modules/Order/services/fulfilStart.test.ts",
	"backend/src/modules/Order/services/fulfilStart.ts",
	"backend/src/modules/Order/services/get.ts",
	"backend/src/modules/Order/services/make.ts",
	"backend/src/modules/Order/surfaces.ts",
	"backend/src/providers/pages/declared.ts",
	"backend/src/providers/pages/module.ts",
	"backend/src/providers/pages/navigate.test.ts",
	"backend/src/providers/pages/navigate.ts",
	"backend/src/providers/pages/pages.ts",
	"backend/src/providers/pages/urls.ts",
	"backend/src/wiring/server/address.test.ts",
	"backend/src/wiring/worker/worker.test.ts",
	"backend/src/wiring/worker/worker.ts",
	"backend/test/integrated/Order.fulfil.kill.test.ts",
	"backend/test/integrated/Order.fulfil.worker.ts",
	"backend/test/integrated/schema.test.ts",
];

const REGISTRATION = "backend/src/modules/Order/registration.ts";

const AGAIN = [...TWENTY, REGISTRATION].sort();

const BULLET = [
	"- Flows: each in `backend/src/modules/<Module>/flows/`, written by `psytogen add flow",
	"  <Module>.<name>`, registered in the module's `registration.ts` and run by the worker in",
	"  `backend/src/wiring/worker/`. Code there is under the lint door, `flows/biome.json`: it",
	"  reaches outside only through a `step`. The body runs again from its top on every resume,",
	"  so a call outside a `step` (a dependency's too) runs each time, and no replay",
	"  reports it. A step's result comes back as JSON: a `Date` is a string, a `Map` is `{}`.",
	"  A flow and its tools are handed the module's `deps.ts`. A flow's own test,",
	"  `flows/<name>.test.ts`, is rewritten with its body. An approval is a `guard` or",
	"  `waitFor(name, { fresh: true })`: a plain `waitFor` takes signals sent before it opened.",
	"  A change to a body that a waiting run would not replay changes the flow's `version`.",
	"  No worker of the new one runs a run of the old; `pnpm psytogen migrate <flow id>`",
	"  crosses it (`--apply`), as `migrations` in the flow's options states.",
	"  A held flow (stderr: `flow <id> held`) waits for code that",
	"  does not run into it and the signal `retry`. A fact is never rewritten: a changed shape bumps",
	"  its kind's version in `facts.ts` and adds an upcaster.",
	"  Detail: `pnpm psytogen project-flows --help`.",
];

const OLDER_BULLETS: readonly (readonly string[])[] = [
	[
		"- Flows: each in `backend/src/modules/<Module>/flows/`, written by `psytogen add flow",
		"  <Module>.<name>`, on `@psytogen/flow` and `effect` in `backend/package.json`. Code there is",
		"  under the lint door, `flows/biome.json`: no `Date`, `Math.random`, `fetch`, `process`,",
		"  `performance`, `crypto`, `setTimeout` or Node module; it reaches outside only through a",
		"  `step`. Each flow's unit test runs on the memory store under `pnpm test:unit`; its kill test,",
		"  `backend/test/integrated/<Module>.<name>.kill.test.ts`, under `pnpm test:integrated`. What a",
		"  flow and its tools are handed is the module's `deps.ts`: each dependency a field of `Deps`, the",
		"  server's value in `deps` and a test's in `testDeps`, built from values at import, never from",
		"  the store (a step takes it from `FlowContext`, a tool from `flowStore()`), so a flow reading a",
		"  field fails to compile until both give it.",
	],
	[
		"- The flow worker: `backend/src/modules/Journal/` runs every flow a module registers in its",
		"  `registration.ts` (`psytogen add flow` adds each at `// psytogen:flows`, given its `deps`), the",
		"  modules listed once in the server's own `backend/src/wiring/worker/registrations.ts` (`psytogen add flow`, `add",
		"  read-model` and `add agent` add a module's two lines; the journal imports no module, so a module",
		"  leaves the worker by its lines there), in the server's own process, started when the server",
		"  listens and stopped when it closes, on `DATABASE_URL`, once it has verified the database is the",
		"  shape `@psytogen/flow` requires (else the server closes: the schema bullet); a test that injects",
		"  starts none. Each flow's `<name>Start` procedure starts it for an entity id and answers the",
		"  flow's id, `<Module>.<name>:<id>`, and whether it started; a flow no registration lists is",
		"  refused.",
	],
	[
		"- When a flow fails: a failed run is a `run_failed { worker, error }` fact on the flow's journal",
		"  (the live map reads it `failing`) and one stderr line, `flow <id> failed: <error>`; the next run",
		"  waits 1 s, 2 s, 4 s, 8 s (`retryDelay`), and the fifth failed run holds the flow, `flow_held` (the",
		"  live map reads it `held`, needing a person; one stderr line, `flow <id> held after 5 failed runs`)",
		"  until a signal `retry`, listed in the flow's `waits` (`add flow` lists it, answered as its",
		"  `<name>Signal` admits), resumes it. A step whose write is stale (a fact landed on the entity since",
		"  the step read it) records `step_conflicted` and runs again at the next sweep; the tenth on one",
		"  step, and each after it, is a failed run too, so the flow is held at its fourteenth. A child",
		"  `started` at an id another entity holds fails `TakenId`, a failed run at once. A run by code of",
		'  another `version` than the one its `flow_started` records (the flow\'s `flow(…)` declares it, `"1"`',
		"  as `add flow` writes it; change it with any change to the body that a waiting run would not",
		'  replay) is held at once, `flow_held { reason: "version" }`, until that version runs again and a',
		"  `retry` resumes it. So is a run whose code can no longer honour a tool choice its journal records",
		"  (the tool no longer offered, or its recorded input refused by the tool's schema), `flow_held {",
		'  reason: "definition" }`, one stderr line naming the ask, the tool and the reason, until code that',
		"  honours it runs and a `retry` resumes it. So is a run whose body made a mistake (a `waitFor` or",
		"  `guard` of a name not listed, a wait of `retry`, a step name repeated in one pass, two waits open",
		'  at once), `flow_held { reason: "body" }`, and one whose step used up its `attempts`, `flow_held {',
		'  reason: "step", step }`, each one stderr line, `flow <id> held: <error>`, until code that does',
		"  not run into it runs and a `retry` resumes it, the step's attempts afresh; a step given `final:",
		"  true` ends the flow instead, `flow_failed`, its refusal the domain's answer (`add flow`'s create",
		"  says so). The server refuses to start with a flow listing no `retry`, or listing it answered",
		"  `flow`. A failed run whose `run_failed` cannot be written is counted by the worker in memory, the",
		"  same delays and the hold at the fifth (`flow <id> held: its failures could not be recorded`). A",
		"  sweep that cannot read the journal is one stderr line when sweeps start failing and one when a",
		"  sweep reads again, the running flows going on; a store that will not open is one stderr line,",
		"  `flow worker failed: <error>`, and the worker starts again after `SWEEP_INTERVAL` while the",
		"  server keeps serving.",
	],
	[
		"- Following a flow: each flow's `<name>Follow` subscription, beside its `<name>Start` and with its",
		"  access, yields the instance's facts as they land and, from this server's worker, each piece of a",
		"  model's output as it arrives (`backend/src/modules/Journal/follow.ts`), ending after",
		"  `flow_completed` or `flow_failed` (a conversation a `continueAs` closes is followed on into its",
		"  next segment) or when the caller leaves; a piece is never a fact. It sends them only to a caller",
		"  the module's rule admits, `mayFollow` in its `access.ts` (with auth, by default the project's",
		"  `startedOrAdmin` in `backend/src/modules/Journal/access.ts`: the flow's starter,",
		"  `flow_started.by`, or a user holding the role `admin`; without, every caller), asked before",
		"  anything is sent, of a flow not yet started when its first fact lands, a caller it does not",
		"  admit refused `FORBIDDEN`; a follower on another server sees the facts alone.",
	],
	[
		"- Reading an entity: each module with a flow has `get`, a query taking `{ id }` and answering",
		"  `{ state, seq }`, the entity's state folded from its facts and the `seq` of its last fact, and",
		"  `follow`, a subscription taking `{ id, after }` and yielding `{ seq, kind }` for each fact of the",
		"  module's own kinds on the entity after `after` until the caller leaves",
		"  (`backend/src/modules/Journal/entity.ts`), each with its flows' access; a page passes its",
		"  `get`'s `seq` as `after` and reads again on each event. Each answers only a caller the module's",
		"  rule admits, `mayRead` in its `access.ts` (with auth, by default `startedOrAdmin` too: the user",
		"  who first started a flow of the module for the entity, or one holding the role `admin`; without,",
		"  every caller), asked at the call, a caller it does not admit refused `FORBIDDEN`, nothing read",
		"  or sent; the map draws the builder's access, never this rule. A fact of the module's",
		"  own kinds that its `facts.ts` no longer parses fails `get`, a flow's step and every read model's",
		"  fold, naming its `seq` and kind (`FactUnreadable`); another kind is passed over.",
	],
	[
		"- Fact versions: a fact is never rewritten. It is recorded at its kind's version in the module's",
		"  `facts.ts` (`versions`, naming every kind of its `Fact`: a kind added without its version fails",
		"  the typecheck), in the facts table's `version` column beside the payload, never in it: the flow's",
		"  step gives `versions` on each write it records. A write that gives `versions` names every kind it",
		"  records, else the append dies naming the kind, nothing written; one that gives none records each",
		"  fact at 1, as the engine's own facts are. A fact of another module's kind is written with that",
		"  module's `versions`, and a test's append gives `versions` as the flow's step does. A changed shape",
		'  bumps its kind\'s version and adds one upcaster to `upcast`, `"<Kind>@<from>"`, reading a fact',
		"  recorded at `from` as one at `from + 1`; `readFact(fact, Fact, { versions, upcast })` reads each",
		"  fact from its version to the current one, in `get`, a flow's step and every read model. A version",
		"  with no upcaster, or above the module's, fails the read `FactUnreadable`, naming its `seq`, kind",
		"  and version. The module's `facts.test.ts` reads every `*.history.json` under `backend/src` and",
		"  `backend/test` through it, an eval's among them: a shape changed without its version, or a version",
		"  without its upcaster, fails `pnpm test:unit`. `psytogen check` reads `versions` and `upcast` there",
		"  as object literals, whatever its reader: a kind's version with no upcaster on the way to it is",
		"  `upcaster-missing` (exit 1), and each older version no committed `*.history.json` records is",
		"  counted under `fact versions unrecorded`, a warning. `psytogen versions` (the database from",
		"  `--database`, else `DATABASE_URL` in the shell, else the root `.env`, as the server reads it)",
		"  counts the journal's facts of each kind at each",
		"  version, `unreadable` where the chain cannot read one (exit 1): run it after a deploy and before",
		"  retiring an upcaster. An eval's history recorded at an older version is replayed through the",
		"  upcasters, a missing one failing its case `FactUnreadable`. The column's",
		"  default is 1, every fact recorded before it read at 1; `prisma/migrations/00000000000002_version`",
		"  adds it to a database made before it (`pnpm --filter ./backend db:deploy`); never add it by hand",
		"  with another default.",
	],
	[
		"- Where a flow is started from: each flow's `<name>Start` takes an optional `from`, `{ page,",
		"  entity?, tools? }`, recorded on the flow's first fact beside its input, never in it; the",
		"  flow's body reads it as `FlowContext`'s `from`, and `fromLine(from)` is one line for a prompt",
		"  naming the page and the entity. Every `ask` then offers only the offered tools `from.tools`",
		'  names, then `describe` (none under `offer`\'s `listing: "full"`), fixed for the instance; no',
		"  `from`, or no names, the whole set. A router may narrow them on the server too by passing",
		"  `cut`, `start(flow, call, { cut })`, recorded as `flow_started.cut` and never taken from",
		"  `from`: an `ask` then offers only the tools the cut names too (`[]`, none).",
	],
	[
		"- Answering a flow's wait: each flow's `<name>Signal`, a mutation beside its `<name>Start` and with",
		"  its access, takes `{ id, name, payload, key? }` and records the signal `name` on the inbox of the",
		"  flow `<Module>.<name>:<id>`, or of the flow now holding its thread (`holderOf`), answering",
		"  `{ id, seq }` (`backend/src/modules/Journal/signal.ts`); each `waitFor(name)` or `guard(name, …)`",
		"  takes the next signal of its name the flow has not taken, even one sent before the wait opened,",
		"  so one flow looping on one listed name is a conversation; the worker resumes it. A",
		"  `waitFor(name, { or, within })` takes too the next signal of each listed `or` name, answering",
		"  `{ took, payload }`, or `{ timedOut: true }` at its deadline. A signal no wait takes stays in",
		"  the inbox, refused. A conversation that closes (`continueAs`) carries the signals it has not taken",
		"  onto its next segment's inbox. Sent again with its `key` (a caller's retry), a signal is recorded",
		"  once, the `seq` of the fact recording it answered: the first signal's, or a `keys_taken`'s after",
		"  a close carried the key; the key on another signal is refused (`BAD_REQUEST`). A flow that has",
		"  completed or failed takes no signal (`CONFLICT`).",
	],
	[
		"- Who may answer a wait: a flow lists each wait a signal may answer, a `waitFor(name)` or a",
		"  `guard(name, …)`, in `flow(NAME, body, { waits: { <name>: { answer } } })` (a timer is never",
		"  listed); a `waitFor` or `guard` of a name not listed holds the flow (`flow_held`, naming it).",
		"  `<name>Signal`, public with auth too, refuses a name the flow does not list (`BAD_REQUEST`) and",
		"  a caller the answer does not admit: `starter`, the user who started the flow, its",
		"  `flow_started.by`, the session's user id `<name>Start` records (`FORBIDDEN`); `role:<name>`",
		"  (`FORBIDDEN`); `signed-in`, any signed-in caller (`UNAUTHORIZED` with no session); `anyone`,",
		"  every caller, one with no session among them; `flow`, no caller: a child flow's",
		"  `reportTo(parent, name, payload)` answers it, and `<name>Signal` refuses it to every caller",
		"  (`BAD_REQUEST`). A server without auth refuses to start with a flow listing a wait answered",
		"  otherwise than `anyone` or `flow`. The body reads its starter as `FlowContext`'s `by`. Who may",
		"  start a flow is the project's rule, not Psytogen's: the start procedure holds the session in",
		"  `call.ctx.session`; check it against the entity in the router before `start`, or wrap `start`.",
	],
	[
		"- Waits on the map: the map reads a flow's waits from its `flow(…)` call, and its module's",
		"  `flows.ts` declares the flow alone, `defineFlow({ name, module })`. `psytogen check` reports a",
		"  `waitFor(name)` or `guard(name, …)` in the flow's body whose name its `flow(…)` does not list",
		"  (`wait-unlisted`, at the flow's file) or that opens the reserved `retry`, listed or not",
		"  (`wait-reserved`, at the flow's file: a signal `retry` resumes a held flow), and, in a project",
		"  without sessions (no builder, hook or guard the map reads as needing one), a wait answered",
		"  otherwise than `anyone` or `flow` (`wait-unanswerable`, at the module's `flows.ts`); the map",
		"  lists each flow's waits in its cell, read, or unchecked where it could not read them. It reads",
		"  the rest of a flow from its code too: its asks (`ask`, `askUntil`), the tools its `offer`",
		"  gives (one marked `approval: true` drawn `(approval)`), the flows it starts, the models its",
		"  `routed` names and its stages; a flow that asks a model is drawn as an agent type.",
	],
	[
		"- Stages: a flow that serves one entity decides its next stage from the entity's own facts: a",
		"  step folds the entity's state from its facts (the module's `apply` from `initial`) and reads",
		"  the next stage from `State` by a typed rule, a predicate the module exports beside `decide`.",
		"  Each `step` is named by the stage it carries out, so the journal and the live map read the",
		"  stages by name; a stage that is a person's is a listed wait; the stage's facts are recorded",
		"  through `decide`, fenced at the last `seq` read. The rules are code, so a changed rule is a",
		"  new `version`, and a run started under the old rules keeps them (another version's code holds",
		"  it, never runs it); a flow that wants the latest rules at each decision reads them in a step,",
		"  as its own choice.",
	],
];

const RETIRED = OLDER_BULLETS.slice(1).map((bullet) =>
	leadOf(bullet[0] as string),
);

const SIGNAL_INPUT = [
	"\t.input(",
	"\t\tz.object({",
	"\t\t\tid: z.string(),",
	"\t\t\tname: z.string(),",
	"\t\t\tpayload: z.unknown(),",
	"\t\t\tkey: z.string().min(1).optional(),",
	"\t\t}),",
	"\t)",
];

const KEYLESS_SIGNAL_INPUT =
	"\t.input(z.object({ id: z.string(), name: z.string(), payload: z.unknown() }))";

const signalAliasOf = (name: string) =>
	`order${name.slice(0, 1).toUpperCase()}${name.slice(1)}Signal`;

const signalBlockOf = (name: string, builder: string) => [
	`${name}Signal: ${builder}`,
	`\t.input(${signalAliasOf(name)}.input)`,
	`\t.mutation(serve(${signalAliasOf(name)})),`,
];

const signalImportOf = (name: string) =>
	`import { ${name}Signal as ${signalAliasOf(name)} } from "./services/${name}Signal.ts";`;

const doorSignalBlockOf = (name: string, builder: string) => [
	`${name}Signal: ${builder}`,
	...SIGNAL_INPUT,
	`\t.mutation((call) => signal(${name}Flow, call)),`,
];

const keyless = (router: string) => {
	const offered = signalBlockOf("fulfil", "publicProcedure")
		.map((line) => `\t${line}\n`)
		.join("");
	const door = doorSignalBlockOf("fulfil", "publicProcedure")
		.map((line) => `\t${line}\n`)
		.join("")
		.replace(
			`${SIGNAL_INPUT.map((line) => `\t${line}\n`).join("")}`,
			`\t${KEYLESS_SIGNAL_INPUT}\n`,
		);
	expect(router).toContain(offered);
	expect(router).toContain(`${signalImportOf("fulfil")}\n`);
	return router
		.replace(offered, door)
		.replace(
			`${signalImportOf("fulfil")}\n`,
			'import { signal } from "../Journal/signal.ts";\n',
		);
};

const signalDeclarationOf = (name: string) => [
	`export const ${name}SignalSurface = defineSurface({`,
	`\tname: "order.${name}Signal",`,
	'\tmodule: "Order",',
	"});",
];

const listAliasOf = (name: string) =>
	`order${name.slice(0, 1).toUpperCase()}${name.slice(1)}List`;

const listBlockOf = (name: string, builder: string) => [
	`${name}List: ${builder}`,
	`\t.input(${listAliasOf(name)}.input)`,
	`\t.query(serve(${listAliasOf(name)})),`,
];

const listImportOf = (name: string) =>
	`import { ${name}List as ${listAliasOf(name)} } from "./services/${name}List.ts";`;

const listDeclarationOf = (name: string) => [
	`export const ${name}ListSurface = defineSurface({`,
	`\tname: "order.${name}List",`,
	'\tmodule: "Order",',
	"});",
];

const startBlockOf = (
	name: string,
	builder: string,
	offered = "orderFulfilStart",
) => {
	const line = `${name}Start: ${builder}.input(${offered}.input).mutation(serve(${offered})),`;
	return 2 + line.length <= 80
		? [line]
		: [
				`${name}Start: ${builder}`,
				`\t.input(${offered}.input)`,
				`\t.mutation(serve(${offered})),`,
			];
};

const earlierStartBlockOf = (name: string, builder: string) => [
	`${name}Start: ${builder}`,
	"\t.input(z.object({ id: z.string() }))",
	`\t.mutation(({ input }) => start(${name}Flow, input)),`,
];

const ROUTER = "backend/src/modules/Order/router.ts";
const SURFACES = "backend/src/modules/Order/surfaces.ts";
const RULE = "backend/src/modules/Order/rule.ts";

const LIST_RULE_LINES = [
	"",
	"export const mayList = rule(signedIn);",
	"",
	"export const LIST_REFUSED = {",
	'\treason: "listing the flows one started is for a signed-in person",',
	'\tnext: "sign in, then call it again",',
	"};",
];
const REPOSITORY = "backend/src/modules/Order/repository.ts";

const RULE_LINES = {
	read: (auth: boolean) => [
		"",
		`export const mayRead = rule(${auth ? "anyOf(hasRole(ADMIN), isOwner)" : "anyone"});`,
	],
	follow: (auth: boolean) => [
		"",
		`export const mayFollow = rule(${auth ? "anyOf(hasRole(ADMIN), isStarter)" : "anyone"});`,
	],
	start: (auth: boolean) => [
		"",
		`export const mayStart = rule(${auth ? "isOwner" : "anyone"});`,
	],
};
const TOLD_LINES = {
	read: (_: boolean) => [
		"",
		"/** The same words whether or not the Order exists. */",
		"export const REFUSED = {",
		`\treason: (id: string) => \`Order \${id}: you may not read it\`,`,
		'\tnext: "read one you may read",',
		"};",
	],
	follow: (_: boolean) => [
		"",
		"export const FOLLOW_REFUSED = {",
		`\treason: (flow: string) => \`\${flow}: you may not follow it\`,`,
		'\tnext: "follow one you may follow",',
		"};",
	],
	start: (auth: boolean) => [
		"",
		"export const START_REFUSED = {",
		`\treason: (id: string) => \`Order \${id} is not one you created\`,`,
		`\tnext: "${auth ? "start it on one you created" : "ask whoever runs this project to let you"}",`,
		"};",
	],
};

const ADMIN_IMPORT = [
	"import {",
	"\tADMIN,",
	"\t// psytogen:role-imports",
	'} from "../../providers/procedures/roles.ts";',
];

const OWNER_OF_LINES = [
	"",
	"export const ownerOf = repository(",
	"\t(id: string): Effect.Effect<string | undefined, never, JournalStore> =>",
	"\t\tEffect.gen(function* () {",
	"\t\t\tconst store: StoreReads = yield* JournalStore;",
	"\t\t\tconst [first] = yield* Effect.orDie(",
	"\t\t\t\tstore.load(entityId(id), { after: 0, upTo: 1 }),",
	"\t\t\t);",
	"\t\t\tconst read =",
	"\t\t\t\tfirst === undefined",
	"\t\t\t\t\t? undefined",
	"\t\t\t\t\t: readFact(first, Fact, { versions, upcast });",
	'\t\t\treturn read !== undefined && "by" in read ? read.by : undefined;',
	"\t\t}),",
	");",
];
const WATCH_LINES = [
	"",
	"export const watch = repository(",
	"\t(",
	"\t\tid: string,",
	"\t\tafter: number,",
	"\t): Effect.Effect<",
	"\t\tStream.Stream<{ seq: number; kind: string }>,",
	"\t\tnever,",
	"\t\tJournalStore",
	"\t> =>",
	"\t\tEffect.gen(function* () {",
	"\t\t\tconst store: StoreReads = yield* JournalStore;",
	"\t\t\tconst kinds = new Set(Object.keys(versions));",
	"\t\t\treturn store.subscribe(entityId(id), { from: after }).pipe(",
	"\t\t\t\tStream.orDie,",
	"\t\t\t\tStream.filter(({ kind }) => kinds.has(kind)),",
	"\t\t\t\tStream.map(({ seq, kind }) => ({ seq, kind })),",
	"\t\t\t);",
	"\t\t}),",
	");",
];

const COMPOSITION = "backend/src/wiring/worker/registrations.ts";

const declarationOf = (name: string) => [
	`export const ${name}StartSurface = defineSurface({`,
	`\tname: "order.${name}Start",`,
	'\tmodule: "Order",',
	"});",
];

const followDeclarationOf = (name: string) => [
	`export const ${name}FollowSurface = defineSurface({`,
	`\tname: "order.${name}Follow",`,
	'\tmodule: "Order",',
	"});",
];

const getDeclarationOf = () => [
	"export const getSurface = defineSurface({",
	'\tname: "order.get",',
	'\tmodule: "Order",',
	"});",
];

const entityFollowDeclarationOf = () => [
	"export const followSurface = defineSurface({",
	'\tname: "order.follow",',
	'\tmodule: "Order",',
	"});",
];

const olderForm = (block: string[]) => [
	...block.slice(0, 3),
	'\tbinding: "trpc",',
	...block.slice(3),
];

const getBlockOf = (builder: string) => [
	`get: ${builder}.input(orderGet.input).query(serve(orderGet)),`,
];

const entityFollowBlockOf = (builder: string) => [
	`follow: ${builder}`,
	"\t.input(orderFollow.input)",
	"\t.subscription(serveStream(orderFollow)),",
];

const followBlockOf = (name: string, builder: string) => {
	const alias = `order${name.slice(0, 1).toUpperCase()}${name.slice(1)}Follow`;
	return [
		`${name}Follow: ${builder}`,
		`\t.input(${alias}.input)`,
		`\t.subscription(serveStream(${alias})),`,
	];
};

const followImportOf = (name: string) => {
	const alias = `order${name.slice(0, 1).toUpperCase()}${name.slice(1)}Follow`;
	return `import { ${name}Follow as ${alias} } from "./services/${name}Follow.ts";`;
};

const OFFERS_IMPORT = [
	"import {",
	"\tserve,",
	"\tserveStream,",
	"\t// psytogen:offer-imports",
	'} from "../../providers/offers/offers.ts";',
];

const START_IMPORT =
	'import { fulfilStart as orderFulfilStart } from "./services/fulfilStart.ts";';

const GET_IMPORT = 'import { get as orderGet } from "./services/get.ts";';
const FOLLOW_IMPORT =
	'import { follow as orderFollow } from "./services/follow.ts";';

const rulesAndReadsOf = (
	auth: boolean,
	roleAnchored: boolean,
	later: boolean,
) => [
	{ file: RULE, anchor: "rule-imports", lines: ["rule,"], outcome: "present" },
	...(auth ? ["anyOf", "hasRole", "isOwner", "isStarter"] : []).map((word) => ({
		file: RULE,
		anchor: "rule-imports",
		lines: [`${word},`],
	})),
	...(auth
		? [
				roleAnchored
					? { file: RULE, anchor: "role-imports", lines: ["ADMIN,"] }
					: { file: RULE, anchor: "imports", lines: ADMIN_IMPORT },
			]
		: [
				{
					file: RULE,
					anchor: "rule-imports",
					lines: ["anyone,"],
					outcome: "present",
				},
			]),
	...(
		["read", "follow", ...(later ? (["start"] as const) : [])] as const
	).flatMap((rule) => [
		{ file: RULE, anchor: "rules", lines: RULE_LINES[rule](auth) },
		{ file: RULE, anchor: "rules", lines: TOLD_LINES[rule](auth) },
	]),
	{ file: REPOSITORY, anchor: "effect-imports", lines: ["Stream,"] },
	{ file: REPOSITORY, anchor: "repository", lines: OWNER_OF_LINES },
	{ file: REPOSITORY, anchor: "repository", lines: WATCH_LINES },
];

const insertionsOf = (
	name: string,
	builder: string,
	outcomes: string[],
	anchored = false,
	offered: { readonly alias: string; readonly import: string } = {
		alias: "orderFulfilStart",
		import: START_IMPORT,
	},
) => {
	const alias = `order${name.slice(0, 1).toUpperCase()}${name.slice(1)}`;
	const listed = [
		{ file: "CLAUDE.md", anchor: "runtime", lines: BULLET },
		{
			file: "backend/src/wiring/server/index.ts",
			anchor: "start-imports",
			lines: ['import { mountWorker } from "../worker/worker.ts";'],
		},
		{
			file: "backend/src/wiring/server/index.ts",
			anchor: "worker",
			lines: ["worker: mountWorker,"],
		},
		{
			file: REGISTRATION,
			anchor: "registration-imports",
			lines: ['import { deps } from "./deps.ts";'],
		},
		{
			file: REGISTRATION,
			anchor: "registration-imports",
			lines: [`import { definition as ${alias} } from "./flows/${name}.ts";`],
		},
		{ file: REGISTRATION, anchor: "flows", lines: [`${alias}(deps),`] },
		{
			file: COMPOSITION,
			anchor: "registration-imports",
			lines: [
				'import { registration as orderRegistration } from "../../modules/Order/registration.ts";',
			],
			outcome: "present",
		},
		{
			file: COMPOSITION,
			anchor: "registrations",
			lines: ["orderRegistration,"],
			outcome: "present",
		},
		{ file: ROUTER, anchor: "builder-imports", lines: [`${builder},`] },
		{ file: ROUTER, anchor: "imports", lines: [offered.import] },
		{ file: ROUTER, anchor: "imports", lines: [followImportOf(name)] },
		{
			file: ROUTER,
			anchor: "procedures",
			lines: startBlockOf(name, builder, offered.alias),
		},
		{
			file: ROUTER,
			anchor: "procedures",
			lines: followBlockOf(name, builder),
		},
		{
			file: SURFACES,
			anchor: "surfaces",
			lines: declarationOf(name),
		},
		{
			file: SURFACES,
			anchor: "surfaces",
			lines: followDeclarationOf(name),
		},
		{
			file: MODULE_FLOWS,
			anchor: "flow-declarations",
			lines: [
				`export const ${name}Flow = defineFlow({`,
				`\tname: "Order.${name}",`,
				'\tmodule: "Order",',
				"});",
			],
		},
		...rulesAndReadsOf(
			builder === "protectedProcedure",
			anchored,
			offered.alias !== "orderFulfilStart",
		),
		...(anchored
			? [
					{ file: ROUTER, anchor: "offer-imports", lines: ["serve,"] },
					{ file: ROUTER, anchor: "offer-imports", lines: ["serveStream,"] },
				]
			: [{ file: ROUTER, anchor: "imports", lines: OFFERS_IMPORT }]),
		{ file: ROUTER, anchor: "imports", lines: [GET_IMPORT] },
		{ file: ROUTER, anchor: "imports", lines: [FOLLOW_IMPORT] },
		{ file: ROUTER, anchor: "procedures", lines: getBlockOf(builder) },
		{ file: ROUTER, anchor: "procedures", lines: entityFollowBlockOf(builder) },
		{ file: SURFACES, anchor: "surfaces", lines: getDeclarationOf() },
		{
			file: SURFACES,
			anchor: "surfaces",
			lines: entityFollowDeclarationOf(),
		},
		{ file: ROUTER, anchor: "imports", lines: [signalImportOf(name)] },
		{
			file: ROUTER,
			anchor: "procedures",
			lines: signalBlockOf(name, "publicProcedure"),
		},
		{
			file: SURFACES,
			anchor: "surfaces",
			lines: signalDeclarationOf(name),
		},
		...(builder === "protectedProcedure"
			? [
					{ file: ROUTER, anchor: "imports", lines: [listImportOf(name)] },
					{
						file: ROUTER,
						anchor: "procedures",
						lines: listBlockOf(name, builder),
					},
					{
						file: SURFACES,
						anchor: "surfaces",
						lines: listDeclarationOf(name),
					},
					{ file: RULE, anchor: "rule-imports", lines: ["signedIn,"] },
					{ file: RULE, anchor: "rules", lines: LIST_RULE_LINES },
				]
			: []),
		{ file: ROUTER, anchor: "builder-imports", lines: ["publicProcedure,"] },
		{
			file: "backend/psytogen.ts",
			anchor: "modulePaths",
			lines: ['"backend/src/providers/pages",'],
		},
		{
			file: ENV_FILE,
			anchor: "config",
			lines: [...WORKER_CONFIG],
		},
	];
	let at = 0;
	const made = listed.map((insertion) =>
		"outcome" in insertion
			? insertion
			: {
					...insertion,
					outcome: outcomes[Math.min(at++, outcomes.length - 1)],
				},
	);
	expect(outcomes.length).toBeLessThanOrEqual(at);
	return made;
};

function removeEntityLines(
	remove: (path: string, block: string) => void,
): void {
	const indented = (block: string[]) =>
		block.map((line) => `\t${line}\n`).join("");
	remove(ROUTER, `${OFFERS_IMPORT.join("\n")}\n`);
	remove(ROUTER, `${GET_IMPORT}\n`);
	remove(ROUTER, `${FOLLOW_IMPORT}\n`);
	remove(ROUTER, indented(getBlockOf("protectedProcedure")));
	remove(ROUTER, indented(entityFollowBlockOf("protectedProcedure")));
	remove(SURFACES, `${getDeclarationOf().join("\n")}\n`);
	remove(SURFACES, `${entityFollowDeclarationOf().join("\n")}\n`);
	removeSignal(remove);
}

function removeSignal(remove: (path: string, block: string) => void): void {
	remove(ROUTER, `${signalImportOf("fulfil")}\n`);
	remove(
		ROUTER,
		signalBlockOf("fulfil", "publicProcedure")
			.map((line) => `\t${line}\n`)
			.join(""),
	);
	remove(ROUTER, "\tpublicProcedure,\n");
	remove(SURFACES, `${signalDeclarationOf("fulfil").join("\n")}\n`);
	remove(ROUTER, `${listImportOf("fulfil")}\n`);
	remove(
		ROUTER,
		listBlockOf("fulfil", "protectedProcedure")
			.map((line) => `\t${line}\n`)
			.join(""),
	);
	remove(SURFACES, `${listDeclarationOf("fulfil").join("\n")}\n`);
}

const read = (dir: string, path: string) =>
	readFileSync(join(dir, ...path.split("/")), "utf8");

function tree(dir: string): Record<string, string> {
	const out: [string, string][] = [];
	const walk = (prefix: string) => {
		for (const entry of readdirSync(join(dir, prefix), {
			withFileTypes: true,
		})) {
			const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
			if (entry.isDirectory()) walk(path);
			else out.push([path, read(dir, path)]);
		}
	};
	walk("");
	out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
	return Object.fromEntries(out);
}

function project(noAuth = false): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-flow-"));
	made.push(dir);
	newProject(dir, {
		name: "demo",
		mapper: "link:/m",
		flow: "link:/f",
		runtime: "link:/r",
		cli: "link:/c",
		...(noAuth ? { auth: false } : {}),
	});
	addModule(dir, { name: "Order" });
	addEntity(dir, { name: "Order" });
	return dir;
}

const fulfil = {
	module: "Order",
	name: "fulfil",
	flow: SPEC,
	runtime: RUNTIME,
};

describe("addFlow: the hand-written fixture", () => {
	test("a project's first flow writes its files and makes its insertions; new wrote the engine's packages, so it writes none", () => {
		const dir = project();
		const example = read(dir, ".env.example");
		expect(addFlow(dir, fulfil)).toEqual({
			written: [".env.example", ...TWENTY],
			skipped: [REGISTRATION],
			insertions: insertionsOf("fulfil", "protectedProcedure", ["inserted"]),
		});
		expect(read(dir, ENV_FILE)).toContain(
			`${WORKER_CONFIG.join("\n")}\n// psytogen:config`,
		);
		expect(read(dir, ".env.example")).toBe(
			`${example}${WORKER_VARIABLE.lines.join("\n")}\n`,
		);
		expect(read(dir, WORKER)).toContain("worker: readConfig(WORKER),");
		expect(read(dir, WORKER)).not.toContain("process.env");
	});

	test("the files it leaves are byte-equal to fixtures/add-flow/", () => {
		const dir = project();
		addFlow(dir, fulfil);
		const expected = fixtureTree(FIXTURE, dir);
		expect(Object.keys(expected)).toEqual([
			"CLAUDE.md",
			"backend/psytogen.ts",
			"backend/src/modules/Journal/follow.ts",
			"backend/src/modules/Journal/from.test.ts",
			"backend/src/modules/Journal/from.ts",
			"backend/src/modules/Journal/limits.ts",
			PROCEDURES_TEST,
			SIGNAL,
			"backend/src/modules/Order/deps.ts",
			"backend/src/modules/Order/entity.test.ts",
			"backend/src/modules/Order/facts.test.ts",
			MODULE_FLOWS,
			`${FLOWS}/biome.json`,
			`${FLOWS}/fulfil.test.ts`,
			`${FLOWS}/fulfil.ts`,
			"backend/src/modules/Order/fulfil.start.test.ts",
			REGISTRATION,
			ROUTER,
			"backend/src/modules/Order/services/follow.ts",
			"backend/src/modules/Order/services/fulfilFollow.ts",
			"backend/src/modules/Order/services/fulfilList.ts",
			"backend/src/modules/Order/services/fulfilSignal.ts",
			"backend/src/modules/Order/services/fulfilStart.test.ts",
			"backend/src/modules/Order/services/fulfilStart.ts",
			"backend/src/modules/Order/services/get.ts",
			"backend/src/modules/Order/services/make.ts",
			SURFACES,
			"backend/src/providers/pages/declared.ts",
			"backend/src/providers/pages/module.ts",
			"backend/src/providers/pages/navigate.test.ts",
			"backend/src/providers/pages/navigate.ts",
			"backend/src/providers/pages/pages.ts",
			"backend/src/providers/pages/urls.ts",
			"backend/src/wiring/server/address.test.ts",
			"backend/src/wiring/server/app.ts",
			COMPOSITION,
			"backend/src/wiring/worker/worker.test.ts",
			"backend/src/wiring/worker/worker.ts",
			"backend/test/integrated/Order.fulfil.kill.test.ts",
			"backend/test/integrated/Order.fulfil.worker.ts",
			"backend/test/integrated/schema.test.ts",
		]);
		for (const [path, text] of Object.entries(expected)) {
			expect(read(dir, path), path).toBe(text);
		}
	});

	test("flowBullet is the fixture's bullet, the last of its Runtime list, its last line the Detail: line naming the topic project-flows", () => {
		expect(flowBullet()).toEqual(BULLET);
		expect(BULLET.at(-1)).toBe(
			"  Detail: `pnpm psytogen project-flows --help`.",
		);
		expect(read(FIXTURE, "CLAUDE.md")).toContain(
			`${BULLET.join("\n")}\n<!-- psytogen:runtime -->\n`,
		);
	});

	test("the worker's files are the flow-provider set's, written into Journal, the module's registration.ts registering the flow", () => {
		const dir = project();
		addFlow(dir, fulfil);
		const set = readTemplates(templateDirectory("flow-provider"));
		expect(Object.keys(set)).toEqual([
			"auth/procedures.test.ts",
			"follow.ts",
			"from.test.ts",
			"from.ts",
			"limits.ts",
			"procedures.test.ts",
			"server/address.test.ts",
			"services/signal.ts",
			"test/schema.test.ts",
			"worker.test.ts",
			"worker.ts",
		]);
		expect(read(dir, "backend/src/modules/Journal/procedures.test.ts")).toBe(
			set["auth/procedures.test.ts"],
		);
		expect(read(dir, "backend/test/integrated/schema.test.ts")).toBe(
			set["test/schema.test.ts"],
		);
		expect(read(dir, "backend/src/modules/Journal/services/signal.ts")).toBe(
			set["services/signal.ts"],
		);
		expect(read(dir, "backend/src/modules/Journal/follow.ts")).toBe(
			set["follow.ts"],
		);
		expect(read(dir, "backend/src/wiring/worker/worker.ts")).toBe(
			set["worker.ts"],
		);
		expect(read(dir, "backend/src/wiring/worker/worker.test.ts")).toBe(
			set["worker.test.ts"],
		);
		expect(read(dir, REGISTRATION)).toContain("\t\torderFulfil(deps),\n");
	});
});

describe("addFlow: without auth", () => {
	test("the procedure is publicProcedure, no access declared, its test is the no-auth template, and no list is written, a caller never being anyone's", () => {
		const dir = project(true);
		const result = addFlow(dir, fulfil);
		expect(result.written).toEqual([
			".env.example",
			...TWENTY.filter((path) => !path.endsWith("/fulfilList.ts")),
		]);
		expect(result.insertions).toEqual(
			insertionsOf("fulfil", "publicProcedure", [
				...Array(31).fill("inserted"),
				"present",
				"inserted",
			]),
		);
		expect(read(dir, ROUTER)).toContain(
			[
				...getBlockOf("publicProcedure"),
				...entityFollowBlockOf("publicProcedure"),
			]
				.map((line) => `\t${line}\n`)
				.join(""),
		);
		expect(
			read(dir, "backend/src/modules/Order/services/fulfilFollow.ts"),
		).toBe(
			sortImports(
				substitute(
					readTemplates(templateDirectory("flow"))[
						"module/services/flowFollow.ts"
					] as string,
					{ Module: "Order", flow: "fulfil" },
				),
			),
		);
		expect(read(dir, "backend/src/modules/Order/rule.ts")).toContain(
			"export const mayFollow = rule(anyone);",
		);
		expect(existsSync(join(dir, "backend/src/modules/Order/access.ts"))).toBe(
			false,
		);
		const entityTest = substitute(
			readTemplates(templateDirectory("flow"))[
				"entity/entity.test.ts"
			] as string,
			{ Module: "Order", flow: "fulfil" },
		);
		expect(read(dir, "backend/src/modules/Order/entity.test.ts")).toBe(
			entityTest,
		);
		expect(entityTest).not.toContain("UNAUTHORIZED");
		expect(read(dir, ROUTER)).toContain(
			`${startBlockOf("fulfil", "publicProcedure")
				.map((line) => `\t${line}\n`)
				.join("")}${followBlockOf("fulfil", "publicProcedure")
				.map((line) => `\t${line}\n`)
				.join("")}`,
		);
		expect(read(dir, SURFACES)).not.toContain("access:");
		const test = substitute(
			readTemplates(templateDirectory("flow"))[
				"create/start.test.ts"
			] as string,
			{ Module: "Order", flow: "fulfil" },
		);
		expect(read(dir, "backend/src/modules/Order/fulfil.start.test.ts")).toBe(
			test,
		);
		expect(test).not.toContain("UNAUTHORIZED");
		const set = readTemplates(templateDirectory("flow-provider"));
		expect(read(dir, "backend/src/modules/Journal/procedures.test.ts")).toBe(
			set["procedures.test.ts"],
		);
	});

	test("flowFiles takes the auth choice: one start test, the auth copy with auth", () => {
		const start = "backend/src/modules/Order/fulfil.start.test.ts";
		const withAuth = flowFiles("Order", "fulfil", true);
		const without = flowFiles("Order", "fulfil", false);
		expect(Object.keys(withAuth)).toEqual(Object.keys(without));
		expect(Object.keys(withAuth)).not.toContain(
			"backend/src/modules/Order/access.ts",
		);
		const entity = "backend/src/modules/Order/entity.test.ts";
		expect(withAuth[start]).toContain("const session = signedIn(user);");
		expect(withAuth[entity]).toContain(
			"createCaller(called(signedIn(user)), {",
		);
		for (const path of [start, entity]) {
			expect(without[path], path).not.toContain("signedIn");
		}
		expect(without[start]).toContain("const app = serve();");
		expect(withAuth[entity]).toContain('const MODULE = "Order";');
		expect(without[start]).toContain('const MODULE = "Order";');
		for (const each of [withAuth, without]) {
			expect(each[start]).toContain('const FLOW = "fulfil";');
		}
		const body = `${FLOWS}/fulfil.ts`;
		expect(withAuth[body]).toContain(
			"inStep(make, { id: input.id }, roleOf),\n",
		);
		expect(without[body]).not.toContain("roleOf");
		expect(
			withAuth[body]
				?.replace('import { roleOf } from "../../Auth/repository.ts";\n', "")
				.replace(", roleOf)", ")")
				.replaceAll("role:admin", "anyone"),
		).toBe(without[body]);
	});

	test("the flow's retry, which resumes it when held, is answered role:admin with auth and anyone without", () => {
		for (const [noAuth, answer] of [
			[false, "role:admin"],
			[true, "anyone"],
		] as const) {
			const dir = project(noAuth);
			addFlow(dir, fulfil);
			expect(read(dir, `${FLOWS}/fulfil.ts`), answer).toContain(
				`waits: { retry: { answer: "${answer}" } }`,
			);
		}
	});
});

describe("addFlow: never overwriting", () => {
	test("the same flow again writes nothing, skips the five, finds the bullet present, and leaves a hand change alone; a signal as written when a signal carried no key, taking no key, is kept, found by its key", () => {
		const dir = project();
		addFlow(dir, fulfil);
		const changed = `${read(dir, `${FLOWS}/fulfil.ts`)}// changed by hand\n`;
		writeFileSync(join(dir, FLOWS, "fulfil.ts"), changed);
		const before = tree(dir);
		expect(addFlow(dir, fulfil)).toEqual({
			written: [],
			skipped: AGAIN,
			insertions: insertionsOf(
				"fulfil",
				"protectedProcedure",
				["present"],
				true,
			),
		});
		expect(read(dir, `${FLOWS}/fulfil.ts`)).toBe(changed);
		expect(tree(dir)).toEqual(before);
		writeFileSync(join(dir, ...ROUTER.split("/")), keyless(read(dir, ROUTER)));
		const keptBefore = tree(dir);
		const kept = addFlow(dir, fulfil);
		expect(kept.written).toEqual([]);
		expect(kept.insertions.every((x) => x.outcome === "present")).toBe(true);
		expect(tree(dir)).toEqual(keptBefore);
		const router = read(dir, ROUTER);
		expect(router).toContain(`${KEYLESS_SIGNAL_INPUT}\n`);
		expect(router.split("fulfilSignal:")).toHaveLength(2);
	});

	test("flows.ts declares the flow as defineFlow({ name, module }), no waits; a second run of the same flow writes nothing; a declaration with a waits line, an older form, is refused, nothing written", () => {
		const dir = project();
		addFlow(dir, fulfil);
		const declared =
			'export const fulfilFlow = defineFlow({\n\tname: "Order.fulfil",\n\tmodule: "Order",\n});\n';
		expect(read(dir, MODULE_FLOWS)).toContain(declared);
		expect(read(dir, MODULE_FLOWS)).not.toContain("waits:");
		expect(read(dir, `${FLOWS}/fulfil.ts`)).toContain("retry");
		const before = tree(dir);
		const again = addFlow(dir, fulfil);
		expect(again.written).toEqual([]);
		expect(again.insertions.every((x) => x.outcome === "present")).toBe(true);
		expect(tree(dir)).toEqual(before);
		writeFileSync(
			join(dir, ...MODULE_FLOWS.split("/")),
			read(dir, MODULE_FLOWS).replace(
				'\tmodule: "Order",\n});',
				'\tmodule: "Order",\n\twaits: { retry: { answer: "signed-in" } },\n});',
			),
		);
		const planted = tree(dir);
		expect(() => addFlow(dir, fulfil)).toThrow(
			`the flow name "fulfil" is refused: ${MODULE_FLOWS} declares fulfilFlow stating waits, which the map reads from the code and no declaration states: remove that line from the declaration by hand`,
		);
		expect(tree(dir)).toEqual(planted);
	});

	test("a second flow in the module writes ten (its start service and the service's test, and its signal's, its follow's and its list's services among them), skips the door, surfaces.ts and the provider, and inserts its own lines only; each bullet stands once", () => {
		const dir = project();
		addFlow(dir, fulfil);
		const result = addFlow(dir, { ...fulfil, name: "ship" });
		expect(result.written).toEqual([
			`${FLOWS}/ship.test.ts`,
			`${FLOWS}/ship.ts`,
			"backend/src/modules/Order/services/shipFollow.ts",
			"backend/src/modules/Order/services/shipList.ts",
			"backend/src/modules/Order/services/shipSignal.ts",
			"backend/src/modules/Order/services/shipStart.test.ts",
			"backend/src/modules/Order/services/shipStart.ts",
			"backend/src/modules/Order/ship.start.test.ts",
			"backend/test/integrated/Order.ship.kill.test.ts",
			"backend/test/integrated/Order.ship.worker.ts",
		]);
		expect(result.skipped).toEqual([
			"backend/src/modules/Journal/follow.ts",
			"backend/src/modules/Journal/from.test.ts",
			"backend/src/modules/Journal/from.ts",
			"backend/src/modules/Journal/limits.ts",
			PROCEDURES_TEST,
			SIGNAL,
			"backend/src/modules/Order/deps.ts",
			"backend/src/modules/Order/entity.test.ts",
			"backend/src/modules/Order/facts.test.ts",
			MODULE_FLOWS,
			`${FLOWS}/biome.json`,
			REGISTRATION,
			"backend/src/modules/Order/services/follow.ts",
			"backend/src/modules/Order/services/get.ts",
			"backend/src/modules/Order/services/make.ts",
			SURFACES,
			"backend/src/providers/pages/declared.ts",
			"backend/src/providers/pages/module.ts",
			"backend/src/providers/pages/navigate.test.ts",
			"backend/src/providers/pages/navigate.ts",
			"backend/src/providers/pages/pages.ts",
			"backend/src/providers/pages/urls.ts",
			"backend/src/wiring/server/address.test.ts",
			"backend/src/wiring/worker/worker.test.ts",
			"backend/src/wiring/worker/worker.ts",
			"backend/test/integrated/schema.test.ts",
		]);
		const p = "present";
		const i = "inserted";
		expect(result.insertions).toEqual(
			insertionsOf(
				"ship",
				"protectedProcedure",
				[
					...[p, p, p],
					...[p, i, i],
					...[p, i, i],
					...[i, i, i, i, i],
					...[p, p, p, p, p, p, p, p, p, i, i, p, p, p],
					...[p, p, p, p, p, p, p, p],
					...[i, i, i],
					...[i, i, i],
					...[p, p],
					p,
					p,
					p,
				],
				true,
				{
					alias: "orderShipStart",
					import:
						'import { shipStart as orderShipStart } from "./services/shipStart.ts";',
				},
			),
		);
		const briefing = read(dir, "CLAUDE.md").split("\n");
		expect(briefing.filter((line) => line === BULLET[0])).toHaveLength(1);
		expect(briefing.filter((line) => RETIRED.includes(leadOf(line)))).toEqual(
			[],
		);
		expect(read(dir, REGISTRATION)).toContain(
			"\t\torderFulfil(deps),\n\t\torderShip(deps),\n\t\t// psytogen:flows\n",
		);
		for (const name of ["fulfil", "ship"]) {
			expect(read(dir, ROUTER)).toContain(`${followImportOf(name)}\n`);
		}
		expect(read(dir, SURFACES)).toContain('name: "order.fulfilStart",');
		expect(read(dir, SURFACES)).toContain('name: "order.shipStart",');
		expect(read(dir, SURFACES)).toContain('name: "order.fulfilFollow",');
		expect(read(dir, SURFACES)).toContain('name: "order.shipFollow",');
		expect(read(dir, ROUTER)).toContain(
			followBlockOf("ship", "protectedProcedure")
				.map((line) => `\t${line}\n`)
				.join(""),
		);
		expect(read(dir, SURFACES)).toContain('name: "order.fulfilSignal",');
		expect(read(dir, SURFACES)).toContain('name: "order.shipSignal",');
		expect(read(dir, SURFACES)).toContain('name: "order.shipList",');
		expect(read(dir, ROUTER)).toContain(
			`${[
				...signalBlockOf("ship", "publicProcedure"),
				...listBlockOf("ship", "protectedProcedure"),
			]
				.map((line) => `\t${line}\n`)
				.join("")}\t// psytogen:procedures\n`,
		);
		expect(read(dir, `${FLOWS}/ship.ts`)).toContain(
			'export const NAME = "Order.ship";\n',
		);
		expect(read(dir, MODULE_FLOWS)).toContain(
			'export const fulfilFlow = defineFlow({\n\tname: "Order.fulfil",\n\tmodule: "Order",\n});\nexport const shipFlow = defineFlow({\n\tname: "Order.ship",\n\tmodule: "Order",\n});\n// psytogen:flow-declarations\n',
		);
		expect(read(dir, `${FLOWS}/ship.test.ts`)).toContain('from "./ship.ts";');
		const routerLines = read(dir, ROUTER).split("\n");
		expect(
			routerLines.filter((line) => line.startsWith("\tget:")),
		).toHaveLength(1);
		expect(
			routerLines.filter((line) => line.startsWith("\tfollow:")),
		).toHaveLength(1);
	});

	test("a briefing holding the eleven bullets an older add flow inserted: the next flow replaces the flows bullet where it stands and leaves the ten others byte for byte, every other insertion present", () => {
		const dir = project();
		addFlow(dir, fulfil);
		const today = read(dir, "CLAUDE.md");
		const flows = `${BULLET.join("\n")}\n`;
		const older = today.replace(
			flows,
			`${OLDER_BULLETS.map((bullet) => bullet.join("\n")).join("\n")}\n`,
		);
		writeFileSync(join(dir, "CLAUDE.md"), older);
		const result = addFlow(dir, { ...fulfil, name: "ship" });
		expect(
			result.insertions
				.filter((x) => x.file === "CLAUDE.md")
				.map((x) => [leadOf(x.lines[0] as string), x.outcome]),
		).toEqual([["- Flows:", "replaced"]]);
		expect(read(dir, "CLAUDE.md")).toBe(
			older.replace(`${(OLDER_BULLETS[0] as string[]).join("\n")}\n`, flows),
		);
		const again = addFlow(dir, { ...fulfil, name: "ship" });
		expect(again.insertions.every((x) => x.outcome === "present")).toBe(true);
		const lines = read(dir, "CLAUDE.md").split("\n");
		expect(
			lines.filter((line) => RETIRED.includes(leadOf(line))).map(leadOf),
		).toEqual(RETIRED);
	});

	test("a project's first flow makes its insertions with auth and without, its one bullet, the flows bullet, first; a second flow finds it present, with auth and without", () => {
		for (const noAuth of [false, true]) {
			const label = noAuth ? "without auth" : "with auth";
			const dir = project(noAuth);
			const first = addFlow(dir, fulfil);
			expect(
				first.insertions
					.filter((x) => x.file === "CLAUDE.md")
					.map((x) => [x.lines, x.outcome]),
				label,
			).toEqual([[BULLET, "inserted"]]);
			expect(first.insertions[0]?.file, label).toBe("CLAUDE.md");
			const once = read(dir, "CLAUDE.md");
			expect(once, label).toContain(
				`${BULLET.join("\n")}\n<!-- psytogen:runtime -->\n`,
			);
			const second = addFlow(dir, { ...fulfil, name: "ship" });
			expect(
				second.insertions
					.filter((x) => x.file === "CLAUDE.md")
					.map((x) => x.outcome),
				label,
			).toEqual(["present"]);
			expect(read(dir, "CLAUDE.md"), label).toBe(once);
		}
	});

	test("no single <!-- psytogen:runtime --> in the briefing: the flows bullet is absent, the briefing unchanged", () => {
		const dir = project();
		const text = read(dir, "CLAUDE.md").replace(
			"<!-- psytogen:runtime -->\n",
			"",
		);
		writeFileSync(join(dir, "CLAUDE.md"), text);
		const result = addFlow(dir, fulfil);
		expect(result.written).toEqual([".env.example", ...TWENTY]);
		const i = "inserted";
		expect(result.insertions).toEqual(
			insertionsOf("fulfil", "protectedProcedure", ["absent", i]),
		);
		expect(read(dir, "CLAUDE.md")).toBe(text);
	});

	test("index.ts without its worker anchor: refused, naming the file and the marker, nothing written", () => {
		const dir = project();
		const index = "backend/src/wiring/server/index.ts";
		const text = read(dir, index).replace("\t// psytogen:worker\n", "");
		writeFileSync(join(dir, ...index.split("/")), text);
		const before = tree(dir);
		expect(() => addFlow(dir, fulfil)).toThrow(
			"add flow is refused, nothing written: backend/src/wiring/server/index.ts holds no single // psytogen:worker",
		);
		expect(tree(dir)).toEqual(before);
	});

	test("a project holding the five files and the flows bullet only: the same flow again writes the rest and registers it", () => {
		const dir = project();
		const five = Object.fromEntries(
			Object.entries(flowFiles("Order", "fulfil", true)).filter(
				([path]) =>
					!path.endsWith(".start.test.ts") &&
					path !== MODULE_FLOWS &&
					path !== FACTS_TEST &&
					path !== REGISTRATION &&
					path !== "backend/src/modules/Order/deps.ts" &&
					path !== "backend/src/modules/Order/services/make.ts" &&
					!ENTITY_FILES.includes(path),
			),
		);
		expect(writeTree(dir, five).written).toEqual(FIVE);
		expect(insertAtAnchor(join(dir, "CLAUDE.md"), "runtime", BULLET)).toBe(
			"inserted",
		);
		const result = addFlow(dir, fulfil);
		expect(result.written).toEqual([
			".env.example",
			...TWENTY.filter((path) => !FIVE.includes(path)),
		]);
		expect(result.skipped).toEqual([...FIVE, REGISTRATION].sort());
		expect(result.insertions).toEqual(
			insertionsOf("fulfil", "protectedProcedure", ["present", "inserted"]),
		);
		for (const [path, text] of Object.entries(fixtureTree(FIXTURE))) {
			expect(read(dir, path), path).toBe(text);
		}
	});

	test("a project holding every file but the module's flows.ts: the same flow again writes flows.ts and declares the flow, the rest present", () => {
		const dir = project();
		addFlow(dir, fulfil);
		rmSync(join(dir, ...MODULE_FLOWS.split("/")));
		const result = addFlow(dir, fulfil);
		expect(result.written).toEqual([MODULE_FLOWS]);
		expect(result.skipped).toEqual(AGAIN.filter((p) => p !== MODULE_FLOWS));
		expect(result.insertions).toEqual(
			insertionsOf(
				"fulfil",
				"protectedProcedure",
				[...Array(13).fill("present"), "inserted", "present"],
				true,
			),
		);
		expect(read(dir, MODULE_FLOWS)).toBe(read(FIXTURE, MODULE_FLOWS));
	});

	test("a project written before its journal held follow.ts (no follow lines, no entity reads, no signal): the same flow again writes follow.ts and inserts the follow's lines, skipping worker.ts, which keeps its earlier text", () => {
		const dir = project();
		addFlow(dir, fulfil);
		const follow = "backend/src/modules/Journal/follow.ts";
		rmSync(join(dir, ...follow.split("/")));
		const remove = (path: string, block: string) => {
			const text = read(dir, path);
			expect(text, path).toContain(block);
			writeFileSync(join(dir, ...path.split("/")), text.replace(block, ""));
		};
		const service = "backend/src/modules/Order/services/fulfilFollow.ts";
		rmSync(join(dir, ...service.split("/")));
		remove(ROUTER, `${followImportOf("fulfil")}\n`);
		remove(
			ROUTER,
			followBlockOf("fulfil", "protectedProcedure")
				.map((line) => `\t${line}\n`)
				.join(""),
		);
		remove(SURFACES, `${followDeclarationOf("fulfil").join("\n")}\n`);
		const worker = "backend/src/wiring/worker/worker.ts";
		writeFileSync(
			join(dir, ...worker.split("/")),
			"// the worker as written before\n",
		);
		for (const path of [...ENTITY_FILES, FACTS_TEST, SIGNAL]) {
			rmSync(join(dir, ...path.split("/")));
		}
		removeEntityLines(remove);
		const result = addFlow(dir, fulfil);
		expect(result.written).toEqual([
			follow,
			SIGNAL,
			"backend/src/modules/Order/entity.test.ts",
			FACTS_TEST,
			"backend/src/modules/Order/services/follow.ts",
			service,
			"backend/src/modules/Order/services/get.ts",
		]);
		expect(result.skipped).toContain(worker);
		const p = "present";
		const i = "inserted";
		expect(result.insertions.map((x) => x.outcome)).toEqual([
			p,
			...[p, p, p, p, p, p, p, p, p],
			...[i, p, i],
			...[p, i],
			p,
			...Array(13).fill(p),
			...[i, i, i, i, i, i, i],
			...[i, i, i],
			...[i, i, i],
			...[p, p],
			i,
			p,
			p,
		]);
		expect(read(dir, worker)).toBe("// the worker as written before\n");
		for (const path of ["CLAUDE.md", ROUTER, SURFACES]) {
			expect(read(dir, path), path).toBe(read(FIXTURE, path));
		}
	});

	test("a project with no entity.ts, no entity tests and no get or follow: the same flow again writes the three files and inserts the eight lines", () => {
		const dir = project();
		addFlow(dir, fulfil);
		for (const path of [...ENTITY_FILES, FACTS_TEST, SIGNAL]) {
			rmSync(join(dir, ...path.split("/")));
		}
		const remove = (path: string, block: string) => {
			const text = read(dir, path);
			expect(text, path).toContain(block);
			writeFileSync(join(dir, ...path.split("/")), text.replace(block, ""));
		};
		removeEntityLines(remove);
		const result = addFlow(dir, fulfil);
		expect(result.written).toEqual([
			SIGNAL,
			"backend/src/modules/Order/entity.test.ts",
			FACTS_TEST,
			"backend/src/modules/Order/services/follow.ts",
			"backend/src/modules/Order/services/get.ts",
		]);
		expect(result.insertions.map((x) => x.outcome)).toEqual([
			...Array(29).fill("present"),
			...Array(13).fill("inserted"),
			...["present", "present", "inserted", "present", "present"],
		]);
		for (const [path, text] of Object.entries(fixtureTree(FIXTURE))) {
			expect(read(dir, path), path).toBe(text);
		}
	});

	test("a project whose start and signal take { input } alone, its signal keyless and protectedProcedure: the same flow again is not refused, writes no second start or signal, and inserts nothing", () => {
		const dir = project();
		addFlow(dir, fulfil);
		const swap = (path: string, from: string, to: string) => {
			const text = read(dir, path);
			expect(text, path).toContain(from);
			writeFileSync(join(dir, ...path.split("/")), text.replace(from, to));
		};
		swap(
			ROUTER,
			"\t\t.mutation(serve(orderFulfilStart)),\n",
			"\t\t.mutation(({ input }) => start(fulfilFlow, input)),\n",
		);
		writeFileSync(join(dir, ...ROUTER.split("/")), keyless(read(dir, ROUTER)));
		swap(
			ROUTER,
			"\t\t.mutation((call) => signal(fulfilFlow, call)),\n",
			"\t\t.mutation(({ input }) => signal(fulfilFlow, input)),\n",
		);
		swap(
			ROUTER,
			"\tfulfilSignal: publicProcedure\n",
			"\tfulfilSignal: protectedProcedure\n",
		);
		swap(ROUTER, "\tpublicProcedure,\n", "");
		const before = tree(dir);
		const result = addFlow(dir, fulfil);
		expect(result.written).toEqual([]);
		const outcomes = result.insertions.map((x) => [x.lines[0], x.outcome]);
		expect(outcomes.filter(([, outcome]) => outcome !== "present")).toEqual([]);
		expect(read(dir, ROUTER)).toBe(before[ROUTER]);
		expect(read(dir, "CLAUDE.md")).toBe(read(FIXTURE, "CLAUDE.md"));
	});

	test("a project written earlier (its signal protectedProcedure in the call form, no worker.test.ts): the same flow again is not refused, writes no second signal and no publicProcedure import, and writes worker.test.ts alone", () => {
		const dir = project();
		addFlow(dir, fulfil);
		const swap = (path: string, from: string, to: string) => {
			const text = read(dir, path);
			expect(text, path).toContain(from);
			writeFileSync(join(dir, ...path.split("/")), text.replace(from, to));
		};
		writeFileSync(join(dir, ...ROUTER.split("/")), keyless(read(dir, ROUTER)));
		swap(
			ROUTER,
			"\tfulfilSignal: publicProcedure\n",
			"\tfulfilSignal: protectedProcedure\n",
		);
		swap(ROUTER, "\tpublicProcedure,\n", "");
		const test = "backend/src/wiring/worker/worker.test.ts";
		rmSync(join(dir, ...test.split("/")));
		const before = tree(dir);
		const result = addFlow(dir, fulfil);
		expect(result.written).toEqual([test]);
		expect(result.insertions.every((x) => x.outcome === "present")).toBe(true);
		expect(result.insertions.at(-3)).toMatchObject({
			lines: ["publicProcedure,"],
			outcome: "present",
		});
		expect(read(dir, ROUTER)).toBe(before[ROUTER]);
		expect(read(dir, SURFACES)).toBe(before[SURFACES]);
	});

	test("a project whose start takes { id }: the same flow again is not refused and writes no second start", () => {
		const dir = project();
		addFlow(dir, fulfil);
		const swap = (path: string, from: string, to: string) => {
			const text = read(dir, path);
			expect(text, path).toContain(from);
			writeFileSync(join(dir, ...path.split("/")), text.replace(from, to));
		};
		const indented = (block: string[]) =>
			block.map((line) => `\t${line}\n`).join("");
		swap(
			ROUTER,
			indented(startBlockOf("fulfil", "protectedProcedure")),
			indented(earlierStartBlockOf("fulfil", "protectedProcedure")),
		);
		const before = tree(dir);
		const result = addFlow(dir, fulfil);
		expect(result.written).toEqual([]);
		expect(result.skipped).toEqual(AGAIN);
		const outcomes = result.insertions.map((x) => [x.lines[0], x.outcome]);
		expect(outcomes.filter(([, outcome]) => outcome !== "present")).toEqual([]);
		expect(result.insertions[11]).toMatchObject({
			lines: startBlockOf("fulfil", "protectedProcedure"),
			outcome: "present",
		});
		expect(result.insertions[13]?.lines).toEqual(declarationOf("fulfil"));
		const routerLines = read(dir, ROUTER).split("\n");
		expect(
			routerLines.filter((line) => line.startsWith("\tfulfilStart:")),
		).toHaveLength(1);
		expect(read(dir, ROUTER)).toBe(before[ROUTER]);
		expect(read(dir, SURFACES)).toBe(before[SURFACES]);
		expect(read(dir, "CLAUDE.md")).toBe(read(FIXTURE, "CLAUDE.md"));
	});

	test("a project with no signal.ts and no signal lines: the same flow again writes signal.ts and inserts the four, and the list's three after them", () => {
		const dir = project();
		addFlow(dir, fulfil);
		rmSync(join(dir, ...SIGNAL.split("/")));
		const remove = (path: string, block: string) => {
			const text = read(dir, path);
			expect(text, path).toContain(block);
			writeFileSync(join(dir, ...path.split("/")), text.replace(block, ""));
		};
		removeSignal(remove);
		const result = addFlow(dir, fulfil);
		expect(result.written).toEqual([SIGNAL]);
		expect(result.insertions.map((x) => x.outcome)).toEqual([
			...Array(37).fill("present"),
			...Array(6).fill("inserted"),
			...["present", "present", "inserted", "present", "present"],
		]);
		for (const [path, text] of Object.entries(fixtureTree(FIXTURE))) {
			expect(read(dir, path), path).toBe(text);
		}
	});

	test("the module's flows.ts is the flow set's skeleton with the declaration at its anchor", () => {
		const dir = project();
		addFlow(dir, fulfil);
		const skeleton = readTemplates(templateDirectory("flow"))[
			"module/flows.ts"
		] as string;
		expect(read(dir, MODULE_FLOWS)).toBe(
			skeleton.replace(
				"// psytogen:flow-declarations\n",
				'export const fulfilFlow = defineFlow({\n\tname: "Order.fulfil",\n\tmodule: "Order",\n});\n// psytogen:flow-declarations\n',
			),
		);
		expect(read(dir, `${FLOWS}/fulfil.ts`)).toContain(
			'export const NAME = "Order.fulfil";\n',
		);
		expect(read(dir, `${FLOWS}/fulfil.ts`)).not.toContain("const MODULE");
		expect(read(dir, `${FLOWS}/fulfil.ts`)).not.toContain("const FLOW");
	});
});

describe("addFlow: the module's samples, which the flow's tests read", () => {
	const SAMPLES = samplesOf("Order");

	test("a module holding no samples.ts: the flow writes it as add entity writes it, listed as written beside the thirty-six", () => {
		const dir = project();
		rmSync(join(dir, ...SAMPLES.split("/")));
		const result = addFlow(dir, fulfil);
		expect(result.written).toEqual([".env.example", ...TWENTY, SAMPLES].sort());
		expect(read(dir, SAMPLES)).toBe(samplesFile("Order")[SAMPLES]);
	});

	test("a module whose samples.ts was rewritten by hand: the flow leaves it byte for byte, listed neither written nor skipped", () => {
		const dir = project();
		const changed = `${read(dir, SAMPLES)}// changed by hand\n`;
		writeFileSync(join(dir, ...SAMPLES.split("/")), changed);
		const result = addFlow(dir, fulfil);
		expect(read(dir, SAMPLES)).toBe(changed);
		expect(result.written).not.toContain(SAMPLES);
		expect(result.skipped).not.toContain(SAMPLES);
		expect(Object.hasOwn(result, "byHand")).toBe(false);
	});

	test("the flow's first step runs the service make; create, which begins the flow, sends the samples' create: it imports sampleCreate and states no command of its own; a samples.ts that exports no sampleCreate gets one line with the services' files, written on the module's first flow, never again; one that re-exports from another file gets none", () => {
		const dir = project();
		addFlow(dir, fulfil);
		const body = read(dir, `${FLOWS}/fulfil.ts`);
		expect(body).toContain('import { make } from "../services/make.ts";\n');
		expect(body).toContain("inStep(make, { id: input.id }, roleOf),\n");
		expect(body).toContain(
			'import { roleOf } from "../../Auth/repository.ts";\n',
		);
		const start = read(
			dir,
			"backend/src/modules/Order/services/fulfilStart.ts",
		);
		expect(start).toContain('import { sampleCreate } from "../samples.ts";\n');
		expect(start).toContain(
			"try: () => decide(record.state, sampleCreate(id, caller.user?.id)),\n",
		);
		expect(start).not.toContain('type: "create"');

		const renamed = project();
		const without = read(renamed, SAMPLES).replaceAll(
			"sampleCreate",
			"sampleOpen",
		);
		writeFileSync(join(renamed, ...SAMPLES.split("/")), without);
		expect(addFlow(renamed, fulfil).byHand).toEqual([
			`by hand: backend/src/modules/Order/services/make.ts, the service ${FLOWS}/fulfil.ts's first step runs, and backend/src/modules/Order/services/fulfilStart.ts, which begins the flow, send the create ${SAMPLES} exports as sampleCreate, and that file exports none: export it there, or rewrite them for the command the flow is to send; pnpm typecheck fails until then`,
		]);
		expect(Object.hasOwn(addFlow(renamed, fulfil), "byHand")).toBe(false);
		expect(
			Object.hasOwn(addFlow(renamed, { ...fulfil, name: "ship" }), "byHand"),
		).toBe(false);

		for (const reexport of [
			'export * from "./creates.ts";',
			'export { sampleCreate } from "./creates.ts";',
		]) {
			const elsewhere = project();
			writeFileSync(
				join(elsewhere, ...SAMPLES.split("/")),
				`${without}${reexport}\n`,
			);
			expect(
				[reexport, Object.hasOwn(addFlow(elsewhere, fulfil), "byHand")],
				reexport,
			).toEqual([reexport, false]);
		}
	});
});

describe("addFlow: the dependencies written", () => {
	const withDependencies = (dir: string, extra: Record<string, string>) => {
		const path = join(dir, "backend", "package.json");
		const json = JSON.parse(readFileSync(path, "utf8"));
		const {
			effect: _effect,
			"@psytogen/flow": _flow,
			"@psytogen/runtime": _runtime,
			...rest
		} = json.dependencies;
		json.dependencies = { ...rest, ...extra };
		writeFileSync(path, `${JSON.stringify(json, null, "\t")}\n`);
	};

	test("absent when backend/package.json lists effect, @psytogen/flow and @psytogen/runtime", () => {
		const dir = project();
		withDependencies(dir, {
			effect: "4.0.5",
			"@psytogen/flow": SPEC,
			"@psytogen/runtime": RUNTIME,
		});
		const path = join(dir, "backend", "package.json");
		const before = readFileSync(path, "utf8");
		expect("dependencies" in addFlow(dir, fulfil)).toBe(false);
		expect(readFileSync(path, "utf8")).toBe(before);
	});

	test("while it lists one of effect and @psytogen/flow, the other is written and the one listed is left at its version", () => {
		for (const [extra, written] of [
			[
				{ effect: "4.0.0", "@psytogen/runtime": RUNTIME },
				[`@psytogen/flow@${SPEC}`],
			],
			[
				{ "@psytogen/flow": "0.0.1", "@psytogen/runtime": RUNTIME },
				["effect@4.0.5"],
			],
		] as const) {
			const dir = project();
			withDependencies(dir, extra);
			expect(addFlow(dir, fulfil).dependencies, JSON.stringify(extra)).toEqual(
				written,
			);
			const json = JSON.parse(
				readFileSync(join(dir, "backend", "package.json"), "utf8"),
			);
			expect(json.dependencies, JSON.stringify(extra)).toMatchObject(extra);
		}
	});

	test("writes the spec it is given, the dependencies in code-unit order, as pnpm add writes them", () => {
		const dir = project();
		withDependencies(dir, {});
		expect(addFlow(dir, { ...fulfil, flow: "0.1.0" }).dependencies).toEqual([
			"effect@4.0.5",
			"@psytogen/flow@0.1.0",
			`@psytogen/runtime@${RUNTIME}`,
		]);
		const json = JSON.parse(
			readFileSync(join(dir, "backend", "package.json"), "utf8"),
		);
		expect(json.dependencies["@psytogen/flow"]).toBe("0.1.0");
		expect(json.dependencies.effect).toBe("4.0.5");
		const names = Object.keys(json.dependencies);
		expect(names).toEqual([...names].sort());
	});

	test("a backend/package.json kept in CRLF is written back in CRLF on every line, as an LF one in LF", () => {
		const lf = project();
		const crlf = project();
		const path = (dir: string) => join(dir, "backend", "package.json");
		const text = readFileSync(path(crlf), "utf8").split("\n").join("\r\n");
		writeFileSync(path(crlf), text);
		addFlow(lf, fulfil);
		addFlow(crlf, fulfil);
		const written = readFileSync(path(lf), "utf8");
		expect(written).toContain(`"${FLOW_PACKAGE}"`);
		expect(written).not.toContain("\r");
		expect(readFileSync(path(crlf), "utf8")).toBe(
			written.split("\n").join("\r\n"),
		);
	});

	test("EFFECT_VERSION is @psytogen/flow's own pin and @psytogen/runtime's, FLOW_PACKAGE and RUNTIME_PACKAGE their names", () => {
		const flow = JSON.parse(
			readFileSync(
				join(import.meta.dirname, "..", "..", "flow", "package.json"),
				"utf8",
			),
		);
		expect(EFFECT_VERSION).toBe(flow.dependencies.effect);
		expect(FLOW_PACKAGE).toBe(flow.name);
		const runtime = JSON.parse(
			readFileSync(
				join(import.meta.dirname, "..", "..", "runtime", "package.json"),
				"utf8",
			),
		);
		expect(RUNTIME_PACKAGE).toBe(runtime.name);
		expect(runtime.dependencies.effect).toBe(EFFECT_VERSION);
	});
});

describe("addFlow: the module's deps.ts", () => {
	const DEPS = "backend/src/modules/Order/deps.ts";

	test("a deps.ts holding one of its anchors other than once is refused by the anchor rule's line, naming each and where it stands, nothing written", () => {
		const dir = project();
		addFlow(dir, fulfil);
		const text = read(dir, DEPS);
		expect(text).toContain("\t// psytogen:deps\n");
		expect(text).toContain("// psytogen:deps-imports\n");
		writeFileSync(
			join(dir, ...DEPS.split("/")),
			text
				.replace("\t// psytogen:deps\n", "")
				.replace(
					"// psytogen:deps-imports\n",
					"// psytogen:deps-imports\n// psytogen:deps-imports\n",
				),
		);
		const before = tree(dir);
		expect(() => addFlow(dir, { ...fulfil, name: "ship" })).toThrow(
			`add flow is refused, nothing written: ${DEPS} holds no single // psytogen:deps-imports (a line of its own, after the imports); ${DEPS} holds no single // psytogen:deps (a line of its own, last in interface Deps)`,
		);
		expect(tree(dir)).toEqual(before);
	});
});

describe("addFlow: refusals, before anything is written", () => {
	const refused: [string, (dir: string) => void, string][] = [
		[
			"a refused module name",
			(dir) => addFlow(dir, { ...fulfil, module: "order" }),
			'the module name "order" must start with an upper-case letter',
		],
		[
			"a flow name not matching the pattern",
			(dir) => addFlow(dir, { ...fulfil, name: "Fulfil" }),
			'the flow name "Fulfil" must start with a lower-case letter and hold only letters and digits',
		],
		[
			"a flow name of 27 characters, where no formatter runs",
			(dir) => addFlow(dir, { ...fulfil, name: `f${"x".repeat(26)}` }),
			`the flow name "f${"x".repeat(26)}" is longer than 26 characters: its follow procedure "f${"x".repeat(26)}Follow" would pass the surface name's 32; run pnpm install first and the name is taken`,
		],
		[
			"a module name of 17 characters, where no formatter runs",
			(dir) => addFlow(dir, { ...fulfil, module: `O${"x".repeat(16)}` }),
			`the module name "O${"x".repeat(16)}" is longer than 16 characters: its entity's decide.ts would pass the project's 80 columns, which its lint refuses; run pnpm install first and the name is taken`,
		],
		[
			"surfaces.ts declaring fulfilStartSurface in an older form, a binding line, with no flows/fulfil.ts",
			(dir) => addFlow(dir, fulfil),
			`the flow name "fulfil" is refused: ${SURFACES} already holds fulfilStartSurface, and there is no flows/fulfil.ts; add flow did not write it`,
		],
		[
			"the router holding a fulfilStart key with no flows/fulfil.ts",
			(dir) => addFlow(dir, fulfil),
			`the flow name "fulfil" is refused: ${ROUTER} already holds fulfilStart, and there is no flows/fulfil.ts; add flow did not write it`,
		],
		[
			"surfaces.ts declaring fulfilFollowSurface in an older form, a binding line, with no flows/fulfil.ts",
			(dir) => addFlow(dir, fulfil),
			`the flow name "fulfil" is refused: ${SURFACES} already holds fulfilFollowSurface, and there is no flows/fulfil.ts; add flow did not write it`,
		],
		[
			"the router holding a fulfilFollow key with no flows/fulfil.ts",
			(dir) => addFlow(dir, fulfil),
			`the flow name "fulfil" is refused: ${ROUTER} already holds fulfilFollow, and there is no flows/fulfil.ts; add flow did not write it`,
		],
		[
			"surfaces.ts declaring fulfilSignalSurface in an older form, a binding line, with no flows/fulfil.ts",
			(dir) => addFlow(dir, fulfil),
			`the flow name "fulfil" is refused: ${SURFACES} already holds fulfilSignalSurface, and there is no flows/fulfil.ts; add flow did not write it`,
		],
		[
			"the router holding a fulfilSignal key with no flows/fulfil.ts",
			(dir) => addFlow(dir, fulfil),
			`the flow name "fulfil" is refused: ${ROUTER} already holds fulfilSignal, and there is no flows/fulfil.ts; add flow did not write it`,
		],
		[
			'surfaces.ts declaring getSurface in an older form, binding: "trpc"',
			(dir) => addFlow(dir, fulfil),
			`the flow "Order.fulfil" is refused: ${SURFACES} declares getSurface stating binding, which the map reads from the code and no declaration states: remove that line from the declaration by hand`,
		],
		[
			"surfaces.ts declaring followSurface in an older form, a binding line",
			(dir) => addFlow(dir, fulfil),
			`the flow "Order.fulfil" is refused: ${SURFACES} declares followSurface stating binding, which the map reads from the code and no declaration states: remove that line from the declaration by hand`,
		],
		[
			"surfaces.ts declaring followSurface with writes: [], as written with an empty writes",
			(dir) => addFlow(dir, fulfil),
			`the flow "Order.fulfil" is refused: ${SURFACES} declares followSurface stating writes, which the map reads from the code and no declaration states: remove that line from the declaration by hand`,
		],
		[
			'surfaces.ts declaring followSurface with reads: ["Order"], a field read from its handler',
			(dir) => addFlow(dir, fulfil),
			`the flow "Order.fulfil" is refused: ${SURFACES} declares followSurface stating reads, which the map reads from the code and no declaration states: remove that line from the declaration by hand`,
		],
		[
			"flows.ts declaring fulfilFlow with no flows/fulfil.ts",
			(dir) => addFlow(dir, fulfil),
			`the flow name "fulfil" is refused: ${MODULE_FLOWS} already holds fulfilFlow, and there is no flows/fulfil.ts; add flow did not write it`,
		],
		[
			"no backend/psytogen.ts",
			(dir) => addFlow(dir, fulfil),
			"add flow needs backend/psytogen.ts under the root, as psytogen new writes it",
		],
		[
			"a module not added",
			(dir) => addFlow(dir, { ...fulfil, module: "Invoice" }),
			'the module "Invoice" is not in this project: no backend/src/modules/Invoice/module.ts (add it with psytogen add module Invoice)',
		],
	];
	const plants: Record<string, (dir: string) => void> = {
		"surfaces.ts declaring fulfilStartSurface in an older form, a binding line, with no flows/fulfil.ts":
			(dir) =>
				writeFileSync(
					join(dir, ...SURFACES.split("/")),
					[
						'import { defineSurface } from "@psytogen/mapper/declare";',
						"",
						...olderForm(declarationOf("fulfil")),
						"// psytogen:surfaces",
						"",
					].join("\n"),
				),
		"surfaces.ts declaring fulfilFollowSurface in an older form, a binding line, with no flows/fulfil.ts":
			(dir) =>
				writeFileSync(
					join(dir, ...SURFACES.split("/")),
					[
						'import { defineSurface } from "@psytogen/mapper/declare";',
						"",
						...olderForm(followDeclarationOf("fulfil")),
						"// psytogen:surfaces",
						"",
					].join("\n"),
				),
		"the router holding a fulfilFollow key with no flows/fulfil.ts": (dir) => {
			const path = join(dir, ...ROUTER.split("/"));
			writeFileSync(
				path,
				readFileSync(path, "utf8").replace(
					"\t// psytogen:procedures",
					"\tfulfilFollow: router({}),\n\t// psytogen:procedures",
				),
			);
		},
		"surfaces.ts declaring fulfilSignalSurface in an older form, a binding line, with no flows/fulfil.ts":
			(dir) =>
				writeFileSync(
					join(dir, ...SURFACES.split("/")),
					[
						'import { defineSurface } from "@psytogen/mapper/declare";',
						"",
						...olderForm(signalDeclarationOf("fulfil")),
						"// psytogen:surfaces",
						"",
					].join("\n"),
				),
		"the router holding a fulfilSignal key with no flows/fulfil.ts": (dir) => {
			const path = join(dir, ...ROUTER.split("/"));
			writeFileSync(
				path,
				readFileSync(path, "utf8").replace(
					"\t// psytogen:procedures",
					"\tfulfilSignal: router({}),\n\t// psytogen:procedures",
				),
			);
		},
		'surfaces.ts declaring getSurface in an older form, binding: "trpc"': (
			dir,
		) =>
			writeFileSync(
				join(dir, ...SURFACES.split("/")),
				[
					'import { defineSurface } from "@psytogen/mapper/declare";',
					"",
					...olderForm(getDeclarationOf()),
					"// psytogen:surfaces",
					"",
				].join("\n"),
			),
		"surfaces.ts declaring followSurface in an older form, a binding line": (
			dir,
		) =>
			writeFileSync(
				join(dir, ...SURFACES.split("/")),
				[
					'import { defineSurface } from "@psytogen/mapper/declare";',
					"",
					...olderForm(entityFollowDeclarationOf()),
					"// psytogen:surfaces",
					"",
				].join("\n"),
			),
		"surfaces.ts declaring followSurface with writes: [], as written with an empty writes":
			(dir) =>
				writeFileSync(
					join(dir, ...SURFACES.split("/")),
					[
						'import { defineSurface } from "@psytogen/mapper/declare";',
						"",
						...entityFollowDeclarationOf().slice(0, 3),
						"\twrites: [],",
						...entityFollowDeclarationOf().slice(3),
						"// psytogen:surfaces",
						"",
					].join("\n"),
				),
		'surfaces.ts declaring followSurface with reads: ["Order"], a field read from its handler':
			(dir) =>
				writeFileSync(
					join(dir, ...SURFACES.split("/")),
					[
						'import { defineSurface } from "@psytogen/mapper/declare";',
						"",
						...entityFollowDeclarationOf().slice(0, 3),
						'\treads: ["Order"],',
						...entityFollowDeclarationOf().slice(3),
						"// psytogen:surfaces",
						"",
					].join("\n"),
				),
		"flows.ts declaring fulfilFlow with no flows/fulfil.ts": (dir) =>
			writeFileSync(
				join(dir, ...MODULE_FLOWS.split("/")),
				[
					'import { defineFlow } from "@psytogen/mapper/declare";',
					"",
					"export const fulfilFlow = defineFlow({",
					'\tname: "Order.fulfilment",',
					'\tmodule: "Order",',
					"});",
					"// psytogen:flow-declarations",
					"",
				].join("\n"),
			),
		"the router holding a fulfilStart key with no flows/fulfil.ts": (dir) => {
			const path = join(dir, ...ROUTER.split("/"));
			writeFileSync(
				path,
				readFileSync(path, "utf8").replace(
					"\t// psytogen:procedures",
					"\tfulfilStart: router({}),\n\t// psytogen:procedures",
				),
			);
		},
	};

	for (const [label, act, says] of refused) {
		test(`${label}: refused, the tree unchanged`, () => {
			const dir = project();
			if (label === "no backend/psytogen.ts") {
				rmSync(join(dir, "backend", "psytogen.ts"));
			}
			plants[label]?.(dir);
			const before = tree(dir);
			expect(() => act(dir)).toThrow(says);
			expect(tree(dir)).toEqual(before);
		});
	}

	test("a flow's alias taken in its module's registration by another file's import is refused, the tree unchanged: the flow Rebuild.totals after the read model Rebuild.totals, kept snapshot (rebuildTotals); Order.shipX after OrderShip.x is written, each alias in its own module's registration", () => {
		const dir = project();
		addModule(dir, { name: "OrderShip" });
		addEntity(dir, { name: "OrderShip" });
		addFlow(dir, {
			module: "OrderShip",
			name: "x",
			flow: SPEC,
			runtime: RUNTIME,
		});
		addFlow(dir, { ...fulfil, name: "shipX" });
		expect(
			read(dir, "backend/src/modules/OrderShip/registration.ts"),
		).toContain("\t\torderShipX(deps),\n");
		expect(read(dir, REGISTRATION)).toContain("\t\torderShipX(deps),\n");
		addModule(dir, { name: "Rebuild" });
		addEntity(dir, { name: "Rebuild" });
		addReadModel(dir, {
			module: "Rebuild",
			name: "totals",
			from: "Rebuild",
			kept: ["snapshot"],
			now: new Date("2026-11-04T12:00:00Z"),
		});
		const before = tree(dir);
		expect(() =>
			addFlow(dir, {
				module: "Rebuild",
				name: "totals",
				flow: SPEC,
				runtime: RUNTIME,
			}),
		).toThrow(
			new Error(
				'the flow "Rebuild.totals" is refused: its alias "rebuildTotals" in backend/src/modules/Rebuild/registration.ts is taken by ./readModels/totals.ts; rename the flow',
			),
		);
		expect(tree(dir)).toEqual(before);
		expect(
			existsSync(join(dir, "backend/src/modules/Rebuild/flows/totals.ts")),
		).toBe(false);
	});

	test("an `order_<flow>StartTool`, `order_<flow>FollowTool` or `order_<flow>SignalTool` in the MCP server's surfaces.ts refuses the flow, nothing written", () => {
		const MCP_SURFACES = "backend/src/wiring/mcp/surfaces.ts";
		for (const procedure of ["fulfilStart", "fulfilFollow", "fulfilSignal"]) {
			const dir = project();
			mkdirSync(join(dir, "backend/src/wiring/mcp"), { recursive: true });
			writeFileSync(
				join(dir, ...MCP_SURFACES.split("/")),
				[
					'import { defineSurface } from "@psytogen/mapper/declare";',
					"",
					`export const order_${procedure}Tool = defineSurface({`,
					`\tname: "order_${procedure}",`,
					'\tmodule: "Mcp",',
					"});",
					"// psytogen:surfaces",
					"",
				].join("\n"),
			);
			const before = tree(dir);
			expect(() => addFlow(dir, fulfil), procedure).toThrow(
				new Error(
					`the flow name "fulfil" is refused: ${MCP_SURFACES} declares order_${procedure}Tool, an MCP tool of that name`,
				),
			);
			expect(tree(dir), procedure).toEqual(before);
		}
	});

	test("a tool of its own module's `<flow>Start` name added after the flow, offering a service of that name: add flow again writes nothing", () => {
		const dir = project();
		addFlow(dir, fulfil);
		addSurface(dir, {
			module: "Order",
			name: "fulfilStart",
			binding: "mcp",
		});
		expect(read(dir, "backend/src/wiring/mcp/surfaces.ts")).toContain(
			"export const order_fulfilStartTool = defineSurface({",
		);
		expect(read(dir, SURFACES)).toContain(
			"export const fulfilStartSurface = defineSurface({",
		);
		const before = tree(dir);
		const again = addFlow(dir, fulfil);
		expect(again.written).toEqual([]);
		expect(tree(dir)).toEqual(before);
	});

	test("a flow name of 26 characters is accepted, its follow procedure's name 32", () => {
		const dir = project();
		const name = `f${"x".repeat(25)}`;
		const result = addFlow(dir, { ...fulfil, name });
		expect(result.written).toContain(`${FLOWS}/${name}.ts`);
		expect(read(dir, ROUTER)).toContain(
			`\t${name}Follow: protectedProcedure\n`,
		);
		expect(`${name}Follow`).toHaveLength(32);
	});

	test('flowNameProblem: the surface rule less "Follow", naming a flow; lifted where the formatter runs', () => {
		expect(flowNameProblem("fulfil")).toBeUndefined();
		expect(flowNameProblem("x".repeat(26))).toBeUndefined();
		expect(flowNameProblem("x".repeat(27))).toBe(
			`the flow name "${"x".repeat(27)}" is longer than 26 characters: its follow procedure "${"x".repeat(27)}Follow" would pass the surface name's 32; run pnpm install first and the name is taken`,
		);
		expect(
			flowNameProblem("x".repeat(40), { formatted: true }),
		).toBeUndefined();
		expect(flowNameProblem("ship-it")).toBe(
			'the flow name "ship-it" must start with a lower-case letter and hold only letters and digits',
		);
		expect(flowNameProblem("ship-it", { formatted: true })).toBe(
			'the flow name "ship-it" must start with a lower-case letter and hold only letters and digits',
		);
	});

	test("formatted: a flow of 40 characters added to a module of 25, its start, follow and signal in the router", () => {
		const dir = project();
		const module = "AVeryLongModuleNameIndeed";
		addModule(dir, { name: module, formatted: true });
		addEntity(dir, { name: module, formatted: true });
		const name = `f${"x".repeat(39)}`;
		const result = addFlow(dir, {
			module,
			name,
			flow: SPEC,
			runtime: RUNTIME,
			formatted: true,
		});
		expect(result.written).toContain(
			`backend/src/modules/${module}/flows/${name}.ts`,
		);
		const router = read(dir, `backend/src/modules/${module}/router.ts`);
		for (const procedure of ["Start", "Follow", "Signal"]) {
			expect(router).toContain(`\t${name}${procedure}: `);
		}
	});
});

describe("addFlow: the module registers with the journal", () => {
	test("the module's registration is inserted into by its first flow and its second; the composition holds the module's two lines once; index.ts opens the store and the first flow adds the worker", () => {
		const dir = project();
		addFlow(dir, fulfil);
		addFlow(dir, {
			module: "Order",
			name: "ship",
			flow: SPEC,
			runtime: RUNTIME,
		});
		const registration = read(dir, "backend/src/modules/Order/registration.ts");
		expect(registration).toContain(
			'import type { Rebuild, Registration } from "@psytogen/runtime";\nimport { deps } from "./deps.ts";\nimport * as facts from "./facts.ts";\nimport { definition as orderFulfil } from "./flows/fulfil.ts";\nimport { definition as orderShip } from "./flows/ship.ts";\n// psytogen:registration-imports\n',
		);
		expect(registration).toContain(
			"\tflows: [\n\t\torderFulfil(deps),\n\t\torderShip(deps),\n\t\t// psytogen:flows\n\t],\n",
		);
		expect(
			read(dir, "backend/src/wiring/worker/registrations.ts")
				.split("\n")
				.filter((line) => line.includes("orderRegistration")),
		).toEqual([
			'import { registration as orderRegistration } from "../../modules/Order/registration.ts";',
			"\torderRegistration,",
		]);
		const index = read(dir, "backend/src/wiring/server/index.ts");
		expect(index).toContain(
			'import { mountWorker } from "../worker/worker.ts";\n',
		);
		expect(index).toContain("\t\tworker: mountWorker,\n");
		expect(read(dir, "backend/src/wiring/server/app.ts")).not.toContain(
			"mountWorker",
		);
	});

	test("the journal's files import no module: no file written into Journal, by a flow and a stored read model, imports a module's file", () => {
		const dir = project();
		addFlow(dir, fulfil);
		addReadModel(dir, {
			module: "Order",
			name: "totals",
			from: "Order",
			kept: ["inline"],
			now: new Date("2026-11-04T12:00:00Z"),
		});
		const journal = "backend/src/modules/Journal";
		const files = readdirSync(join(dir, journal)).filter((name) =>
			name.endsWith(".ts"),
		);
		expect(files).toContain("rebuild.ts");
		for (const name of files) {
			expect(read(dir, `${journal}/${name}`), name).not.toMatch(
				/from "\.\.\/[A-Z][A-Za-z0-9]*\//,
			);
		}
	});

	test("a flow of a listed read model's name is refused, nothing written, the read model's list holding the name of the flow's: the flow Project.totals after the read model Project.totals", () => {
		const dir = project();
		addModule(dir, { name: "Project" });
		addEntity(dir, { name: "Project" });
		addFlow(dir, fulfil);
		addReadModel(dir, {
			module: "Project",
			name: "totals",
			from: "Project",
			kept: ["inline"],
			now: new Date("2026-11-04T12:00:00Z"),
		});
		const before = tree(dir);
		expect(() =>
			addFlow(dir, {
				module: "Project",
				name: "totals",
				flow: SPEC,
				runtime: RUNTIME,
			}),
		).toThrow(
			'the flow name "totals" is refused: backend/src/modules/Project/surfaces.ts already holds totalsListSurface, and there is no flows/totals.ts; add flow did not write it',
		);
		expect(tree(dir)).toEqual(before);
	});
});

describe("addFlow: the agents' module", () => {
	test("add flow Agent.x after add agent is refused, naming add agent-type and a module of its own, writing nothing; a module Agent that add module wrote, and add agent did not, takes a flow", () => {
		const dir = project();
		addFlow(dir, fulfil);
		addAgent(dir, { now: new Date("2026-11-04T12:00:00Z") });
		const before = tree(dir);
		expect(() =>
			addFlow(dir, {
				module: "Agent",
				name: "x",
				flow: SPEC,
				runtime: RUNTIME,
			}),
		).toThrow(
			'the flow "Agent.x" is refused: the module Agent holds the agents\' configurations (add agent wrote it), and its decide takes no create; an agent type goes in a module of its own, by psytogen add agent-type <Module>.<name>',
		);
		expect(tree(dir)).toEqual(before);
		const own = project();
		addModule(own, { name: "Agent" });
		addEntity(own, { name: "Agent" });
		expect(
			addFlow(own, { module: "Agent", name: "x", flow: SPEC, runtime: RUNTIME })
				.written,
		).toContain("backend/src/modules/Agent/flows/x.ts");
	});
});

describe("addFlow: each piece found by its key", () => {
	const ship = { ...fulfil, name: "ship" };
	const edit = (dir: string, path: string, from: string, to: string) => {
		const text = read(dir, path);
		expect(text, path).toContain(from);
		writeFileSync(join(dir, ...path.split("/")), text.replace(from, to));
	};
	const count = (text: string, key: string) =>
		text.split("\n").filter((line) => line.trim().startsWith(key)).length;

	test("a comment appended to the router's get line; add flow Order.ship is not refused, the comment stays and the router holds one get", () => {
		const dir = project();
		addFlow(dir, fulfil);
		const line = `\t${getBlockOf("protectedProcedure")[0]}`;
		edit(dir, ROUTER, `${line}\n`, `${line} // mine\n`);
		const result = addFlow(dir, ship);
		expect(result.written).toContain(`${FLOWS}/ship.ts`);
		const router = read(dir, ROUTER);
		expect(router).toContain(`${line} // mine\n`);
		expect(count(router, "get:")).toBe(1);
		expect(count(router, "follow:")).toBe(1);
		expect(count(router, "shipStart:")).toBe(1);
	});

	test("a session check written inside fulfilStart; add flow Order.fulfil writes nothing and the check stays", () => {
		const dir = project();
		addFlow(dir, fulfil);
		edit(
			dir,
			ROUTER,
			"\t.mutation(serve(orderFulfilStart)),\n",
			'\t.mutation((call) => {\n\t\tif (!call.ctx.session) throw new Error("no");\n\t\treturn serve(orderFulfilStart)(call);\n\t}),\n',
		);
		const before = tree(dir);
		const again = addFlow(dir, fulfil);
		expect(again.written).toEqual([]);
		expect(again.insertions.every((x) => x.outcome === "present")).toBe(true);
		expect(tree(dir)).toEqual(before);
	});

	test("a router holding shipStart with no flows/ship.ts is refused naming the key and the missing file, the tree unchanged", () => {
		const dir = project();
		addFlow(dir, fulfil);
		edit(
			dir,
			ROUTER,
			"\t// psytogen:procedures",
			"\tshipStart: router({}),\n\t// psytogen:procedures",
		);
		const before = tree(dir);
		expect(() => addFlow(dir, ship)).toThrow(
			new Error(
				`the flow name "ship" is refused: ${ROUTER} already holds shipStart, and there is no flows/ship.ts; add flow did not write it`,
			),
		);
		expect(tree(dir)).toEqual(before);
	});

	test("the module's get and follow are never a conflict: written by hand, add flow leaves them and adds what is missing, each key once", () => {
		const dir = project();
		edit(
			dir,
			ROUTER,
			"\t// psytogen:procedures",
			"\tget: router({}),\n\tfollow: router({}),\n\t// psytogen:procedures",
		);
		const result = addFlow(dir, fulfil);
		expect(result.written).toContain(`${FLOWS}/fulfil.ts`);
		const router = read(dir, ROUTER);
		expect(router).toContain("\tget: router({}),\n\tfollow: router({}),\n");
		expect(count(router, "get:")).toBe(1);
		expect(count(router, "follow:")).toBe(1);
		expect(router).not.toContain("../Journal/entity.ts");
		expect(router).not.toContain("./state.ts");
		expect(count(read(dir, SURFACES), "export const getSurface")).toBe(1);
	});

	const ENTITY_TEST = "backend/src/modules/Order/entity.test.ts";
	const keptLine = (held: string, keys: string, command = "add flow") =>
		`kept: ${ROUTER} holds ${held} ${command} did not write, so ${ENTITY_TEST}, the test of the get and the follow it writes, is not written; remove the ${keys} and run ${command} again to have both`;
	const indented = (block: string[]) =>
		block.map((line) => `\t${line}\n`).join("");
	const withSurfacedGet = () => {
		const dir = project();
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		const router = read(dir, ROUTER);
		const block = router.slice(
			router.indexOf("\tget: "),
			router.indexOf("\t// psytogen:procedures"),
		);
		expect(block).toMatch(/^\tget: [\s\S]*\),\n$/);
		return { dir, block };
	};

	test("a get add surface wrote, then add flow: kept as found, so entity.test.ts is neither written nor skipped and one line says why; the router binds only what its follow and the flow use; a second run writes nothing and says it again", () => {
		const { dir, block } = withSurfacedGet();
		const result = addFlow(dir, fulfil);
		expect(result.written).not.toContain(ENTITY_TEST);
		expect(result.skipped).not.toContain(ENTITY_TEST);
		expect(existsSync(join(dir, ...ENTITY_TEST.split("/")))).toBe(false);
		expect(result.byHand).toEqual([
			`kept: ${ROUTER} holds a get add flow did not write, so ${ENTITY_TEST}, the test of the get and the follow it writes, is not written; remove the key and run add flow again to have both`,
		]);
		const router = read(dir, ROUTER);
		expect(router).toContain(block);
		expect(count(router, "get:")).toBe(1);
		expect(router).toContain(
			indented(entityFollowBlockOf("protectedProcedure")),
		);
		for (const line of [FOLLOW_IMPORT, followImportOf("fulfil"), GET_IMPORT]) {
			expect(router.split(`${line}\n`), line).toHaveLength(2);
		}
		expect(router.split("\tserve,\n")).toHaveLength(2);
		expect(router.split("\tserveStream,\n")).toHaveLength(2);
		for (const path of [PROCEDURES_TEST]) {
			expect(result.written, path).toContain(path);
		}
		const before = tree(dir);
		const again = addFlow(dir, fulfil);
		expect(again.written).toEqual([]);
		expect(again.byHand).toEqual(result.byHand);
		expect(tree(dir)).toEqual(before);
	});

	test("that get's key then cut from the router by hand, add flow again: the entity read's get is inserted, each name its blocks use bound once, a line of its own beside the one the router holds; entity.test.ts written and no line", () => {
		const { dir, block } = withSurfacedGet();
		addFlow(dir, fulfil);
		edit(dir, ROUTER, block, "");
		const result = addFlow(dir, fulfil);
		const router = read(dir, ROUTER);
		expect(router).toContain(indented(getBlockOf("protectedProcedure")));
		expect(count(router, "get:")).toBe(1);
		for (const line of [GET_IMPORT, FOLLOW_IMPORT, followImportOf("fulfil")]) {
			expect(router.split(`${line}\n`), line).toHaveLength(2);
		}
		expect(router.split("\tserve,\n")).toHaveLength(2);
		expect(result.written).toContain(ENTITY_TEST);
		expect(existsSync(join(dir, ...ENTITY_TEST.split("/")))).toBe(true);
		expect(result.byHand).toBeUndefined();
	});

	test("a get and a follow add surface wrote, and in another project a follow alone: each kept as found, the line naming what is kept, the router binding no reader of a kept procedure and no name only it would use", () => {
		const both = project();
		addSurface(both, { module: "Order", name: "get", binding: "trpc" });
		addSurface(both, { module: "Order", name: "follow", binding: "trpc" });
		const first = addFlow(both, fulfil);
		expect(first.byHand).toEqual([keptLine("a get and a follow", "keys")]);
		expect(existsSync(join(both, ...ENTITY_TEST.split("/")))).toBe(false);
		const router = read(both, ROUTER);
		expect(router.split("serveStream(")).toHaveLength(2);
		expect(router).toContain(`${followImportOf("fulfil")}\n`);
		const follow = project();
		addSurface(follow, { module: "Order", name: "follow", binding: "trpc" });
		const second = addFlow(follow, fulfil);
		expect(second.byHand).toEqual([keptLine("a follow", "key")]);
		const followRouter = read(follow, ROUTER);
		expect(followRouter.split(`${GET_IMPORT}\n`)).toHaveLength(2);
		expect(followRouter.split("serveStream(")).toHaveLength(2);
	});

	test("a module's first flow with nothing written by hand keeps nothing as found: entity.test.ts written and no line by hand", () => {
		const dir = project();
		const result = addFlow(dir, fulfil);
		expect(result.written).toContain(ENTITY_TEST);
		expect(Object.hasOwn(result, "byHand")).toBe(false);
	});

	test("a declaration edited (a comment line kept by hand in the start's), and the project formatted at another width (the signal's procedure on one line, a declaration on one line): the same flow again writes nothing; a new flow is added, each key once", () => {
		const dir = project();
		addFlow(dir, fulfil);
		edit(
			dir,
			SURFACES,
			'\tname: "order.fulfilStart",\n\tmodule: "Order",\n',
			'\tname: "order.fulfilStart",\n\tmodule: "Order",\n\t// kept by hand\n',
		);
		edit(
			dir,
			SURFACES,
			'export const fulfilFollowSurface = defineSurface({\n\tname: "order.fulfilFollow",\n\tmodule: "Order",\n});',
			'export const fulfilFollowSurface = defineSurface({ name: "order.fulfilFollow", module: "Order" });',
		);
		edit(
			dir,
			ROUTER,
			"\tfulfilSignal: publicProcedure\n\t\t.input(orderFulfilSignal.input)\n\t\t.mutation(serve(orderFulfilSignal)),\n",
			"\tfulfilSignal: publicProcedure.input(orderFulfilSignal.input).mutation(serve(orderFulfilSignal)),\n",
		);
		const before = tree(dir);
		const again = addFlow(dir, fulfil);
		expect(again.written).toEqual([]);
		expect(again.insertions.every((x) => x.outcome === "present")).toBe(true);
		expect(tree(dir)).toEqual(before);
		addFlow(dir, ship);
		const router = read(dir, ROUTER);
		for (const key of ["fulfilStart:", "fulfilSignal:", "shipStart:", "get:"]) {
			expect(count(router, key), key).toBe(1);
		}
		expect(read(dir, SURFACES)).toContain("\t// kept by hand\n");
	});

	test("a declaration of the flow's naming another thing, with the flow's file there, is refused naming both, the tree unchanged", () => {
		const dir = project();
		addFlow(dir, fulfil);
		edit(
			dir,
			SURFACES,
			'\tname: "order.fulfilSignal",\n',
			'\tname: "order.other",\n',
		);
		const before = tree(dir);
		expect(() => addFlow(dir, fulfil)).toThrow(
			new Error(
				`the flow name "fulfil" is refused: ${SURFACES} declares fulfilSignalSurface with the name "order.other", not "order.fulfilSignal"`,
			),
		);
		expect(tree(dir)).toEqual(before);
	});

	test("a declaration of the flow's in an older form, with the flow's file there, is refused naming the field, the tree unchanged", () => {
		const dir = project();
		addFlow(dir, fulfil);
		edit(
			dir,
			SURFACES,
			'\tname: "order.fulfilStart",\n\tmodule: "Order",\n',
			'\tname: "order.fulfilStart",\n\tmodule: "Order",\n\tbinding: "trpc",\n',
		);
		const before = tree(dir);
		expect(() => addFlow(dir, fulfil)).toThrow(
			new Error(
				`the flow name "fulfil" is refused: ${SURFACES} declares fulfilStartSurface stating binding, which the map reads from the code and no declaration states: remove that line from the declaration by hand`,
			),
		);
		expect(tree(dir)).toEqual(before);
	});

	test("a router that does not parse refuses the flow, naming the file, nothing written", () => {
		const dir = project();
		addFlow(dir, fulfil);
		edit(
			dir,
			ROUTER,
			"\t// psytogen:procedures",
			"\tget: (,\n\t// psytogen:procedures",
		);
		const before = tree(dir);
		expect(() => addFlow(dir, ship)).toThrow(
			`add flow is refused, nothing written: ${ROUTER} does not parse, so its keys cannot be read:`,
		);
		expect(tree(dir)).toEqual(before);
	});
});

describe("addFlow: a read asks the module's rule", () => {
	const edit = (dir: string, path: string, from: string, to: string) => {
		const text = read(dir, path);
		expect(text, path).toContain(from);
		writeFileSync(join(dir, ...path.split("/")), text.replace(from, to));
	};

	test("each flow's follow asks the module's mayFollow in its rule.ts, which add flow writes while absent, and no file of the journal or the module holds another rule; a project's own rule is kept, a rule a new caller asks added beside it", () => {
		for (const noAuth of [false, true]) {
			const dir = project(noAuth);
			addFlow(dir, fulfil);
			const rule = "backend/src/modules/Order/rule.ts";
			expect(
				read(dir, "backend/src/modules/Order/services/fulfilFollow.ts"),
			).toContain('import { FOLLOW_REFUSED, mayFollow } from "../rule.ts";\n');
			for (const path of [
				"backend/src/modules/Order/access.ts",
				"backend/src/modules/Journal/access.ts",
			]) {
				expect(existsSync(join(dir, ...path.split("/"))), path).toBe(false);
			}
			edit(dir, rule, "export const mayFollow", "export const mayFollowOwn");
			const mine = read(dir, rule);
			addFlow(dir, { ...fulfil, name: "ship" });
			const added = [
				...RULE_LINES.follow(!noAuth),
				...RULE_LINES.start(!noAuth),
				...TOLD_LINES.start(!noAuth),
			];
			expect(read(dir, rule)).toBe(
				mine.replace(
					"// psytogen:rules\n",
					`${added.join("\n")}\n// psytogen:rules\n`,
				),
			);
		}
	});

	test("each flow's follow offers its own service, and get and follow offer the module's services, which ask its read rule", () => {
		const dir = project();
		addFlow(dir, fulfil);
		const router = read(dir, ROUTER);
		for (const block of [
			followBlockOf("fulfil", "protectedProcedure"),
			getBlockOf("protectedProcedure"),
			entityFollowBlockOf("protectedProcedure"),
		]) {
			expect(router).toContain(block.map((line) => `\t${line}\n`).join(""));
		}
		expect(router.split(`${followImportOf("fulfil")}\n`)).toHaveLength(2);
	});

	test("a line past 80 columns is broken as Biome breaks it: a module's follow offering its service", () => {
		expect(entityReads("Warehouse", "protectedProcedure").follow).toEqual([
			"follow: protectedProcedure",
			"\t.input(warehouseFollow.input)",
			"\t.subscription(serveStream(warehouseFollow)),",
		]);
		expect(entityReads("Warehouse", "publicProcedure").get).toEqual([
			"get: publicProcedure.input(warehouseGet.input).query(serve(warehouseGet)),",
		]);
	});

	test("a module whose get, follow and flow's follow were written in an older form: a new flow leaves them as they are, adding its follow offering its own service (the project's typecheck names the move)", () => {
		const dir = project();
		addFlow(dir, fulfil);
		const indented = (block: string[]) =>
			block.map((line) => `\t${line}\n`).join("");
		const older = {
			get: [
				"get: protectedProcedure",
				"\t.input(z.object({ id: z.string() }))",
				"\t.query(({ input }) =>",
				"\t\treadEntity(input.id, { Fact, versions, upcast, apply, initial }),",
				"\t),",
			],
			follow: [
				"follow: protectedProcedure",
				"\t.input(z.object({ id: z.string(), after: z.number().int().min(0) }))",
				"\t.subscription((call) => followEntity(call)),",
			],
		};
		edit(
			dir,
			ROUTER,
			indented(getBlockOf("protectedProcedure")),
			indented(older.get),
		);
		edit(
			dir,
			ROUTER,
			indented(entityFollowBlockOf("protectedProcedure")),
			indented(older.follow),
		);
		edit(
			dir,
			ROUTER,
			indented(followBlockOf("fulfil", "protectedProcedure")),
			indented([
				"fulfilFollow: protectedProcedure",
				"\t.input(z.object({ id: z.string() }))",
				"\t.subscription((call) => follow(fulfilFlow, call)),",
			]),
		);
		addFlow(dir, { ...fulfil, name: "ship" });
		const router = read(dir, ROUTER);
		expect(router).toContain(indented(older.get));
		expect(router).toContain(indented(older.follow));
		expect(router).toContain(
			"\t\t.subscription((call) => follow(fulfilFlow, call)),\n",
		);
		expect(router).toContain(
			indented(followBlockOf("ship", "protectedProcedure")),
		);
		expect(router.split(`${followImportOf("ship")}\n`)).toHaveLength(2);
	});
});

describe("addFlow: a start offers the service that begins its flow", () => {
	const indented = (block: string[]) =>
		block.map((line) => `\t${line}\n`).join("");
	const edit = (dir: string, path: string, from: string, to: string) => {
		const text = read(dir, path);
		expect(text, path).toContain(from);
		writeFileSync(join(dir, ...path.split("/")), text.replace(from, to));
	};

	test("every flow's start offers a service of its own, services/<name>Start.ts with its test: the module's first flow's makes the record and begins the flow, refusing an id taken; a later flow's begins the flow held to its Input on a record its caller owns, never making the record, refusing an id no record is created under; neither router takes the journal's start", () => {
		const dir = project();
		addFlow(dir, fulfil);
		const first = read(dir, ROUTER);
		expect(first).toContain(
			indented(startBlockOf("fulfil", "protectedProcedure")),
		);
		expect(first).toContain(`${START_IMPORT}\n`);
		expect(first).not.toContain("start<");
		expect(first).not.toContain("../Journal/");
		expect(first).not.toMatch(/^\tcreate: /m);
		const record = read(
			dir,
			"backend/src/modules/Order/services/fulfilStart.ts",
		);
		expect(record).toContain("export const fulfilStart = service({");
		expect(record).toContain("yield* append(id, facts, record.seq);");
		expect(record).toContain(
			'refuse(TAKEN.reason(id), TAKEN.next, "conflict")',
		);
		expect(
			existsSync(join(dir, "backend/src/modules/Order/services/create.ts")),
		).toBe(false);
		addFlow(dir, { ...fulfil, name: "ship" });
		const service = read(
			dir,
			"backend/src/modules/Order/services/shipStart.ts",
		);
		expect(service).toContain('import type { Input } from "../flows/ship.ts";');
		expect(service).toContain('const FLOW = "Order.ship";');
		expect(service).not.toContain("append");
		expect(service).not.toContain("TAKEN");
		expect(service).toContain(
			"return yield* refuse(START_REFUSED.reason(id), START_REFUSED.next);",
		);
		expect(service).toContain(
			'is not created`,\n\t\t\t\t\t"create it first",\n\t\t\t\t\t"not found",',
		);
		expect(service).toContain("begin<Input>(FLOW, { id }, partyOf(caller))");
		expect(
			read(dir, "backend/src/modules/Order/services/shipStart.test.ts"),
		).toContain('import { shipStart } from "./shipStart.ts";');
		const router = read(dir, ROUTER);
		expect(router).toContain(
			indented(startBlockOf("ship", "protectedProcedure", "orderShipStart")),
		);
		expect(router).toContain(
			'import { shipStart as orderShipStart } from "./services/shipStart.ts";\n',
		);
	});

	test("a start removed is written again with the import of the service it offers; one left is found by its key, whatever its block holds", () => {
		const dir = project();
		addFlow(dir, fulfil);
		edit(
			dir,
			ROUTER,
			indented(startBlockOf("fulfil", "protectedProcedure")),
			"",
		);
		edit(dir, ROUTER, `${START_IMPORT}\n`, "");
		const restored = addFlow(dir, fulfil);
		expect(
			restored.insertions
				.filter((x) => x.outcome === "inserted")
				.map((x) => x.lines[0]),
		).toEqual([START_IMPORT, "fulfilStart: protectedProcedure"]);
		edit(
			dir,
			ROUTER,
			".mutation(serve(orderFulfilStart)),",
			".mutation(serve(orderFulfilStart)), // mine",
		);
		const earlier = tree(dir);
		const again = addFlow(dir, fulfil);
		expect(again.written).toEqual([]);
		expect(tree(dir)).toEqual(earlier);
	});
});

describe("addFlow: a start written alone (startOnly)", () => {
	const MODULE = "backend/src/modules/Order";
	const RETRY_COMMAND = "backend/src/modules/Journal/commands/signal.ts";
	const startTest = (set: string, flow: string, auth: boolean) =>
		sortImports(
			substitute(
				readTemplates(templateDirectory("flow"))[
					`${set}/${auth ? "auth/" : ""}start.test.ts`
				] as string,
				{ Module: "Order", flow },
			),
		);
	const unread = (flow: string) => [
		`${MODULE}/services/${flow}Follow.ts`,
		`${MODULE}/services/${flow}Signal.ts`,
		`${MODULE}/services/get.ts`,
		`${MODULE}/services/follow.ts`,
		`${MODULE}/entity.test.ts`,
	];

	test("a module's first flow, with auth and without: its start alone, tested alone, nothing reading or signalling it, the journal's signal offered by the command journal.signal; a later run without the option adds what it left out", () => {
		for (const noAuth of [false, true]) {
			const dir = project(noAuth);
			const result = addFlow(dir, { ...fulfil, startOnly: true });
			expect(result.written).toContain(RETRY_COMMAND);
			expect(result.written).toContain("package.json");
			const router = read(dir, ROUTER);
			expect(router).toContain("\tfulfilStart: ");
			for (const absent of ["Follow", "Signal", "\tget: ", "serveStream"]) {
				expect(router, absent).not.toContain(absent);
			}
			expect(read(dir, SURFACES)).not.toMatch(
				/fulfilFollowSurface|fulfilSignalSurface|getSurface|followSurface/,
			);
			for (const path of unread("fulfil")) {
				expect(existsSync(join(dir, path)), path).toBe(false);
			}
			expect(read(dir, `${MODULE}/fulfil.start.test.ts`)).toBe(
				startTest("create/only", "fulfil", !noAuth),
			);
			expect(read(dir, RETRY_COMMAND)).toContain('"../services/signal.ts"');
			addFlow(dir, fulfil);
			expect(read(dir, ROUTER)).toContain("\tfulfilSignal: ");
			expect(existsSync(join(dir, `${MODULE}/entity.test.ts`))).toBe(true);
		}
	});

	test("a later flow beside a whole one: its own start service and the start's test alone, the whole flow's pieces left as they were; another start written alone finds the command present", () => {
		const dir = project();
		addFlow(dir, fulfil);
		addFlow(dir, { ...fulfil, name: "ship", startOnly: true });
		const router = read(dir, ROUTER);
		for (const key of ["fulfilFollow", "fulfilSignal", "get", "follow"]) {
			expect(router, key).toContain(`\t${key}: `);
		}
		expect(router).toContain("\tshipStart: ");
		expect(router).not.toMatch(/shipFollow|shipSignal/);
		expect(existsSync(join(dir, `${MODULE}/services/shipStart.ts`))).toBe(true);
		for (const path of unread("ship").slice(0, 2)) {
			expect(existsSync(join(dir, path)), path).toBe(false);
		}
		expect(read(dir, `${MODULE}/ship.start.test.ts`)).toBe(
			startTest("start/only", "ship", true),
		);
		const again = addFlow(dir, { ...fulfil, name: "pack", startOnly: true });
		expect(again.skipped).toContain(RETRY_COMMAND);
		expect(again.written).not.toContain("package.json");
	});

	test("a refusal of the command it composes names add flow, the add that was run", () => {
		const dir = project();
		writeFileSync(join(dir, "package.json"), "{");
		expect(() => addFlow(dir, { ...fulfil, startOnly: true })).toThrow(
			"add flow cannot write its script: package.json is not JSON",
		);
	});
});

describe("addFlow: a reaction (on)", () => {
	const MODULE = "backend/src/modules/Order";
	const RETRY_COMMAND = "backend/src/modules/Journal/commands/signal.ts";
	const noted = {
		...fulfil,
		name: "noted",
		on: ["StockCreated", "message_received"],
	};
	const withStock = (noAuth = false) => {
		const dir = project(noAuth);
		addModule(dir, { name: "Stock" });
		addEntity(dir, { name: "Stock" });
		return dir;
	};

	test("with auth and without: the flow listing on, its test and its placeholder service, the module's flow pieces and the worker, registered; no start, follow, signal or list, no get, follow, make, create or kill test; the journal's signal offered by journal.signal; a second run writes nothing", () => {
		for (const noAuth of [false, true]) {
			const dir = withStock(noAuth);
			const result = addFlow(dir, noted);
			for (const path of [
				`${MODULE}/flows/noted.ts`,
				`${MODULE}/flows/noted.test.ts`,
				`${MODULE}/services/notedTake.ts`,
				`${MODULE}/flows/biome.json`,
				`${MODULE}/flows.ts`,
				`${MODULE}/facts.test.ts`,
				`${MODULE}/deps.ts`,
				WORKER,
				RETRY_COMMAND,
			]) {
				expect(result.written, path).toContain(path);
			}
			for (const path of [
				`${MODULE}/surfaces.ts`,
				`${MODULE}/services/make.ts`,
				`${MODULE}/services/notedStart.ts`,
				`${MODULE}/services/get.ts`,
				`${MODULE}/services/follow.ts`,
				`${MODULE}/entity.test.ts`,
				`${MODULE}/noted.start.test.ts`,
				"backend/test/integrated/Order.noted.kill.test.ts",
			]) {
				expect(existsSync(join(dir, path)), path).toBe(false);
			}
			expect(read(dir, ROUTER)).not.toContain("noted");
			const flow = read(dir, `${MODULE}/flows/noted.ts`);
			expect(flow).toContain("\t\t\tinput: ReactionInput,\n");
			expect(flow).toContain(
				'\t\t\t\treturn yield* step("take", inStep(notedTake, input));\n',
			);
			expect(flow).toContain(
				'\t\t\ton: ["StockCreated", "message_received"],\n',
			);
			expect(flow).toContain(`answer: "${noAuth ? "anyone" : "role:admin"}"`);
			const test = read(dir, `${MODULE}/flows/noted.test.ts`);
			expect(test).toContain('const KIND = "StockCreated";');
			expect(test).toContain('const ENTITY = "Stock:Stock-1";');
			expect(read(dir, REGISTRATION)).toContain("\t\torderNoted(deps),\n");
			expect(read(dir, `${MODULE}/flows.ts`)).toContain(
				"export const notedFlow = defineFlow({",
			);
			const before = tree(dir);
			expect(addFlow(dir, noted).written).toEqual([]);
			expect(tree(dir)).toEqual(before);
		}
	});

	test("message_received alone is taken, its test handing a person's inbox a message; kinds past 80 columns and a long name are broken as Biome breaks them", () => {
		const dir = project();
		addFlow(dir, { ...noted, on: ["message_received"] });
		const test = read(dir, `${MODULE}/flows/noted.test.ts`);
		expect(test).toContain('const KIND = "message_received";');
		expect(test).toContain('const ENTITY = "user:ada/inbox";');
		const kinds = [
			"OrderCreated",
			"StockCreated",
			"DocumentReceived",
			"message_received",
		];
		const name = "a".repeat(26);
		const flow = reactionFiles("Order", name, true, kinds, {
			kind: "OrderCreated",
			entity: "Order:Order-1",
		})[`${MODULE}/flows/${name}.ts`];
		expect(flow).toContain(
			[
				"\t\t\t\treturn yield* step(",
				'\t\t\t\t\t"take",',
				`\t\t\t\t\tinStep(${name}Take, input),`,
				"\t\t\t\t);",
				"\t\t\t}),",
			].join("\n"),
		);
		expect(flow).toContain(
			[
				"\t\t\ton: [",
				...kinds.map((kind) => `\t\t\t\t"${kind}",`),
				"\t\t\t],",
			].join("\n"),
		);
	});

	test("refused before anything is written: --on beside --start-only; a kind empty or given twice; a kind no module's facts.ts holds, naming those the modules hold; --on over a plain flow's file and no --on over a reaction's", () => {
		const dir = withStock();
		addFlow(dir, fulfil);
		addFlow(dir, noted);
		const before = tree(dir);
		const refused = (on: Partial<typeof noted> & { startOnly?: boolean }) =>
			expect(() => addFlow(dir, { ...noted, name: "other", ...on }));
		refused({ startOnly: true }).toThrow(
			'the flow "Order.other" is refused: --on and --start-only are given together, and a flow listing on has no start: the facts of its kinds alone start it',
		);
		for (const on of [[], [""], ["StockCreated", "StockCreated"]]) {
			refused({ on }).toThrow(
				`the flow "Order.other" is refused: --on names each kind of fact that starts it once, none empty; it was given ${JSON.stringify(on)}`,
			);
		}
		refused({ on: ["StockMade", "message_received"] }).toThrow(
			'the flow "Order.other" is refused: no module\'s facts.ts holds the kind "StockMade" it is to start on; this project\'s modules hold OrderCreated, StockCreated, and a party\'s message is message_received',
		);
		expect(() => addFlow(dir, { ...noted, name: "fulfil" })).toThrow(
			'the flow "Order.fulfil" is refused: backend/src/modules/Order/flows/fulfil.ts is there and lists no on, and --on writes a reaction; give the reaction a name of its own',
		);
		expect(() => addFlow(dir, { ...fulfil, name: "noted" })).toThrow(
			'the flow "Order.noted" is refused: backend/src/modules/Order/flows/noted.ts lists on, so the facts of its kinds alone start it and add flow writes it no start; give --on with its kinds to add what it lacks',
		);
		expect(tree(dir)).toEqual(before);
	});
});
