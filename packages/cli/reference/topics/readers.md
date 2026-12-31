# Readers

A reader is a named list of rule units (`packages/mapper/src/readers/index.ts`),
run in list order, their readings merged: each list (sightings, tables, pages,
unread text, writes, reads, flows, tools, entry points) each unit's in list
order, its own order kept, an entry equal (as `JSON.stringify` writes it) to one
an earlier unit gave dropped;
`sessions` any unit's;
the scope's clients each once;
a list of one unit reads exactly as that unit does.

`--reader` and `settings.reader` take `none` (no list: no unit runs, and only
the modules' imports are read, with what takes each module holding no part
and what it takes, the layer rule running whatever the reader) or
`fastify-trpc` (a generated project's: the server unit, the reading described
here, whole, then the unit entry-points, the unit template-calls, the unit
templates' reading with each `template(…)` read in place, the facts
unit, the unit command-registry, the unit port-calls, each port, adapter
and binding read in place, as [add port](../commands/add-port.md) writes
them, and the units database-takers and policies, below); any other name is
refused naming the two. Psytogen's own declaration, `packages/cli/psytogen.ts`,
states `fastify-trpc`: its map holds cli's commands, services, gateways and
libraries, and each package's module, layer and imports.

With neither given, a service whose `package.json` lists `fastify` or
`@psytogen/flow` among its `dependencies` is refused, one line, exit 2, by
`check`, `map`, `diff`, `view` and `versions` alike, `<service>/psytogen.ts: its
settings state no reader, and <service>/package.json lists <name> among its
dependencies; state reader: "fastify-trpc" or "none" there, or
give --reader`, never read by `none` in silence;
a `none` given or stated is a choice and runs.

`check`'s text opens with the reader that ran, `reader: <name>`
(`reader: none · imports and layers checked, no other code read`).

The unit port-calls reads an adapter's prices in one form, in its own
`index.ts`, where its port's `rate` answers `@psytogen/flow`'s `Rate`: `const
<TABLE> = rates({ … })`, each entry `flatRate`, `tieredRate` or `datedRate`
called with literals, and the member `rate: (id) =>
Effect.succeed(<TABLE>[id])`. The map draws each, `grok-4.3 1.25 in · 2.5 out ·
0.2 cached, from 200000 2.5 in · 5 out · 0.4 cached`. An entry of any other form
is `priced in code`, and so is the whole adapter where its table or its `rate`
is, one imported from another file among them; neither is a deviation or unread
text.

The server unit reads the service where it is: its source root
`<service.path>/src` and its schema `<service.path>/prisma/schema.prisma`;
when a list holding it runs and `<service.path>/src` is no directory, `check`,
`map` and `diff` exit 2 with `psytogen: the reader fastify-trpc found no server
at <service.path>/src; the service's path is "<service.path>"`, never a clean
pass. Where `<service.path>/prisma/schema.prisma` is no file and
`<service.path>/prisma/schema` is a directory holding a `.prisma` file (Prisma's
schema folder), they exit 2 with `psytogen: the reader fastify-trpc reads one
schema file, <service.path>/prisma/schema.prisma; it found the folder
<service.path>/prisma/schema` and no deviation list: the generator writes
models into one schema file and compares migrations against it, and the folder
is not read. With no schema file, the services are read as with one, and their
reads and writes of a table are none; the engine's tables are required
where a schema file is read or the project has a server
(`<service.path>/src/wiring/server/app.ts`), so a project with neither keeps no
journal and is asked for none.

The surface rule reads every non-test `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`,
`.cjs`, `.mts` and `.cts` file under `<service.path>/src`, and each `.test.` or
`.spec.` file one of them imports or re-exports, not type-only, and so on
through what that file imports: production code that imports a test file runs
it.

