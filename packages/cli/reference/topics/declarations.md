# Declarations

## What `check` looks for

With a reader, `check` also looks for each declaration in what the reader read,
where it looked: a declared surface whose name no sighting carries is
`surface-not-found` at its module's `surfaces.ts`, wherever the reader read, and
a declared name sighted under two bindings `surface-ambiguous` at each sighting,
a declared flow sighted in no file of its own module `flow-not-found` at its
`flows.ts`, a flow sighted in a declared module's file that the module does not
declare, or in any file no declared module covers (unmanaged code among them,
where no module can declare it), `undeclared-flow` at the sighting's file,
`undeclared-flow <file>: <name> is sighted as a flow but not declared`, a flow
file in its place that its module's `registration.ts` does not list in `flows`,
or whose module's registration `backend/src/wiring/worker/registrations.ts` does
not list in `registrations`, `flow-unlisted` at the flow's file, `flow-unlisted
<file>: no worker runs <name>: <registration.ts> does not list it; import its
definition there and add <definition>(deps) to registration's flows`, its
starts refused and its open instances waiting until it is listed, failing
`flows-declared` (nothing where the server holds no such list), a module's
`facts.ts` its `registration.ts` does not give in `facts`, or whose registration
that list does not hold, `facts-unlisted` at that `facts.ts`,
`facts-unlisted <file>: the server and the worker are not given <Module>'s
facts: <registration.ts> does not give them; import * as facts from "./facts.ts"
there and add facts to registration`, failing `declared`, a
kind a flow's `on` lists ([the walk](the-walk.md)) in a declared module's file
that no module's facts unit reads, `message_received` aside, compared only
when every declared entity's facts were read, `reaction-unowned` at the flow's
file, `reaction-unowned <file>: flow <name>
starts on the fact "<kind>", which no module's facts hold; a reaction takes a
module's facts or a party's messages`, failing `flows-declared`, a flow
listing `on` that a flow's step starts (its `starts`, its own continuation
aside), `reaction-started` at the starting flow's file, `reaction-started
<file>: flow <name> starts flow <started>, which lists on: the facts of its
kinds start it and nothing else does`, failing `flows-declared`, a
declared page no route of its client was read for under its name (the url
its route calls, `urls.<name>(…)`), a page read paired with the most specific
declared client its root lies under, `page-not-found`
at the file it is declared in (on a client whose `<path>/src` exists);
with `--reader none` nothing is looked for. A page read at a path outside its
client's base is `page-outside-base` at its paths file, with no opt-out
([its clients](project-client.md)).

It also compares what the reader read with what is declared the other way:
a page read under a declared client whose `<path>/src` exists (the most specific
declared client its root lies under) that matches no page the client declares,
by name, as `page-not-found` matches, is `undeclared-page` at the file
declaring the client's first page (where it declares none, the generated
project's pages file, `<service.path>/src/providers/pages/pages.ts`), once a
page,
`undeclared-page <file>: <name> is sighted as a page but not
declared` (a page read under no declared client is none; both page checks
read `clientPages` in `@psytogen/mapper`, the one pairing `map`'s site map and
`view`'s Map read for a page's status too);
and a sighting whose name a surface declares, in a file a declared module other
than the surface's `module` covers, is `surface-outside-module` at the
sighting's file, once a sighting (a surface sighted in its own module and in
another's is one, at the other's),
`surface-outside-module <file>: <name> (<binding>) is declared by module "<A>"
and sighted in module "<B>"`; a sighting in unmanaged code or under a client is
not compared; and a page's call of a surface no module declares is
`page-call-unknown` at the call's file, `page-call-unknown <file>: page <p>
calls the surface "<s>", which no module declares`
([its clients](project-client.md)). Each fails the check `surfaces-declared`,
exit 1, and is compared only when a reader ran (an MCP tool is a surface as any
other).

A surface declares its `name` and `module` alone. A
service in a declared module's file that nothing offers
([the service layer](the-service-layer.md)) is `service-unoffered` at its
file, `service-unoffered <file>: the service <name> is offered by no surface,
no command, no agent's tool, no step and no other service: offer it, or remove
it`. An agent type's agent tool offering no service, `agentTool(<svc>, …)`
importing a name no service sighting defines at its file, is `offer-unknown` at
the agent type's flow file, `offer-unknown <file>: <flow> offers <Module>.<svc>,
which no service defines: offer a service, as add service writes one`. An agent
type whose `RULES` ([a project's agent types](project-agent-types.md)) names a
tool it does not offer, or which offers a service whose rule admits a role that
`RULES` does not name, is `rule-unmatched` at the agent type's flow file,
`rule-unmatched <file>: the RULES of <flow> names <tool>, which it does not
offer: remove that line, or offer the tool` or `rule-unmatched <file>: <flow>
offers <Module>.<svc>, whose rule admits <admits>, and its RULES names no rule
for it, so a request for it is put to no role its rule admits: name it in RULES
by the rule its service asks`. Each fails `surfaces-declared`, exit 1, only when
a reader ran.

An agent type's escalation paths (its tools file's `ESCALATION`, [a project's
agent types](project-agent-types.md)) are read beside who may answer a request
for each tool as the map draws it, its `approvers` (from what the offered
service admits, whether `RULES` names the tool, and `actsFor`), each wrong one
`rung-unreachable` at the agent type's flow file. A path the agent type throws
at start on is one line: of a tool it does not offer, `rung-unreachable
<file>: the ESCALATION of <flow> names <tool>, none of its tools, so the agent
type throws at start: state the path by one of its tools' names, or remove
it`; of no rung, `rung-unreachable <file>: the escalation path of <tool> has
no rung, so the agent type throws at start: name its rungs in order, or remove
the path`. A rung a request for its tool cannot notify is one line a rung:
neither `user:<id>` nor `role:<name>`, `rung-unreachable <file>: the
escalation path of <tool> names "<rung>", neither user:<id> nor role:<name>,
so every access for it is refused: write the rung as user:<id> or
role:<name>`; a role who may answer does not name, one under a `signed-in`
rule, whose request is the acted-for person's own, or under another role's,
`rung-unreachable <file>: the escalation path of <tool> names role:<r>, and a
request for it is answered by <approvers>, so every access for it is refused:
<state> admitting role:<r>, or remove the rung`; a person where who may answer
names no role, `rung-unreachable <file>: the escalation path of <tool> names
user:<id>, and a request for it is answered by <approvers>, so the rung
notifies no one: <state> admitting a role user:<id> holds, or remove the
rung`, `notifies user:<id> only when the agent acts for them` where it is
answered by the person it acts for. `<state>` is `state the rule its service
asks, named in RULES, as one` for a service's tool, and `name it in RULES by a
rule` for any other, such as `delegate` or `navigate`. A person where who may
answer names a role, who may hold it, is none, and so is any rung but one
outside the form where it is `custom rule`. Where `RULES` does not name a
service whose rule admits a role (`rule-unmatched`), its rungs are judged as if
it did, so that one mistake is one line. Each fails `surfaces-declared`, exit
1, only when a reader ran.

A service, gateway, port or adapter sighted in a file a declared module covers
whose place under that module's `path` is not its kind's row of the table
([where things live](project.md#where-things-live): `services/<name>.ts`,
`gateways/<name>.ts`, `ports/<name>.ts`, `adapters/<port>/<name>/index.ts`, each
`<x>` one segment holding no `.`) is `out-of-place` at its file, once a thing,
`out-of-place <file>: the <service|gateway|port|adapter> <name> sits outside
its place; move it to <path>/<its row, its names written in>`, failing
`declared`, exit 1, only when a reader ran. One in unmanaged code or a
client's file is not compared, and no opt-out excuses one: `settings.optOuts`
excuses form lines alone, and a file the declaration's `unmanaged` lists is
unmanaged code. A flow outside its place is the `flow` form's line and a
template outside its directory a line of unread text naming its form
([readers](readers.md)), never this; a table's file moved is read where it
sits and not reported, its functions read as repository functions wherever
they are, for no reader sights a table by its file.

No declaration names the files that take the database client themselves, nor
the callers written in code: both are read, counted and never compared
([readers](readers.md)).

A project's policies are read from their `policy(…)` calls and declared nowhere
else ([readers](readers.md), *Policies*).

A gateway's delivery ([add gateway](../commands/add-gateway.md)) named other
than its gateway's `<Module>.<name>` is `delivery-misnamed` at the gateway's
file, `delivery-misnamed <file>: the delivery through the gateway
<Module>.<name> is named <delivery>; a message to outside:<name>/<destination>
is delivered by the delivery of that name, so name it <Module>.<name>`; a
service or a flow in a declared module's file sending to
`outside:<name>/…` that no delivery is named for is `send-undelivered` at its
file, `send-undelivered <file>: <sender> sends to outside:<name>/…, which no
delivery takes; write the gateway <name> with its delivery (psytogen add
gateway <name> --delivers), or send to a delivery's party`. Each fails
`declared`, exit 1, only when a reader ran.

