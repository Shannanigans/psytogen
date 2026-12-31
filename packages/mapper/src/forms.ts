import { BASE_FORM } from "./client-base.js";
import type { Manifest } from "./manifest.js";
import type { UnreadText } from "./readers/prisma.js";

export const FORMS = {
	import: 'a static import, import { … } from "…"',
	procedure:
		"<name>: protectedProcedure.input(<service>.input).query(serve(<service>)) in its module's moduleRouter, composed by key in wiring/trpc/appRouter.ts; mutation alike, subscription with serveStream, publicProcedure for anyone",
	endpoint:
		'the one tRPC endpoint, app.register(fastifyTRPCPlugin, { prefix: "/trpc", trpcOptions: { router: appRouter, … } }) in buildApp',
	route:
		'app.route({ method: "<METHOD>", url: "/<path>", onRequest: [requireSession], handler: handle(<service>) }) in its module\'s registerRoutes(app), onRequest left out for anyone; a webhook\'s app.register(receive("/<path>", <gateway>Hook, <service>)) there, its hook imported { hook as <gateway>Hook } from "./gateways/<gateway>.ts"',
	tool: 'tool({ name: "<name>", service: <service>, approval: true }) in wiring/mcp/tools.ts\'s tools',
	stack:
		'a statement of buildApp in wiring/server/app.ts, or of a function of its directory buildApp calls, as the templates write it: const app = Fastify({ … }), app.addHook("<hook>", …), app.register(<plugin>, { … }) with <plugin> imported from a package, app.setErrorHandler(…), app.decorate("<name>", <name> or <f>(…)), app.route({ method, url, … }), <mount>(app, …) with <mount> imported by name from a file of the project, or return app',
	flow: 'export const definition = (deps: Deps, limits: Limits = FLOWS[NAME]) => flow(NAME, (input) => Effect.gen(function* () { … }), { version, input: Input, migrations: { "<version>": <migration>, … }, waits, on: ["<kind>", …], may: (input) => inStep(<service>, input, roleOf?) }) in modules/<Module>/flows/<name>.ts, limits where the flow reads caps of its own, FLOWS imported from modules/Journal/limits.ts, Input a const of the file made by Schema.Struct({ <field>: <schema>, … }) with each field written in it, input: Schema.Null where the flow takes nothing, on where facts of those kinds start it (input: ReactionInput there), may where the flow has one, offer(…, TOOLS) and priced(…) around it alone, each step, wait and ask yielded in its body, its name a string written in place or a const of the file holding one, never built, what varies given as its key, step("<name>", …, { key: <what varies> }), wait("<name>", <duration>, { key }) and askUntil("<name>", <model>, { key, … }) alike, an askUntil\'s shape a const of the file made by Schema.Struct({ … }) naming nothing but Schema, a step running inStep(<service>, input, roleOf?, { whose: <person> }?) or code of its own, a wait named message, where it lists one, answered flow alone, taking the messages sent to the flow as a party; an agent type, as add agent-type writes it, (deps: Deps, limits: AgentTypeLimits = { ...FLOWS[NAME], MAX_ASK_FILE_BYTES }) => agentType(NAME, { tools: TOOLS, models: deps.models, limits, …, turns, actsFor: "sender" or "itself", answers: { end, reply, retry: <answer> }, agent: { …, talk, roleOf }, approvers: approversFrom(RULES, ROLES), escalation: ESCALATION, … }), RULES and ESCALATION objects its tools file exports, each path of ESCALATION an array of strings written in place, actsFor a string written in place, memory where it is given { recall, earlier, trail, notes, … } with each a whole number written in place, recall, trail and notes false to keep none, no spread among its options, no answer to message and no alwaysOn: whether its agent is always on is where its flow is started, at agent:<id> or at the id of a conversation',
	fallback:
		'fallback(<model>, "<name>", …) as an entry of MODELS in providers/models/models.ts, each name another key of MODELS written as a string',
	caps: '"<Module>.<flow>": { <CAP>: <value>, … } as an entry of FLOWS in modules/Journal/limits.ts, under the name of a flow the project holds, each cap written in the entry: rename the entry with its flow, delete it with its flow',
	standing:
		'"<Module>.<flow>" as an element of standing: [ … ] in its module\'s registration.ts, a string written in place, the name of a flow the project holds, the registration listed in registrations of wiring/worker/registrations.ts: rename the element with its flow, delete it with its flow',
	gate: 'import { gate } from "./gate.ts" and gate in registration = { … } of its module\'s registration.ts, in one module of the project alone, the registration listed in registrations of wiring/worker/registrations.ts',
	ungated:
		"ungated: [<service>, …] in registration = { … } of its module's registration.ts, each imported { <service> } from \"./services/<service>.ts\", a service of that module: rename the element with its service, delete it with its service; every field written in the registration, no spread, and registrations = [ … ] of wiring/worker/registrations.ts listing each registration by its import from its module's registration.ts, no spread",
	health:
		'health: { "<Module>.<name>": <gateway>, … } in registration = { … } of its module\'s registration.ts, each imported { <gateway> } from "./gateways/<file>.ts", a gateway of that module, no spread and no computed key, the registration listed in registrations of wiring/worker/registrations.ts',
	holdings:
		"<name>: { erase: <erase>, read: <read> } as an entry of export const holdings = { … } in modules/Erasure/holdings.ts, <erase> and <read> each a repository function or a gateway named there, every entry written in it, no spread, no computed key",
	retention:
		'export const <name> = retention({ kind: "<kind>", after: "<n> days" }) in modules/Erasure/retentions.ts alone, retention imported by name from @psytogen/runtime, both strings written in place, <kind> an entry of holdings.ts, a flow, an agent type or an entity, <n> a whole number from 1 to 99999, nothing else in the file but its imports',
	migration:
		'"<version>": from<version> in the migrations of the flow\'s call, imported from "./<flow>.from-<version>.ts", whose export const from<version> = migration(), or migration({ transform }), a snapshot beside either, as add migration writes it',
	mark: "personal(<type>) or person(<type>) written in place on a field of the schema, both imported by name from @psytogen/flow/personal, inside Schema.Struct({ … }), Schema.Array(…), Schema.optional(…) and Schema.NullOr(…) alone and in no const of its own, a struct naming one person at most and a facts.ts or a table one at least: a fact's in its member of Fact in facts.ts, a flow's in its Input or a wait's payload, a table's in tables/<name>.ts, its row a const named as its model, with export const marks = marksOf(<Name>)",
	base: `${BASE_FORM} in its client's web provider, wiring/clients/<client>/web.ts`,
	render:
		"a loader (server), a clientLoader and no loader (client), or urls.<name>() in react-router.config.ts's prerender (static), as add page --render writes them, never a clientLoader's hydrate",
	statement:
		'stageStatement((sql) => sql`INSERT INTO "<table>" …`) in a repository function: one INSERT INTO, UPDATE or DELETE FROM naming a table of the schema unqualified, a WITH, MERGE, TRUNCATE or COPY written as such statements (a MERGE as the upsert INSERT INTO … ON CONFLICT … DO UPDATE), staged in one run to commit together',
	table:
		'a table of the schema, its model and migration as add table writes them, staged by stageStatement((sql) => sql`INSERT INTO "<table>" …`) in a repository function',
	repository:
		"export const <name> = repository((…) => …): reading by query((sql) => sql`SELECT …`) and the journal's store, writing by stage(…) and stageStatement((sql) => sql`…`), calling the functions and object literals of the project and the repository functions of its own file",
	service:
		"export const <name> = service({ name, description, input, run: (…) => Effect.gen(function* () { … }) }) in modules/<Module>/services/<name>.ts, importing effect, @psytogen/flow's service words and the project's definers and pure files, each step a yield* in its body: a repository function, a gateway, <service>.run(…), refuse(…), spend(…), Caller, an Effect.try whose catch makes a refusal, or a function of its file answering Effect.gen",
	command:
		'export const COMMANDS: readonly Command[] = [<x>Command, …] in modules/<Module>/commands/index.ts, each imported { command as <x>Command } from "./<x>.ts", whose export const command: Command = { name: "<key>.<name>", run: (io) => … }',
	rule: "export const <name> = rule(<words>) in its module's rule.ts, the words those @psytogen/flow exports: anyone, signedIn, hasRole(<ROLE>), isOwner, isStarter, agents, isListed, anyOf(…), allOf(…)",
	call: 'trpc.<key>.<procedure>, or <alias>.<procedure> after a top-level const <alias> = trpc.<key> not exported, trpc imported by name from the client\'s src/trpc.ts; <context>.get(callerContext).<key>.<procedure>(…) in an ssr page\'s loader, callerContext imported by name from src/context.ts; authClient.<…> imported by name from src/auth.ts to sign in; fetch("/<path>", { method: "<METHOD>", … }) of a route the server serves, path and method written as strings',
} as const;

export type FormName = keyof typeof FORMS;

export const NO_OPT_OUT: readonly FormName[] = [
	"procedure",
	"endpoint",
	"route",
	"tool",
	"flow",
	"fallback",
	"caps",
	"standing",
	"gate",
	"ungated",
	"health",
	"holdings",
	"retention",
	"migration",
	"mark",
	"statement",
];

export type OptOut = { file: string; why: string };

export type OptOuts = Record<string, { why: string; hash: string }>;

export function optOutsOf(manifest: Manifest): (OptOut & { hash: string })[] {
	return Object.entries(manifest.optOuts ?? {}).map(([file, place]) => ({
		file,
		...place,
	}));
}

export type PlaceState = "unread" | "outside-the-form" | "opted-out";

export function placeState(
	line: UnreadText,
	optOuts: readonly OptOut[],
): PlaceState {
	if (line.form === undefined) return "unread";
	return !NO_OPT_OUT.includes(line.form) &&
		optOuts.some((o) => o.file === line.file)
		? "opted-out"
		: "outside-the-form";
}