A surface is read in the one form the generator writes, its access read in one
place ([access](access.md)), paths under `<service.path>/src`, a module's
`router.ts`, `routes.ts`, `services/<name>.ts` and `gateways/<name>.ts`
(`<name>` holding no `.`) under `modules/<Module>/`, declared or not, or under
a declared module's `path`: a procedure, an entry
`<name>: <builder>.input(<service>.input).query(serve(<service>))`
(`mutation` alike, `subscription` with `serveStream`) of `export const
moduleRouter = router({ … })` in its module's `router.ts`, `<builder>`
`protectedProcedure` or `publicProcedure` and `router` imported from
`providers/procedures/trpc.ts`, the offer from `providers/offers/offers.ts`,
`<service>` a named import of the module's `services/<name>.ts`, the module's
router composed by key in `wiring/trpc/appRouter.ts`'s `export const appRouter =
router({ <key>: <x>Router })`, `<x>Router` imported as `{ moduleRouter as
<x>Router }`, named `<key>.<name>`, its shape its kind, then ` · input ` and the
input's text; a route, `app.route({ method, url, onRequest: [requireSession],
handler: handle(<service>) })` (`onRequest` left out for anyone, a second
`handle` argument a name; the `scope.route` of the offers' own `receive` is
the form's and no surface), a statement of `buildApp` in `wiring/server/app.ts`
or of a module's `registerRoutes(app)` that `buildApp` calls, its method `GET`,
`POST`, `PUT`, `PATCH` or `DELETE` and its `url` a string starting `/`,
`requireSession` imported from `modules/Auth/hooks.ts`, named `<METHOD> <url>`;
a webhook's route, `app.register(receive("/<path>", <gateway>Hook,
<service>))` in a module's `registerRoutes(app)`, `receive` the offers', its
hook the `hook` of a module's `gateways/<gateway>.ts`, named `POST /<path>`,
open, its `receives` the gateway whose webhook that file holds; a `receive`
anywhere else is the surface rule's line, the route's form;
the sign-in library's mount and the MCP endpoint, the one `app.route` of
`mountAuth` in `modules/Auth/handler.ts` (`GET` and `POST` `/api/auth/*`) and of
`mountMcp` in `wiring/mcp/mcp.ts` (`POST /mcp`), each called by `buildApp`, its
handler a function; an MCP tool, `tool({ name, service, approval })` in
`wiring/mcp/tools.ts`'s `tools`, `approval` `true` or `false` written in place
or left out, its reads and writes its service's ([the service
layer](the-service-layer.md)). The one tRPC endpoint is
`app.register(fastifyTRPCPlugin, { prefix: "/trpc", trpcOptions: { router:
appRouter, … } })` in `buildApp`, `appRouter` imported from
`wiring/trpc/appRouter.ts`; each other registration of the plugin is a line
naming the `endpoint` form, and one serving another router leaves every
procedure's access unread. A file importing a value from
`@modelcontextprotocol/server`, but `wiring/mcp/mcp.ts` importing `tools` from
`wiring/mcp/tools.ts`, is a line naming the `tool` form, and leaves every tool's
access unread.

Every other place the rule meets is drawn by its name with its access unread and
is one line naming its binding's form (`procedure`, `route`, `tool`), which no
opt-out marks ([Outside the form](#outside-the-form)): an entry of the composer
or of a module's router not in its form (a spread among them), a statement of a
module's `registerRoutes` that is no route in its form, an element of `tools`
not in its form, and, in any file the rule reads, a route registered by
spelling, `route` given an object holding `method` and `url`, or a shorthand
(`get`, `post`, `put`, `patch`, `delete`, `head`, `options`, `all`) or a
computed member given a path (a string or a template starting `/` or `*`) and a
handler; in a file importing `fastify`, any other `route` call, and any other
shorthand or computed member call given two arguments or more. Its name is
`<METHOD> <path>` or `<key>.<name>` where written literally (a prefix is never
joined), else its first line; its handler is kept for the service it offers. A
router composed nowhere and served by no endpoint serves nothing and is not
read; a tool list the endpoint does not serve is not read.

No surface's handler is walked. A surface's reads and writes are those of the
service it offers ([the service layer](the-service-layer.md)), the MCP
endpoint's those of its tools' services together, the sign-in mount's its
library's, read from its one call (below), the rest of its handler not read. A
surface that offers no service, any other, already one line outside its form,
draws no reads and no writes: both absent, `unchecked`.

The better-auth rule reads the sign-in library's mount as `psytogen new` writes
it (`backend/src/modules/Auth/handler.ts`): a call `<a>.handler(…)` in a
surface's handler, `<a>` a parameter, named and not destructured, of a function
the call lies in, annotated with a type name its file binds, as a type alias
or by a named import of one from a file of the same directory (`./<file>`), to
`ReturnType<typeof <f>>`, the alias taking no type parameter and its file
binding no type `ReturnType` of its own; `<f>` a function its file declares at
its top level, each of whose `return`s, one at least, outside a function
nested in it, is a call of `betterAuth` imported by name, not type-only, from
`better-auth`, never a local of that name. The call is the library's read and
write, `{ library: "better-auth", file }` in the handler's entry at the call's
file ([tables](tables.md)), named by the tables of the declared module
covering that file ([declarations](declarations.md)): the library reads and
writes through its own adapter, where no other rule sees it. The type is
followed into the mount's own directory alone, since the tables named are the
covering module's: a second mount written in another module's file, importing
`Auth` from `../Auth/auth.ts`, is no library. Every other form (an instance
bound to `betterAuth(…)` and imported, a call of `<a>.api.<endpoint>(…)`, a
type written another way) is no library either: the route draws no reads and
no writes, both `unchecked`. Its access is read as every route's, so a mount
with no hook is `anyone`, the library deciding inside who may sign up and sign
in. Its write is not `write-by-get`. The mount's handler is read for that one
library call only: anything else written in it, a table's write beside the
call, is not read and draws nothing.

A flow is a declared module's `flows/<name>.ts`, read in its one form
([the walk](the-walk.md)); a `flow(…)` of `@psytogen/flow` in any other non-test
`.ts` file under `<service.path>/src` is one line of the `flow` form, the flow
drawn by the name it gives.
A flow sighted in a declared module's file that the module does not declare,
and every flow sighted in a file no declared module covers (unmanaged code
among them, where no module can declare it), is `undeclared-flow`
([declarations](declarations.md)).

A statement is a tagged template under the tag of `@psytogen/flow`'s store,
under any name ([tables](tables.md)): the parameter `stageStatement` or
`query` hands its function, a value annotated `PostgresStore["sql"]` (or a
same-file alias of it), or the member `sql` of a value annotated
`PostgresStore`; nothing else is followed (another file's alias, a function's
return not annotated). The reader follows no database client: in a
repository function's reach a call of `.query(…)`, `.execute(…)` or
`.unsafe(…)` on any receiver, a database client's call, and a tagged
statement under another tag that starts as a write or reads a table of the
schema, are each a stop ([tables](tables.md)), read by spelling, never as a
write or a read. A database
client's call is a call or a tag on a member of the client's raw SQL
(`$executeRaw`, `$queryRaw` and their `Unsafe` variants) on any receiver, or,
with a schema, a call of a delegate's query method (`findUnique`,
`findUniqueOrThrow`, `findFirst`, `findFirstOrThrow`, `findMany`, `create`,
`createMany`, `createManyAndReturn`, `update`, `updateMany`,
`updateManyAndReturn`, `upsert`, `delete`, `deleteMany`, `count`, `aggregate`
or `groupBy`) on a member or a name spelt as a model's delegate (the model's
name, its first letter lower-cased), `<client>.<model>.<op>(…)` or
`<model>.<op>(…)`. Outside a repository function's reach neither is read: code
there that talks to a database client is the project's own.
A call of `@psytogen/runtime`'s `nearestIn`, by its imported name, whose first
argument is `{ index: "<table>", chunk: "<table>" }` in string literals, reads
both tables as a `query` statement does: the search a corpus's `nearest` runs
([a project's retrieval](project-retrieval.md)). Any other first argument, or
a call through a namespace import, is one line of unread text naming that
form.

An offered element `agentTool(<service>, …)`, the service imported by name, is
the service, by its name and file (`<Module>.<name>` on the map), and each such
call is a tool sighting of the service's name, the name read as the service
layer reads it ([the service layer](the-service-layer.md)).

## The request stack

The surface rule reads `buildApp` in `wiring/server/app.ts` once, and from that
reading the manifest's `requestStack`: each statement of its body, in the order
it is written, one entry `{ kind, name, file, line, from? }` of a closed set of
kinds, each by its one call: `server`, `const app = Fastify({ … })`, named
`Fastify: <its options' keys>`; `hook`, `app.addHook("<hook>", …)`, named by
the hook; `plugin`, `app.register(<plugin>, { … })`, `<plugin>` imported from a
package, named by the package and ` at <prefix>` where its options write one;
`errors`, `app.setErrorHandler(…)`; `decoration`, `app.decorate("<name>",
<value>)`, `<value>` a name or a call of one on one line, named `<name>:
<value>`; `route`, a route registered by spelling, named `<METHOD> <url>`; and
`mount`, `<f>(app, …)`, `<f>` imported by name from a file of the project,
named as written, its `from` that file. A mount of a file of the server's own
directory (`mountSecurity`) is read one step: its function's statements are
entries in its place, each at its file and line, a mount there read as no
mount. The project's hooks, `mountHooks` in `wiring/server/hooks.ts`, are the
one mount there never read into: what the project registers in them is
neither an entry nor a line. `return app` is no entry. Any other statement
that calls a method of `app`, gives `app` to a call or makes a Fastify server,
a registration the
stack would miss, is one line naming the `stack` form, at its first line,
unless the surface rule already gave a route or an endpoint in it its own
line; a statement doing none of these, a local `const` or a log line, is
neither. What a mount of another place registers is not read here: its routes
are the surface rule's, the rest the project's own.
A generated project's stack with auth reads, in order: the server, the security
mount and its CORS plugin and `onSend` hook, the hooks mount, the `onError`
hook, the error handler, the `sessions` decoration, `GET /health`, the sign-in
mount, each client's web provider, each module's routes, the MCP endpoint and
the tRPC plugin at `/trpc`; without auth the decoration is `sessions:
NO_SESSIONS` and the sign-in mount and Auth's routes are gone.

## Callers written in code

A service's rule decides by its caller, the `Calling` a surface hands it. Code
may write one in place instead, naming anybody with any role; the reader reads
each, in one form: an object literal holding `source`, one of `trpc`, `http`,
`mcp`, `page`, `agent`, `step` and `command` in a string, and `user`, and no
key a `Calling` does not hold. Its type asks for both keys, so a caller written
whole is read wherever it is then handed. It is the manifest's
`callers`, `{ file, line, source, as }`, `as` its `user`, `agent` and `outside`
as written, each after its name; one naming none of them acts as nobody and is
left out. Any other object literal at a caller's place (`runService`'s third
argument, `provideCaller`'s first, a variable or a function's answer annotated
`Calling`, `as Calling` or `satisfies Calling`) is `{ file, line, unread }`, as
written on one line, printed `not read` beside the form to write.

Read are the files under the source root the HTTP rule reads. Left out are a
test, a module's `evals/`, and the one caller `callingOf` of
`providers/offers/offers.ts` answers as `new` writes it, a request's, its person
the session's own; a `callingOf` written another way is read as any function is.
A generated project writes no other caller, so its count is 0.

The reader sees nothing else, and no line says so. A caller made any other way
is not seen: by a spread, or with its source from a variable, and handed on
under a name with no annotation; by a function that builds the object; of a
session made up and handed to `callingOf`; or in a file outside the source
root. A count of 0 says that no caller is written in the form or at those
places, not that none is made.

`check` prints `callers written in code: N`
([check](../commands/check.md)), the text map a table of them, the page a
section under its request stack, and `diff` one line each. It is a fact drawn,
never a fault: no exit code moves and no opt-out silences one.

## Files taking the database client

A write is read where it is written on the engine's tag
([tables](tables.md)). A file that takes the database client itself reaches any
table, the journal's among them, and the reader does not say which: it says that
the file takes it. It reads one form, an import or a re-export, a type's among
them, since a file handed the client names its type:

- anything of the driver, `pg`, or of `providers/database/client.ts`, a
  namespace or an `import(…)` of the second `everything`;
- `PrismaClient` of the generated client;
- `postgresStore` of `@psytogen/flow` and `openStore` of
  `providers/offers/offers.ts`: each opens a store, whose `sql` is a client of
  its own.

It is the manifest's `databaseTakers`, `{ file, takes }`, each of `takes`
`<names> of <where>` or `pg`. Read is every file `settings` includes but a test.
Seven files `psytogen new` and `add` write take it: the database and offers
providers, the server's, the command runner's and the worker's entries, and the
Auth module's `auth.ts` and `generate.ts`. Each is left out for the names it is
written with, and is a line for any other, so an unchanged project's count is 0.
The rule is the file's path and those names, never its content: such a file
edited to do more with the same names, or another written at its path, is no
line.

Not seen, and no line says so:

- a statement given as text to `sql.unsafe(…)`, but in a repository function's
  reach, where it is a stop ([tables](tables.md)). A file that took the client
  is counted here, whatever it does with it; one handed the engine's `sql`, by
  `stageStatement` or as a read model is, took no client and is not;
- a file handed a store by its type, `PostgresStore` or `Store`, as a read
  model's is, or cast to one: its `append` is no line, but in the same reach;
- `PrismaClient`, `postgresStore` or `openStore` reached through a namespace or
  an `import(…)`, and any other driver or adapter;
- a file outside `settings`' `include`, or in its `external`;
- what else leaves the project without a gateway: a model called through its
  provider's library, as `providers/models/adapters/` calls Google's, a sign-in
  provider added to `auth.ts`'s options, a `fetch`. A service that imports such
  a library is outside its form; any other file is not.

A statement on the journal's tables needs no line of its own: on the engine's
tag it is a deviation wherever it stands, `write-outside-owner`,
`facts-mutated` or `write-misplaced`.

`check` prints `files taking the database client: N`
([check](../commands/check.md)), the text map a table of them, the page a
section after the callers', and `diff` one line each. It is a fact drawn, never
a fault: no exit code moves and no opt-out silences one.

## Policies

A policy is a document the project puts to its people: its terms, its privacy
notice, a consent. It is code, read in one form, whole and literal, in the
`policies.ts` at the root of a declared module's `path`:

```ts
import { policy } from "@psytogen/runtime";

export const terms = policy({
	name: "terms",
	asks: "acceptance",
	versions: [
		{
			version: 1,
			from: "2026-01-01",
			text: new URL("./policies/terms/1.md", import.meta.url),
			askAgain: false,
		},
	],
});
```

- `name`, its export's name, one policy's alone in the project;
- `asks`: `nothing`, a notice; `acceptance`; or `consent`, which a person may
  withdraw;
- `versions`, oldest first: the number, the day it holds from, beginning at
  00:00 UTC, its text, a markdown file at or below the declaring file's
  directory, and `askAgain`, whether people who answered an earlier version are
  asked again, `false` on the first, which has none before it.

`policy` reads each text once, when its module loads, and throws, naming the
policy and the fix, where a text is missing or empty, a day is no date, or the
versions or their days do not ascend, two on one day among them: a server that
imports it does not start, and nobody's request meets the fault. The version in
force at a time is what `inForce(policy, at)` answers, the last whose day has
come, or undefined before the first; nothing else decides it. A text is in no
table: a new version is a file and an entry, deployed before its day and in
force from it with no second deployment.

It is the manifest's `policies`, `{ name, module, asks, file, versions }`, each
version `{ version, from, askAgain, text, hash }`: `text` the file's path,
`hash` the lowercase hex SHA-256 of its text with each CRLF read as LF, and the
same `hash` `policy` answers. A checkout that rewrites line endings so changes
no hash, and a hash kept with an acceptance names the same words on every
machine; of a file written with LF it is what `shasum -a 256` prints. The text
map prints a table, `Policy versions`, a row a version, the page a section, and
`diff` a line for a policy, for a version, and for a text edited under its old
number. The map shows each version's day and does not mark which is in force:
that is a fact of the date, and a saved map would go stale.

One line of unread text, naming the form: a call in another form, or in any
other file of the tree, a declared module's or not, one through a namespace,
`policy` imported and never called. A text that is no file and a second policy
of one name are each a line saying so. A test's are not read. Not seen, and no
line says so: `policy` re-exported or reached through an `import(…)`, and
versions or days that do not ascend, which `policy` refuses.

## Entry points

With a reader, each entry of a workspace package's `package.json` `exports` map
is an entry point, read by the unit entry-points, on the list `fastify-trpc`
(the server unit, then entry-points, template-calls, facts, command-registry,
port-calls, database-takers and policies), and never declared (a declaration
file exporting a value of kind `entrypoint` is one line, exit 2):
named by its import specifier (`<package>` for `"."`, `<package>/<sub>` for
`"./<sub>"`), its file the target as the tree reads it (`types`, then `import`,
then `default`), that target's `.ts` for a `.js` or `.d.ts`, or, under the
`outDir` the package's own `tsconfig.json` states, the same place under its
`rootDir`;
its names those the file exports, `export * from` a relative file followed,
values and type-only names apart, each sorted;
`exports`, the files those names come from, sorted, absent when none: the file
itself for a declaration, an `export { a }` of a name declared there and
`export default`, the file an `export { … } from "./x.js"` names, a followed
file's by the same rule, and a target that is no script itself;
`packed: true` when its package's `package.json` lists `files` (an array
naming one or more), what a pack of it holds, so it is installed and imported
outside the project, absent otherwise;
a pattern key, a target placed nowhere, a module form other than `.ts`, `.tsx`,
`.js` or `.d.ts`, a missing file and an export it cannot name are unread text,
and so is what `export * as ns from "./x.js"`, another package's names
re-exported and an `export { a }` of a name imported there export, one line each
naming the form to use (`export { … } from "./x.js"`, this package's own
names, `export { a } from "<where it is imported from>"` under the name it is
imported by, `default as a` or `b as a`, and `export { … } from` for a
namespace);
`map --format json` writes them as the manifest's `entryPoints`, absent when
none;
the page draws each on the row of the declared module or client whose path holds
its file, in an `entry points` column drawn only then, else in its unmanaged
module's row or outside any row, with its names and `packed` when it is, the
text map by its specifier in that column or the `Unmanaged` table, and, in an
`exported by` column drawn only when an entry point exports a file of a declared
module (its module found as coverage finds a file's), each entry point
exporting the row's module, `<specifier> (<n> files)`;
`diff` writes, after the other differences and their count, the heading
`entry points: N · added A · removed R · changed C`, then each entry point added
or removed (`+ entry point <specifier>`), each name added to or removed from
one (`+ <specifier> <name>`, `- <specifier> type <name>`), each file it
exports added or removed (`+ <specifier> exports <file>`, one line a file when
the list comes or goes whole) and each packed or no longer
(`+ <specifier> packed`);
no deviation names one.

## Unread text

text a reader could not read (the JSON's `reading.unresolved`: a
`prerender: true` config, a name a command's walk cannot follow
([the walk](the-walk.md));
after the units' lines, the layer rule's, a load in a declared module's or
client's file it cannot follow, `the layer rule cannot read a computed
specifier: …`, `… a require: …`, `… Node's module loader: …` or `… a
tsconfig paths alias`
([declarations](declarations.md)), none with `--reader none`)
is counted as `unread text: N` after `unresolved:`, each by its file and first
line, the exit code alone too.

### Outside the form

A line whose reader names the form it leaves, one of the catalogue
(`@psytogen/mapper`'s `forms.ts`, each form as the templates write it: `import`,
a static import; `procedure`, `endpoint`, `route` and `tool`, the surfaces';
`stack`, a statement of `buildApp` in no form of the request stack;
`flow`, a flow; `fallback`, a model's fallback; `caps`, an entry of a flow's
caps; `standing`, a flow the worker begins; `gate` and `ungated`, the rule a
signed-in person is held to and the services left open; `health`, what the
server's health asks; `holdings`, the list of
what the project holds of a person; `retention`, how long a kind of it is kept;
`migration`, a flow's migration;
`mark`, a mark saying whose a person's text is,
[declarations](declarations.md); `base`, a client's base; `render`, an `ssr`
page's render; `statement` and `table`, a write the SQL rule cannot read;
`repository`, a repository function whose reach meets the project's own code
it does not read or a write outside its form, [tables](tables.md); `service`,
a service whose file imports or uses what the service layer does not hold, or
whose body is not read whole, at its first line, [the service
layer](the-service-layer.md); `command`, a command registry,
[declarations](declarations.md);
`rule`, a rule a service
asks that is not written in the rule vocabulary, [access](access.md); `call`,
a page's call of the server, [its clients](project-client.md)), is no
unread text: it is a place, a file and a form, in one state of three
(`placeState`), `unread` for a line naming no form, `outside-the-form` or
`opted-out`. A place no opt-out marks is the deviation
`outside-the-form <file>: <line>; write <the form>, or opt the file out:
settings.optOuts { file, why }`, failing `declared`, exit 1,
the lines of the surfaces' forms (`procedure`, `endpoint`, `route`, `tool`), of
`flow`, `fallback`, `caps`, `standing`, `gate`, `ungated`, `health`, `holdings`,
`retention`, `migration`,
`mark` and `statement`
without the opt-out,
which no opt-out marks,
whatever the reader. `settings.optOuts` (`{ file, why }[]`, each file relative
to the project root, [settings](settings.md)) lists a file: its lines of every
other form print no deviation and are the report's `excusedLines`
(`{ file, form, text }`, by file, form and text, absent when none), drawn under
the opt-out by the text map, the page and `view`'s coverage panel, and the map
carries it under `optOuts`, by file,
with its `why` and the sha-256 of the file's text, drawn opaque (the text map's
`opted out:` lines, the page's `declared` check or its `Outside any row`), so
`diff` prints an opt-out added or removed as
one line, `+` or `- optOuts["<file>"]`, and a change of its code as that
hash's change ([diff](../commands/diff.md)). An opt-out
excuses the form lines alone: what any reader reads in the file is read and
checked as before. A file is named relative to the project root: a missing
file, a directory, a pattern, an absolute path or one with `..` is refused in
one line, exit 2, and one file twice, however written, is refused with the
settings' line. One silencing no line is `opt-out-unused <file>`, failing
`declared`. The `import` form's lines: each load the
layer rule cannot follow ([declarations](declarations.md)) and each stop of a
command's walk at a dynamic `import(…)` ([the walk](the-walk.md)). The `flow`
form's line: a flow file outside its one form, or a `flow(…)` or an
`agentType(…)` outside a declared module's `flows/<name>.ts`, its text the
flow's name, then `: ` and the first line of what left the form (a statement of
the body, an option, the tools given, a parameter; at the tools file where it
stands there; `flow(…) states no input` where that is missing), the name alone
where the file states no `definition` ([the
walk](the-walk.md)). The `caps` form's line: an entry of `FLOWS` in
`modules/Journal/limits.ts` under a name no flow has, as one renamed or deleted
leaves it, or one other than an object of caps written in place, a spread or a
computed key in it or in its place, its text the entry's first line; none where
a flow's line is reported, whose name may be the entry's. The `standing` form's
line: an element of `standing` in a module's `registration.ts` naming no flow
the project holds, or not a string written in place, its text `standing: ` and
the element, none where a flow's line is reported; or a `standing` in a
registration the project's `registrations` do not list. The `gate` form's line:
a registration's `gate` other than `gate` imported by name from its module's own
`gate.ts`, one beside another module's, or one in a registration not listed. The
`ungated` form's: an element of `ungated` other than a service imported by name
from its own module, one naming no service among them, a list not written in
place, a spread or a computed key in the registration, one in a registration not
listed, a listed `registration.ts` holding no `const registration`, or an
element of `registrations` other than a module's `registration` imported by
name. The `health` form's: an entry of `health` other than a gateway of its own
module imported by name, a spread and a computed key among them, a `health` not
written in place, or one in a registration not listed. The `holdings` form's:
`holdings` in `modules/Erasure/holdings.ts` other than an object written in
place whose every entry is `{ erase, read }`, each a repository function or a
gateway by its name, words such as `stays` beside them; a spread, a computed
key, a call or none; and an entry whose `erase` stops at what is not read,
naming both.
Under either no table is `table-unheld` ([tables](tables.md)). The `retention`
form's: a statement of `modules/Erasure/retentions.ts` other than an import,
`export {}` or an exported `const` each value of which is
`retention({ kind: "<kind>", after: "<n> days" })`, both strings written in
place and `<n>` from 1 to 99999; and a call of `retention` in any other file but
a test ([a project's GDPR support](project-gdpr.md)). Each text is
the form's name, `: ` and what left it. The `fallback` form's
line: an entry of `MODELS` in `providers/models/models.ts` whose `fallback(…)`
names a model other than by a string, its text the call's first line, that
model's fallback unread ([asks, tools and cost](asks-tools-and-cost.md), *A
model's fallback*). The `migration` form's line: an entry of a flow's
`migrations` other than as `add migration` writes it, its text the entry's first
line, that migration `unread` on the map ([the walk](the-walk.md)). The `base`
form's line: a web provider stating its client's base other than as `export
const BASE: string = "</p>";`, or none, its text `the client <c>'s base`. The
`render` form's line: an `ssr` page module setting its `clientLoader`'s
`hydrate`, any value, its text `the page <path>'s clientLoader sets hydrate`,
the page's render then unread ([its clients](project-client.md)). The `call`
form's line: a use of a client's `trpc`, an alias of it, `callerContext` or
`authClient` outside its form in a file a page's calls are read from (imported
from another file, its file imported whole or re-exported, an alias exported, a
name bound again), or a dynamic `import(…)`, a `fetch(…)` but `fetch("/<path>",
{ method: "<METHOD>", … })` of a route the server serves, both written as
strings, `new EventSource(…)`, `new WebSocket(…)` or `new XMLHttpRequest(…)`
there, bare or on a global, its text the first line of the expression or
statement, each place once, and no page whose files hold one has its calls read
([its clients](project-client.md)). The `statement` and `table` forms' lines: a
write the SQL rule cannot read, tagged or given as text to a call that runs on a
database for certain ([tables](tables.md)).

What the server unit passes over where it looks is a line of it too (its
rules by spelling, which may over-report and print nothing on a generated
project;
`readSilences` in `readers/silences.ts`; a surface outside its form is the
surface rule's line, above):
a `flow(…)` from `@psytogen/flow` in a `.tsx` file or a file of another form;
a `gateway(…)` from it in a file of another form, `a gateway is written in a
.ts file, gateway(fn, { sends, reaches }): <first line>`; a `deliveryFlow(…)`
from it in a file of another form, or in a `.ts` file anywhere but bound to
`export const delivery` beside the gateway it names, its name a string and its
options an object, `a delivery is written in its gateway's file, export const
delivery = deliveryFlow("<Module>.<gateway>", <gateway>, { waits }): <first
line>`; a `webhook(…)` from `@psytogen/runtime` in a `.ts` file anywhere but
bound to `export const hook` in a file of one gateway, its name a string and
its options an object naming its scheme in place, `a webhook is written in
its gateway's file, export const hook = webhook("<Module>.<gateway>", {
scheme, secret, limits }), its scheme "standard", "stripe", "github": <first
line>`;
a `runFeeder(…)` or `reactionsOf(…)` from it in any file but a test, which the
generator calls only in a reaction's test, `a reaction is its flow's on,
flow(NAME, (input) => Effect.gen(function* () { … }), { version, input:
ReactionInput, waits, on: ["<kind>"] }) in modules/<Module>/flows/<name>.ts:
<first line>`;
each file the surface rule reads besides the `.ts` and `.tsx` ones (a `.js`,
`.jsx`, `.mjs`, `.cjs`, `.mts` or `.cts` file, or a test file production code
imports), searched with every tag unknown (one that does not parse,
`does not parse: <first error>`);
and, with or without a schema, a tagged statement that starts as a write, or
reads a table of the schema, under a tag the rule does not read (of no origin
it reads, `String.raw`'s among them), one line naming the form, ``a write is
staged in a repository function, stageStatement((sql) => sql`…`): <first
line>`` or ``a read is made in a repository function, query((sql) => sql`SELECT
…`): <first line>``.