A gateway's webhook named other than its gateway's `<Module>.<name>` is
`webhook-misnamed` at the gateway's file, `webhook-misnamed <file>: the
webhook of the gateway <Module>.<name> is named <webhook>, so its calls are
from outside:<webhook>/<source>; name it <Module>.<name>`, failing `declared`;
a surface of any binding, a command or an agent's tool among them, offering a
service that a webhook's route runs is `receive-unproven` at the file sighting
it (a command's
registry, an agent type's flow), `receive-unproven <file>: <surface> offers
<service>, which POST /<path> runs as its outside system once a call is proven;
offered here, it runs for any caller with no proof: offer it by that route
alone`, failing `surfaces-declared`. Each exit 1, only when a reader ran.

A surface a GET reaches that writes is `write-by-get` at the file sighting it:
a tRPC query or subscription (tRPC answers both to a `GET`, a subscription
over server-sent events), or an HTTP route whose method is `GET` or `HEAD`,
whose entry holds a write: a table's, an append, or a write,
a flow's start or a signal a service stages, read from the service it offers.
A write better-auth's mount makes
([readers](readers.md)) is the library's to guard and is not compared: a `GET`
it answers writes only through a value another site's link cannot know (a
signed token, an OAuth state) or the visiting browser's own session.
A browser sends the session's cookie (`SameSite=Lax`)
with a link from another site and no `Origin`, so the session reader's origin
rule ([access](access.md)) cannot guard it, and a crawler or a link preview
that follows the link writes too:
`write-by-get <file>: <name> is <a query, which a GET reaches | a
subscription, which a GET opens | a GET route | a HEAD route>, and the
service <service> writes: a link on another site makes a
signed-in person write through it; <offer it on a mutation, which tRPC never
runs for a GET | move the write into a service a mutation offers, which tRPC
never runs for a GET; a stream is offered by a subscription alone | register it
for POST, PUT, PATCH or DELETE>`, the second
for a subscription. A mutation, a route of another method, an MCP tool and an
agent's tool are not compared (none is reached by a browser's `GET`), and
neither is a surface whose walk stopped before it read a write (its stop is
reported already, outside the form or as unread text). A service whose
sighting reaches a gateway saying `sends: true` is reported as one that
writes, its line saying `the service <service> sends outside the project`
and `send through it` (a
subscription's `move the send into …`); a gateway saying `sends: false`, or
in no form read, is no send. It
fails `surfaces-declared`, exit 1;
compared only when the services were walked (a schema was found).

An HTTP route sighted at two call sites or more, in one file or two, declared
or not, in a module or in unmanaged code, is a server that cannot start:
Fastify refuses the second registration. Two sightings are one route when
their paths are one (two paths that differ only by a parameter's name being
one, `/p/:id` and `/p/:x`, as Fastify's router holds them; a parameter's
pattern, `:id(^\d+)`, and a literal colon, `::`, kept apart) and their methods
are one. At each file, each method and path a registration there
shares with another is `route-registered-twice` once, named by its method and
the path as that file writes it,
`route-registered-twice <file>: <METHOD> <path> is registered here and in
<other files, sorted, joined by ", ">`, or `… is registered here twice` for a
file holding it twice and no other file holding it; so `GET /x` in `a.ts` and
in `b.ts` give one at each, naming the other, and `POST /x` in `c.ts` none.
A page's route and two overlapping clients' bases are routes too, beside the
HTTP ones and never one with them: a page's path, at the file routing it, twice
in one client or across two ([its clients](project-client.md)), and the inner
base's `<base>/*`, at both web providers; `/about is registered here twice`.
No opt-out marks one: a route decides which page and which guard answer.
It fails the check `declared`, exit 1, beside `surface-ambiguous` and any other
the sightings give: a declared route sighted in its own module and in another's
is both `surface-outside-module` at the other's file and
`route-registered-twice` at each, neither hiding the other.

With a reader whose list holds the command registry unit (`fastify-trpc`),
each declared module's `commands/index.ts` is read as text,
never imported: its `export const COMMANDS = [ … ]`, each element an object
literal `{ name, run, … }`, or an identifier naming a `const` of the registry
or one a named relative import's file exports, `name` a string literal and
`run` a function or a name of one;
each name its entries give is one command of the module, never declared.
Anything else (`COMMANDS` exported another way or not at all, an entry, a
`name` or a `run` in another form, a `name` an earlier entry gives, since the
runner runs one command a name) is one line for each file it lies in, at its
first place, `the command registry: <first line>`, of the form `command`
([readers](readers.md), *Outside the form*); the entry is not sighted, or, for
its `run`, sighted with no `needs`.

## A platform part's purpose

A module of the layer `providers` or `wiring` is a part of the server's
platform, and says in one sentence what it does for the server and why it
exists, its `purpose`. Psytogen holds the sentence of each part `new` and an
`add` write (`GENERATED_PARTS`, `@psytogen/mapper`'s `platform.ts`), known by
its declaration's name, layer and path as written there, a client's by its
client's name (`<Client>Client` at `wiring/clients/<client>`); the generated
declaration states none. An edit to the part's files keeps it Psytogen's;
renamed or moved, it is the project's, and so is a part of a generated part's
name at another path. Any other declares `purpose: "<one
sentence>"` in its `defineModule`, and a declared purpose is always the one
shown. Whatever the reader, one with none, or a blank one, is
`purpose-missing` at its `module.ts`, failing `declared`: `purpose-missing
<file>: provider <Name> states no purpose: add purpose: "<what it does for
the server, and why it exists>" to its defineModule` (`wiring part` for a
module of `wiring`, `states a blank purpose` for a blank one). A business
module needs none; one it declares is read into the manifest, which `diff`
compares, and drawn nowhere. The manifest carries each platform part's
`purpose`, `diff` shows it as any field, and `map --around` gives it to the
part.

## Module paths

Whatever the reader, a `modulePaths` entry that is no directory is
`module-not-found` at the service's `psytogen.ts`. A module may lie anywhere
under the repository root, inside the service's directory or not: Psytogen's
declaration, `packages/cli/psytogen.ts`, lists each of its seven packages'
`src`.

The declaration is read from the service's `psytogen.ts` and, directly inside
each directory `modulePaths` lists, the files `module.ts`, `entities.ts`,
`surfaces.ts`, `pages.ts`, `flows.ts`, `readModels.ts` and `evals.ts`
(the mapper's `DECLARATION_FILES`, which the generator imports), and
from nowhere else: a page is declared beside a module (a generated project's
in the module `Pages`, `backend/src/providers/pages/pages.ts`), and a `pages.ts`
in a client's own directory is never imported, so the pages it holds are
declared nowhere. A file of one of those names in a listed directory is
imported, and so run, by every command that reads the declaration.

## Where a declaration imports from

A declaration file imports the declaration helpers (`defineModule`,
`defineSurface`, `definePage`, `defineReadModel` and the rest, with the nouns
they return as types) from `@psytogen/mapper/declare`: the package's entry that
loads the helpers and the vocabulary they check a declaration against, and
nothing of the reader, the extractor or the checker, so no parser. Every file
`new` and every `add` write imports from it, never from `@psytogen/mapper`, the
main entry the command line and the generator load, which exports the same
helpers beside everything else. A running server imports some declarations
(each read model imports its module's `readModels.ts` for its name and table),
and through `./declare` it loads none of the map. `check`, `map` and `diff`
read a declaration file whichever of the two entries it names.

## What is refused, and commands

Whatever the reader, a declaration the manifest's reference rules refuse
(`checkManifestReferences`: a name that names no declared thing: a layer's
`mayImport`, a module's `pages` and layer, a relation's `to`,
back-references and `reads`;
a name declared twice (a page's within its client: two clients may each
name a page `home`);
a path off the path rule;
an export of a kind no declaration file declares, such as `table`) is one
line, exit 2, from `check`, `map` and `diff` alike, naming its file and its
value. So is, at extraction, a declared surface, page, entity, module, read
model, eval, layer, client or store whose `name`, or whose `module` (a
surface, an entity, a read model, an eval) or `client` (a page), is not a
string that is not empty, so a name that is no string never reaches the
checker, `<file>: <kind>: <field> must be a string
that is not empty, found <the value as JSON>`; a flow and an eval are held to
strings by their own lines, `<file>: <kind> "<name>": <field> must be a
string`.

A command is never declared: it is an entry of its module's registry, its
`name` the words typed after the program to run it, joined by `.`
(`add.read-model`; a project's `<key>.<name>`), its module the declared module
the registry lies under; a declaration file's export of `{ kind: "command" }`
or `{ kind: "artifact" }` is refused as any kind no file declares is. What a
command writes is its service's ([the service layer](the-service-layer.md)); a
command offering no service (Psytogen's `eval`) draws no write, and
the check says nothing of what it writes.

A command's `needs` is read and never declared: its `run` walked
([the walk](the-walk.md), *A command's needs*), a name a local binds where it
stands being that local, read where it stands, never followed and never a stop;
a name a named,
non-type-only import binds from a workspace package, by a specifier its
`exports` map holds as a key (`<package>` for `"."`, `<package>/<sub>` for
`"./<sub>"`) whose file the unit entry-points reads as a script (`entryFiles`,
the file it reads that entry point's names in) and Node runs (the entry a
string, or an object of `types`, `import` and `default` strings alone whose
first key but `types`, in its order, names that same file), is followed into
that file when the walk reads it, as a named relative import is, into any
workspace package's source the tree includes;
every other stop, a workspace package's name among them (a package with no such
entry, a subpath its `exports` map lacks, an entry whose file Node may not run,
a default, namespace or type-only import of one, an entry whose file the walk
does not read), ending the walk each one line of unread text,
`the walk stops, <reason>: <first line>`, at its file, once however many
commands reach it, and what its code reads up to those stops read;
`@psytogen/flow`'s names, the engine's, are neither followed nor a stop there;
where the walk follows a name to the Env provider's file as `<file>:<name>` and
`name` is one of that file's config values, `name` is needed and not followed;
a function of the provider the walk follows (`trustProxy()`) needs the values
its body names, by the same rule, and nothing else of the provider is read;
`needs` is those names sorted, each once, `[]` when none, on every sighting.

A command's `offers` is read and never declared: the service its walk runs
through `runService` given a name bound to a service
([the service layer](the-service-layer.md)), `<Module>.<name>`, when every
call of `runService` the walk reads is given that one service so; absent
otherwise, a call given anything else (a parameter, a local, an expression)
among them. A call the walk reads counts whether or not the run reaches it.

`map --format json` writes a module's `commands`, absent when none (version 3),
in the reader's order, by name;
the page draws them in a `commands` column before `checks`, drawn only when a
module holds one, each command opening into `needs` (`<value> · read`, else
`unchecked`) and `offers` where read, and counts them `commands: N`;
`diff` reports them under `modules.<M>.commands`, and a changed reading as
`sighted command <name> <file>`.

## Fields the reader reads

A field the reader reads is never declared, so nothing the code states is
stated twice: a surface's `binding`, `shape` (a tRPC procedure's `.input(…)`
argument's whole text), `access`, `writes`, `reads` and an MCP tool's
`approval`, a page's `path`
(its route's url), `render`, `access` and `calls` (the surfaces its files call,
[its clients](project-client.md)), a flow's `version`, `input`, `migrations`,
`waits`,
`asks`, `offers`, `approval`, `starts`, `models`, `limits` and `reads`,
a module's `imports`, `takenBy` and `takes`, an entity's `facts`, an eval's
`points`, `changes` and `pass`.

`defineSurface`, `definePage`, `defineFlow`, `defineModule`, `defineEntity`
and `defineEval` refuse one (a type error, and at extraction one line, exit 2,
`<file>: <kind> "<name>": <field> is read from the code, never declared;
remove it`).

A surface's `writes` is read from the server unit's `reading.handlers`
([tables](tables.md)): the walk of the service it offers, from the repository
functions its steps call ([the service layer](the-service-layer.md)), no
surface's handler walked; a repository
function read in its one form, its reach its function and each top-level
function or object literal of the project its code names ([tables](tables.md)).
Each write the reach meets names:
- a database-client or tagged SQL write on a table of the schema, the table, by
  its database name;
- an append (a call of `stage`, `stageStart`, `stageSignal` or `stageRead`
  imported from `@psytogen/flow`, a write, a flow's start, a signal or a
  person's reading mark a service stages), by the
  file the
  append call is in, never the surface's: the one entity of the declared module
  covering that file, when it declares exactly one; the tables its entities'
  `tables` list, each by its database name, when it declares several; else, for
  one a repository function reaches in another file, by that function's file
  the same way; else (a module declaring none, unmanaged code or nothing) each
  facts table of the stores, and with none the field is absent: the journal's
  `begin`, through which a module's first flow's start stages it, is in
  `Journal`, which declares no entity, so that start writes its entity and
  `facts`;
- a service's `deliver` or `message` step, a message to a party
  ([the service layer](the-service-layer.md)), at the service's file: each
  facts table of the stores, a party's inbox being no module's entity;
- a call of `erasePersonStreams` imported from `@psytogen/runtime`, which writes
  to streams of any module: each facts table of the stores; one of
  `readPersonStreams` reads them;
- a call the reader reads as better-auth's mount ([readers](readers.md)), the
  tables of the declared module covering the call's file, each by its database
  name (Auth's `account`, `session`, `user` and `verification` on a generated
  project): the library writes through its own adapter, where no rule sees
  it; where that module names no table, the field is absent, never `[]`.

Sorted, each once, a table whose database name is an entity's that one name;
`[]` for a surface whose entry writes nothing, drawn `none · read`. Each
sighting of the surface's name under its one binding needs its entry; the field
is absent, drawn `unchecked`, for a surface with no sighting, a sighting with no
entry (one offering no service, but the MCP endpoint and the sign-in mount), a
reach that stopped (a name leading to the project's own code the reach does not
read, a statement given as text, a database client's call or a call of the
store's `append`, the
repository function outside its one form, [tables](tables.md)), and
on every surface with `--reader none` or a reader without the server unit. A
name a local binds where it stands (a parameter; a block's or a function's
declaration) is that local, read where it stands: never followed and never a
stop, whatever the file binds under its name at its top level or by an import.
An MCP tool's `writes` are its service's.

What a surface's `writes` leaves out, by design: what a package writes inside
itself, a library a service calls among them, better-auth's mount aside (read
by its form, [readers](readers.md)); a
flow's steps, which are the flow's (a surface that starts a flow does not write
what the flow later records, a step staging its own writes, which no
service's walk reaches); and an inline read model's rows, which the projection
writes inside the engine's append (`registration.ts`'s `inline`), outside the
walk's reach (`agent.configure` reads `["Agent"]`, not `agents`). Every
write but better-auth's mount's, which no per-file rule reads, is also in the
per-file writes, on its table's row (`writes sighted`),
which `facts-mutated`, `kept-differs`, `write-outside-owner`, `write-misplaced`
and `write-at-once` compare; no
deviation compares a surface's `writes`, there being no second statement of
it.

A surface's `reads` is read from the same `reading.handlers` entries, from the
same reach and under the conditions of its `writes` and one more: each sighting
of its name under its one binding needs its entry, and the field is absent,
drawn `unchecked`, with no sighting, an entry missing, a reach that stopped or
no entries read ([tables](tables.md)).
Each read the reach meets names:
- a tagged SQL read, or a search's (`nearestIn`, [readers](readers.md)), of a
  table of the schema: the read model whose
  `tables`, each resolved to its database name, keep that table, by the read
  model's name (each one, should two keep it); else the table, by its database
  name, as `writes` names a table;
- a read of the engine's journal (a call of the member `load`, `subscribe`,
  `highest`, `highestOfKind`, `noLaterThan`, `instance`, `instances`,
  `waitingFor` or `waitingCount` of the store, a value annotated `Store`,
  `PostgresStore` or `StoreReads` of
  `@psytogen/flow` or a same-file alias of one: a parameter or a local so
  annotated, a call of a project function whose return annotation is one, or
  `yield* JournalStore`; or a call of `rebuildReadModel` imported by
  name from `@psytogen/flow`), by the file the read call is in, as an append
  is: the one entity of the declared module covering that file, when it
  declares exactly one; its entities' tables, each by its database name, when
  it declares several; where that module declares none (the Journal's shared
  `follow.ts` and `signal.ts`, which a flow's follow service and its signal's
  service go through), by the file of the repository function whose
  walk reached it, the same way, when one did; else, or in unmanaged code or
  nothing, by the module the surface is declared in the same way, since a
  module's surface reaches another module's entity only through that module's
  own code; an MCP tool offering a service, by its service's repository
  functions as above; else each facts
  table of the stores, and with
  none the field is absent;
- a call of `outboxOf`, an outside party's delivery, or of a person's inbox
  read, `inboxPage`, `readUpTo` or `unread`, imported by name from
  `@psytogen/flow`, a party's messages, as a message to it is written: each
  facts table of the stores;
- a call the reader reads as better-auth's mount, as its write is named: the
  tables of the declared module covering the call's file, and with none the
  field is absent.

Sorted, each once; `[]` for a surface whose entry reads nothing, drawn
`none · read`.
On a generated project a module's `get` and `follow`, and each flow's
`<name>Follow` and `<name>Signal`, read the module's entity, and each flow's
`<name>Signal` offers its module's service `<Module>.<name>Signal` and writes
`facts`; `agent.configure`
and `agent.retire` read `Agent`, its configuration; each flow's `<name>Start`
reads what the service it offers reads (the module's first flow's and a later
flow's the module's entity; an agent type's `Agent`; the
answer's and the bench's none) and writes `facts`, and the record where its
service writes one;
`agent.list` reads the read model `agents`; a skeleton `add surface` writes
reads `none · read`. A journal read through a store the reader does not follow
(a parameter with no annotation or one naming the store in another form,
`Readonly<Store>` or `{ store: Store }`, a value of the project's own type,
another file's alias, a function's return not annotated, a Fastify decoration)
is not read. Its limits, beside the reach's: a class of the
project inheriting the store's method (`class Journal extends PostgresStore {}`
then `journal.load(id)`) is the project's own code, read where it stands, and
its call lies inside the package, so it reads nothing and is no line; so does
what a package reads inside itself (the engine's `startFlow`). A read missed
draws a reader too few; it hides no write.

The page draws a surface's `reads` after its `writes`. A read model's `read by`
lists the declared surfaces whose read `reads` name it, the pages whose `reads`
name it, then each sighted read of one of its tables by a surface not already
drawn (a sighting no declared surface holds, or a declared surface whose
`reads` is `unchecked`), `· sighted`; its `audience` is their known access. A
read model keeping no table (kept on read) is named by no read, so its `read
by` lists the pages that name it, then `surfaces unchecked`, and its `audience`
is `unchecked`. The text map draws no surface's `reads`; `diff` reports a
changed one at the surface's path.

A flow's `limits` ([the walk](the-walk.md)) are drawn on its row of the page,
after its `waits` and any `asks`, `tools` and `models`,
`<cap> <value>` by cap, joined `, `, then ` · read`, only where read; the text
map draws no flow's fields, and
`diff` reports a changed cap at
`modules.<M>.flows["<Module>.<name>"].limits.<cap>`.

A flow's `version` ([the walk](the-walk.md)) is the string its `flow(…)`
states, `"1"` as `add flow` writes it; an agent type carries none, its version
being the run time's. The page and the text map draw none; `diff` reports a
raised one in one line,
`~ modules.<M>.flows["<Module>.<name>"].version: "1" -> "2"`, since an
instance recorded at another version is not run by it ([its
flows](project-flows.md)).

A flow's `input` ([the walk](the-walk.md)) is each field its body takes with its
schema's text, read from its call and never declared; an agent type carries
none, its input being the run time's. The text map lists it, the page says
`input` on the flow's card and Input on the Flows screen, and `diff` reports
each field added, removed or of another schema ([diff](../commands/diff.md)): an
instance crossing from a version whose input lacked a field needs a `transform`
to supply it, unless the field is optional.

A flow's `migrations` ([the walk](the-walk.md)) are read from its call and each
one's file, an agent type's too, and never declared. The text map lists them,
the page says `migrates from` on the flow's card and on the Flows screen, and
`diff` reports one stated or removed ([diff](../commands/diff.md)).

## The manifest's read fields, imports and facts

`map --format json` writes the manifest at version 3, each read field the value
read, absent when none was (a flow's `waits` `{}` when it lists none);
the page draws each as `<value> · read`, else `unchecked`, a surface whose
binding was not read in an `unbound` column;
a version-2 manifest is one error.

A part's `file`, from the root, is read as a service's is and never declared:
a surface's and a flow's the file their sightings agree on (a tRPC procedure's
router, an HTTP route's routes file, a flow's `flows/<name>.ts`), a command's
the file its registry entry is written in, an entity's its `facts.ts`, a
table's the schema file it is a model of, a read model's its projection
(`readModels/<name>.ts`) where the tree holds it, a port's the file calling
`port(…)`; each absent where none was read. A page carries none and a
template its `files`. The page's panel lists it, `diff` reports it as any
field, and `map --around` names it with the test beside it.

A module's `imports` are read from the tree whatever the reader (`--reader none`
included): every other declared module a file it covers imports or re-exports
from, type-only imports, its declaration files and its tests among them,
resolved as `imports-legal` resolves it (a workspace package's specifier through
its `exports` target, one under the package's `tsconfig.json` `outDir` read at
the same place under its `rootDir`, as the entry-points unit reads it), sorted,
each once, `[]` for none (an unmanaged module a file imports is counted in
`imports into unmanaged code`, never here), and the page draws them on the
module's `imports-legal` check as `imports: <names> · read` where there is one.

Every module carries `takes`, read from the same imports as `imports`: each of
its files importing a file of another declared module, by its path, to those
files, a test's file (`.test.` or `.spec.`) never counted on either side,
sorted, each once, `{}` for none; what takes a module is read from the others'
`takes`. Where a module's file imports another's, the text's `Modules` table
gains `taken by` and `takes` columns before `checks`, each module's count of
the files of other modules importing it and of those it imports. A module
holding no part (no surface, command, service, flow, port, template,
repository function, entity, read model or table in it, and no entry point's
file) is a card of the server's composition on the map
([view](../commands/view.md)).

Two or more declared modules each reaching every other through those imports,
and so back to itself, are a loop, `module-cycle`, read whatever the reader
(`--reader none` included) and in any layers (an import of the loop the layer
rule refuses is its `forbidden-import` too): a thing two modules use sits with
one of them, so neither can be moved or tested without the other. It is one
deviation a loop, the largest set of modules that reach one another (two loops
sharing a module are one; a loop is never reported once per path round it,
since those can number far more than its modules), at the first file of its
first import, failing `imports-legal`, exit 1:
`module-cycle <file>: modules "<A>" and "<B>" import each other (<A> imports
<B> in <files>; <B> imports <A> in <files>); move what they share into a module
they each import`, and for three or more `modules "<A>", "<B>" and "<C>" import
one another in a loop (…)`, each import between two of its modules by importer
then imported, its files sorted, the last joined by ` and `, the others by `, `.
`--format json` writes it `{ kind, modules, imports: [{ from, to, files }],
file }`, the modules sorted; the map draws `imports-legal` failing on every
module of the loop, and the page the deviation on each one's row. A module's
import of its own files is none (a loop of files inside one module is that
module's own), and neither is an import of a client's file, unmanaged code or a
package, which no module's `imports` holds. A generated project holds none: the
content-security policy, which the server's headers and an `ssr` client's web
provider both use, is the provider `Csp` (`backend/src/providers/csp/csp.ts`),
which each imports.

A file's imports, the one list `imports-legal`, the unresolved imports and a
module's `imports` all read, are its static imports and re-exports (`import
type` among them), and every `import(…)` and type's `import(…)` (`typeof
import("…")`, `import("…").T`) whose specifier is a string or a template
literal with no hole. Nothing else is an import.

A client's import its bundler answers as an asset is neither resolved nor
unresolved, and no layer's rule reads it: a specifier ending `?raw`, `?url` or
`?inline`, whatever file it names (`import text from "./note.txt?raw"`, a
server file's text among them), and a relative one naming a file that is no
code by its extension, `.css`, `.txt`, `.json`, `.svg`, `.png`, `.jpg`, `.jpeg`,
`.gif`, `.webp`, `.avif`, `.ico`, `.woff` or `.woff2`, that resolves to no file
the map reads (`import "./site.css"`). A module's import of such a file stays
unresolved, as does a client's of a module that is missing.

Any other load is one line of unread text at its file, `the layer rule cannot
read <reason>: <line>`, the source line holding it, in source order, one a
source line: what it loads is not read, so the rule can neither resolve nor
check it. The reasons:
- `a computed specifier`: an `import(…)` whose specifier is no string and no
  template literal with no hole (`import(name)`,
  ``import(`./locales/${lang}.json`)``).
- `a require`: the name `require` standing as a value anywhere but as a
  member's or a property's key (`require("./x")`, `const load = require`,
  `{ require }`), and `import d = require("…")`.
- `Node's module loader`: an import, re-export or `import(…)` of `module` or
  `node:module` that can reach `createRequire` (it, `Module` or `default` by
  name, a default, a namespace, `export *`); a type-only import, and a named
  import of another member (`stripTypeScriptTypes`), is none.
A triple-slash reference loads nothing and is neither an import nor a line.
The lines are given for a file a declared module or a declared client covers,
its tests among them, where the layer rule checks an import, and for no other
file. Then each `tsconfig.json` at or above a file of the tree, inside the root,
that states `compilerOptions.paths` (itself or through a relative `extends`)
and stands above such a file is one line at the `tsconfig.json`, `the layer
rule cannot read a tsconfig paths alias`: an alias is not followed, so a bare
specifier naming no workspace package is a package's, neither checked nor
unresolved. Each line names the `import` form, so each is an
`outside-the-form` deviation unless an opt-out lists its file, whatever the
reader ([readers](readers.md), *Outside the form*). A computed `import(…)` a
command's walk stops at is two lines, the walk's stop and the layer rule's:
one says the walk cannot follow into it, the other that the rule cannot check
what it loads.

An import of `x.js` is tried at `x.ts` and `x.tsx` too, of `x.jsx` at `x.tsx`
and `x.ts`, of `x.mjs` at `x.mts`, of `x.cjs` at `x.cts`, as TypeScript reads
one. A path an include glob matches that is not a regular file (a directory
`dir.ts`) is no file of the tree. A file of the include that does not parse
ends the command naming it, `<file>: does not parse: <the parser's message>`,
exit 2, whatever its form: a client `.js` file holding JSX is one (the parser
reads JSX only in `.jsx` and `.tsx`, as the client's own build does), and is
renamed `.jsx` to be read.

An entity's `facts` are read by the `fastify-trpc` reader's facts unit from its
module's `facts.ts`, for a module declaring one entity: the exported
`const Fact`, `Schema.Union([ … ])` with `Schema` imported from `effect`, each
member `Schema.Struct({ type: Schema.Literal("<kind>"), … })` or a same-file
`const` of one, each kind once, sorted; any other form is one
unread-text line naming the file and that form, the facts then unchecked.
Each fact carries its fields, the struct's members after `type`, each
`<name>: <type>` with the type as written on one line, `Schema.optional(<type>)`
an optional field of `<type>`; a spread, a computed or shorthand key or a
method is one unread-text line, `<file>: a field of <kind> is not <name>:
<type>: <its first line>`, that fact's fields then not read and its kind kept.
Each fact's version is its kind's in the file's `versions`, 1 where it names
none, absent where `versions` was not read ([the store](the-store.md)); the
text map, its JSON and the page carry both, and `diff` names a fact added or
removed, a field added, removed or retyped and a version moved.

A fact's schema says which of its fields are a person's, by two marks of
`@psytogen/flow/personal`, an entry that loads `effect` alone: `person(<type>)`
on the field holding the person's id, a text, `ada` or `user:ada`, the same
person in either form ([the store](the-store.md)), and `personal(<type>)` on
each field that is theirs. Neither changes the field's TypeScript type, what is
recorded or what is read.
A personal field belongs to the nearest person around it: the one its struct
names, else the struct around that; where its fact names nobody, the first
person its entity's facts name. A field left unmarked is kept.

The map holds each mark apart from the type, whose text is then without it: the
`marks` of a fact, of a flow (its input's), of a wait (its payload's) and of a
table, by path, `{ "mark": "person" }` or `{ "mark": "personal", "whose": … }`,
`whose` the `named` field, or `of` whom it is where none is named:
`first-named`, the first person the facts name; `starter`, a flow's; `sender`, a
message's; `*` is a payload marked whole. A table's are read from
`tables/<name>.ts`, the struct `marksOf(<Name>)` is given there, `<Name>` its
model's. An agent type's input and messages are the run time's, their marks not
on the map. The text map lists every one in `Personal data`; the page says whose
beside a fact's field and a table's column, on a flow's panel and on its step;
`diff` prints one line a mark. No line of `check` says a field is unmarked; a
marked table no erasure reaches is `table-unheld` ([tables](tables.md)).

In a project with `add gdpr` the manifest's `retentions` says how long each kind
of a person's data is kept, `{ name, kept }` each: every entry of `holdings` but
`streams`, in its order, with its `gateway` where one erases it, then by name
each agent type, of a person's own conversations with it alone, and each flow
and entity a period names or a field marked `personal(…)` is in. `kept` is
`<n> days after their last active day` where a period reaches it, the entry's
own `stays` where it has one, else `until its person is erased`, which is said
of nothing while a period is not read. A kind with neither is not listed;
without `holdings` read there is no list. The text map prints it as `How long a
person's data is kept`; a table's panel says it of its entry, a flow's, an agent
type's, an entity's and the erasing gateway's of itself, as `personal data
kept`, an agent type's saying whose conversations it means, never an always-on
agent's, and how long what its agents remember is kept, the `kept` of the entity
`Memory`, whose period says there that it reaches no always-on agent's; `diff`
has a line a kind ([diff](../commands/diff.md)). A period no walk may keep is
`retention-refused` ([a project's GDPR
support](project-gdpr.md#data-kept-no-longer-than-stated)).

A mark is read in one form: called in place on a field of the schema, imported
by name, inside `Schema.Struct({ … })`, `Schema.Array(…)`,
`Schema.optional(…)` and `Schema.NullOr(…)` alone. Any other use in those files,
in a `const` of its own, piped or in a union, and a field naming what another
file holds one in, a `const`, a function or an export passed on, is one line of
the `mark` form ([readers](readers.md)); so is a struct's second person, and a
personal field of a `facts.ts` or a table that names no person at all, both of
which `marksOf` refuses as the file loads.

`emptied(schema, value, takes?)` empties the personal fields of a value, those
whose person `takes` answers true for, to the first their type decodes of
`null`, `""` and `[]`, so the value still decodes. `personal(…)` throws as the
file loads on a type with none of these, a number or a struct: put
`Schema.NullOr(…)` inside the mark. A text that goes where `""` is not accepted,
a vector's or a date's column, says so in its type, as the generated `vector`
does with `Schema.NonEmptyString`; the mark is then refused there too, and goes
on the list the text is in, or on a `Schema.NullOr(…)`.

`marksOf(schema)` lists each marked field by its path, `said[].text`, a fact's
kind first, `NoteKept.text`, and a personal one with the path that names whose
it is. A generated `facts.ts` ends its schema with
`export const marks = marksOf(Fact);`, so the file throws as it loads, naming
the path and the fix, on:

- a personal field where no field of the facts names a person;
- a struct with two `person` fields, whether or not a field of it is personal:
  give each a struct of its own;
- `person` on an array's items, a mark inside a mark, or one on a fact whole;
- a mark inside anything but a struct, an optional or nullable field and an
  array's items (a union in a field, a record, a tuple, a class, a recursive
  schema), or under a check or a transformation: mark it whole;
- a check added after the mark that its empty value does not pass.

The generator marks what it knows in what it writes: who made an entity, a
document or an agent, a document's title, text and chunks, a question asked
of a corpus, all a memory keeps, and the person of an `add table` row; a
corpus's flows say the search and the answer are their starter's
(`{ whose: "starter" }`). A document's words are its adder's, those an admin
put in their place among them. A field of the project's own is the engineer's
to mark, in the module's `facts.ts`, a flow's `Input` or a wait's payload; one
left unmarked is kept. What no erasure reaches, marked or not, is one list
([the store](the-store.md)).

`backend/test/integrated/<Module>.erased.test.ts`, which `add read-model`,
`add corpus` and an agent type's memory write, puts the module's sample facts
in its stored read models, erases everyone they name and fails on any personal
text a table still holds: a field newly marked is given a text in
`samples.ts`.

## Ports

A port is never declared: the unit port-calls reads each `port(…)`,
`adapter(…)` and `bind(…)` in place, as [add port](../commands/add-port.md)
writes them, and a declaration file's export of `{ kind: "port" }` is refused,
one line naming the kinds. The port's `file` is the file calling
`port(…)`, its `contract` `<variable>.contract`, its `members` its
interface's, and each adapter's `runs` the test files calling
`<port>.contract(<adapter>.make())` in a module's test or a live test
(`backend/test/live/`); a port is drawn only as read, so none
is drawn unchecked.

With a reader, `check` reports under `ports-contracted` an adapter no file read
runs through its contract (`adapter-uncontracted`, at the adapter's file);
the map draws a `ports` column, before `evals`, and a `Ports` table only when a
module holds a port, each port opening into its interface, contract and
adapters, each adapter with its module, file and contract (`✓ <files>`,
`✗ not run`), and `diff` prints, after its count line, `ports: N` and, under
each port that differs, a line for the port added or removed or its interface or
contract moved, each adapter added or removed, each price of an adapter's that
moved ([diff](../commands/diff.md)), each adapter whose contract status moved,
and the port's `ports-contracted` when its mark moved.

## Evals, a fact's evolution and templates

An eval is declared in its module's `evals.ts` (`defineEval`: `name`, its
directory's, `module`, `flow`;
its `points`, `changes` and `pass` read from its file, never declared), which
`add eval` writes from a skeleton on the module's first eval, inserting each
declaration at `// psytogen:evals`;
`check` reads each `<path>/evals/<name>/<name>.eval.ts` of a declared module as
text, whatever the reader, and its result `<name>.json`;
the file's exported `points` (an object literal of `{ after?, until? }` string
literals and `person?`, an array of them, the waits its person answers),
`changes` (an object literal's keys) and `pass`
(`{ score?, differing? }` number literals) are the eval's, each absent when not
read, and a value read that breaks the manifest's rules on evals (a point's or
change's name empty or twice, no change `none`, an empty `pass`) is one line at
the eval file, exit 2;
it reports `undeclared-eval`, `eval-file-missing`, `eval-flow-unknown` and
`eval-cases-refused` (its cases' listing refused, the line `psytogen eval`
refuses it with) under the check `evals-declared`, and a declared eval with no
accepted result as `evals with no accepted result: N`, named under it with the
`psytogen eval <Module>.<eval> --accept` that gives it one, a warning that
leaves the exit code alone;
whatever the reader, `check` reads each declared module's `facts.ts` as text for
its exported `versions` and `upcast` (object literals through `as const` and
`satisfies`, a version a whole number of at least 1 per kind, `upcast` keyed
`"<kind>@<from>"`;
a file exporting neither is not read, one line when it re-exports with a bare
`export * from …`, which may carry them;
either in another form one line of unread text at the file when a reader ran,
the module then unchecked): a kind at version `N` with no
`upcast["<kind>@<from>"]` for a `from` below `N` is `upcaster-missing` at that
`facts.ts`, exit 1, under the check `facts-not-mutated`, and each `(kind, from)`
below `N` that no `*.history.json` under `<service.path>/src` or
`<service.path>/test` records (the module's gate's set) is counted as
`fact versions unrecorded: N` after `evals with no accepted result`, named
`<Module>.<kind>@<from>`, a warning that leaves the exit code alone, printed
only when a module's `facts.ts` was read;
`check --format json` writes the reading as `evolution` and the versions as
`report.unrecorded`, each only when a module was read;
an eval's history recorded at an older version replays through the module's
upcasters, its steps' `readFact`, a missing one failing the case
`FactUnreadable`;
`map` draws each module's evals in an `evals` column from those committed
results, a module with a failing one drawn failing on its row, no database read;
`map --format html` holds no eval's run, its file the same on any machine
([map](../commands/map.md)); an eval's runs are `psytogen view`'s Evals
screen's.

A template is one directory directly under its module's templates root,
`<path>/templates`, named by the directory's name and read in place, never
declared; a declaration file's
export of `{ kind: "template" }` is refused, one line naming the kinds;
its `files`, `hash` and `slots` are read: the unit `templates`, inside the
unit `template-calls` on `fastify-trpc`, reads every regular file under the
directory at any depth, dot files included, parsing none, its slots each
`{{word}}` in its files but a file holding a NUL byte, sorted, where no
`template(…)` states them (a directory with no `template(…)` is also one
unread-text line naming the form), each
file's hash the sha-256 of its bytes and the template's the sha-256 of
`<path>\0<file hash>\n` for each file in path order, and a file directly under
a root, or an entry that is no file or directory, is one unread-text line;
`check` reports a hole of a `template(…)`'s text that
no slot names as `template-hole-unslotted` at its file
([add template](../commands/add-template.md)), under the check
`templates-declared`, shown,
as `map`'s `templates` column is (its cell listing the files and slots), only
where a template is read or such a deviation found;
and `diff`'s text lists, under `templates:` after its counts, each template
added, removed or changed, naming each file `+`, `-` or `~`, its general list
leaving their paths out.

A config value is read, never declared. With a reader, each export of
`<service.path>/src/providers/env/env.ts` is one when it is
`export const <NAME> = Config.<Kind>("<NAME>")`, however Biome breaks its
lines, after one `.pipe(…)` and one `Config.option(…)` are stripped, and
`secret` when `<Kind>` is `Redacted`. `map` lists each name, its secrecy and
the modules that import
it (a file no module covers, by its path), and each gateway the values it
reads, its `config`, a fact of its card on the page, never a group: the page
groups gateways by the system each `reaches`
([the service layer](the-service-layer.md), *What the map reads of it*).
Another form of export, or another read of config, is unread text
([a project](project.md)).

A project's own caps and the Psytogen packages it installs are read, never
declared, with a reader. Its `limits` is each `export const` of
`<service.path>/src/modules/Journal/limits.ts` but `NONE`, `FLOWS`, a
function and one declared with no value, and `MAX_PARAM_LENGTH`,
`REQUEST_TIMEOUT`, `ADDRESS_REQUESTS`, `ACCOUNT_REQUESTS`, `REQUEST_WINDOW`,
`MOST_FOLLOWS` and `FOLLOW_TIME` as
`<service.path>/src/wiring/server/app.ts` exports them,
each as a flow's caps are read ([the walk](the-walk.md)); its `psytogen` is
each `@psytogen` package under `overrides:` in the root's `pnpm-workspace.yaml`:
one held at an exact version, at that version, and one held at a tarball of
`vendor/psytogen/`, at the `version` of the tarball's `package.json`, then `+`
and the first 12 characters of its `psytogenBuild` where one is written, so two
packs of one version differ there, the archive read in memory and nothing in it
extracted or run. A file or an export not read is none, never a line; a tarball
that is not there, or that another package or none is read from, is none too,
and a line of unread text naming it ([readers](readers.md));
`diff` reports a
changed cap at `limits.<cap>` and a package moving at `psytogen.<name>`
(`~ psytogen.@psytogen/runtime: "0.0.0+67b402d20662" -> "0.0.0+3e572367ce9c"`).
