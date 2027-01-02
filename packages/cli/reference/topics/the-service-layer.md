# The service layer

A **service** is one piece of a module's logic, written once and offered by
any surface in one line; **the service layer** is a module's services
together. `@psytogen/flow` defines it:
`service({ name, description, input, run })`, its `input` one Effect schema,
given a Standard Schema face and its JSON Schema in place (both conversions
answer the schema itself), so the one object is a typed call's parser, an MCP
tool's listing and an agent's tool's input; its `run` an Effect, written in
`Effect.gen`, failing with a `Refusal` alone.

*Service* has other senses in Psytogen, each kept in its own words: an Effect
service, a value an Effect needs, named in its type, is a **requirement** here
(`Caller`, `JournalStore`, `Writes`, `Costs`, `Sends`); the back end
`psytogen.ts` declares is **the project's `service` declaration** (its
`export const service`); the operations service keeps its whole name; a
service of `compose.yaml` is a **compose service**; a system outside the
project, such as a model's API, is an **outside system**, reached through a
gateway. *A service*, alone, is always a module's.

A module's services sit in `backend/src/modules/`, beside the hosts that offer
them in `backend/src/wiring/`: the server, the command runner and the worker.
A host imports a module; a module never imports a host, the layer rule's
`forbidden-import` if it does.

## What a service may reach

A run reaches the outside world only through what it imports:
a **repository function**, one function of one entity's data that reads it or
stages a write to it, marked `repository(fn)`;
a **gateway**, a function that reaches a system outside the project, marked
`gateway(fn, { sends, reaches })`;
another service, whose `run` it yields, the caller and the unit of work
passing through, so two services write in one commit, a run that refuses
discarding what it staged, so a service that catches another's refusal
commits nothing of that one's;
its module's pure code;
and a **library**, a package the `package.json` nearest the importing file
lists in its `dependencies` (a workspace package among them), which the service
or its pure code imports and calls as any code, drawn by its name and never
read inside (*What the map reads of it*).
`repository` answers the function it is given; `gateway` answers one that runs
it, or a test's double while that test's effect runs (below), and that first
runs its `Sends` check when the gateway says `sends: true`, before the call or
the double. `sends: true` when a call sends something out of the project: the
function `gateway` answers requires `Sends`. `sends: false` when it only
reads: the function needs nothing a surface provides. Absent, or any other
value, `gateway` throws at the definition (`gateway: its sends must be true or
false, not <value>; …`). `reaches` names the system it reaches (`"git"`,
`"Postgres"`, an API's name), a non-empty string literal the options' type
requires, so one missing, empty or not a literal does not compile; nothing
reads it at run time, and the map groups gateways by it. Only a service's
run is given `Sends`, so a flow's
body, a step's own effect, a repository function, another gateway and a
hand-written `tool()` that call a sending gateway fail the type check; a step
reaches one by `inStep`. The check refuses a send inside an agent's tool's run
whose choice records no mark, through whichever runner the run reaches it and
in every fiber the run forks, and lets it through anywhere else, a runtime the
run starts itself (`Effect.runPromise` inside it) among it (`agentTool`,
below). A send is made when its call runs, before the run's writes commit: a
commit refused afterwards does not take it back, and a run killed after the
call and before its step's fact lands calls it again when it resumes, under
the same recorded approval.
A repository function's effect may require `JournalStore` and `Writes` and
nothing else, a gateway's function nothing a surface provides, and a
service's run `Caller`, `JournalStore`, `Writes`, `Costs` and `Sends` and
nothing else: each else fails the type check.

`Caller` holds `Calling { source, user, flow? }`: `source` the surface (`trpc`,
`http`, `mcp`, `agent`, `step`, `command`, or `page`, a server-rendered page's
loader), `user` the signed-in person `{ id, role? }`, none for a caller not
signed in, and `flow` the flow a step or an agent's tool runs in. A surface
gives `runService` the caller, or an effect that reads it (`Calls`): that effect
runs once, the first time the run asks (`yield* Caller`), and never for a run
that does not ask, so a route offering a service that asks no caller reads no
session (`GET /health`); a keyed call reads it first, for its receipt; a read
that fails fails the run as the server's error, never as a caller signed out.
Where the person is, the page of a message, is not the caller's: a message
carries it (`from`). `JournalStore` is the store a
repository function reads, the flow's own inside a flow and the server's
outside one, as `StoreReads`: its `load`, `highest`, `highestOfKind`,
`noLaterThan`, `instance`, `instances`, `waitingFor`, `waitingCount`, `rows`,
`clock` and `subscribe`, never
its `append`, `fork` or `setup`,
so a run writing through it fails the type check. `Writes` is the run's unit of
work: `stage(write)` puts a write on it, a step's `Recorded` with its strategy
(`fresh` at the `seq` read, `new`, `any` or `open`), and the surface that ran
the service commits every staged write once, all or none. A write staged after
the run has returned, from a fiber or a stream that outlives it, is in no
commit: it dies `service <name>: a write of <its facts' kinds> was staged after
its run returned, …`, naming no entity, since an entity's id may be a person's.
That one line, the message alone, is logged at the error level through Effect's
logger, which by default prints it to standard output; a project routes it with
a `Logger` layer of its own and silences it with `References.MinimumLogLevel`.
A service never writes itself.

A repository function writes to a table of its own, rows with no history, by
staging one statement, ``stageStatement((sql) => sql`INSERT INTO "note" …`,
refusals?)``: `sql` is the store's own client, handed at the commit, so no cast
of the store is needed and the statement runs inside the commit's transaction,
after the run's facts, its receipt and the inline projections, in the order
staged, landing with them or not at all: a refused or dying run, a stale commit
and a failing statement land none of it. `refusals` names what the run answers
for an outcome the engineer expects, each a `Refusal`, dying on an empty `next`:
`held`, when the statement meets a unique key another row holds; `none`, when
Postgres reports it changed, inserted or selected no row (`UPDATE 0`), so a
guarded update needs no `RETURNING`. Either rolls the whole commit back and
fails the run with that refusal, which every surface answers as a service's own
`refuse`. A statement, or an inline projection of what the commit wrote,
writing a value longer than its column holds (Postgres's `22001`) or an index
on it takes (`54000`, an incompressible key of some 2,700 bytes) is refused
alike, whatever its refusals name: `a value given is longer than the store
holds`, next `give a shorter one`, `invalid`. Any other failing statement is
the store's failure, the server's own error. A statement's text is written as
a fact's payload's is: U+0000 and a surrogate with no partner in a value it is
handed, a JSON value's (`sql.json`) among them, land as U+FFFD, bytes as given,
so text a run makes lands in a table as in the journal. A run staging
statements alone commits them alone. It is one statement under that tag, a
multi-row insert (`sql.insert`) among them, its rows not answered; one whose
first word, past white space and comments, is other than
`INSERT`, `UPDATE`, `DELETE`, `MERGE`, `WITH` or `SELECT` dies the append before
its transaction, and two in one text fail the commit `StoreError`. A commit
carrying statements that Postgres breaks on a deadlock runs once more, whole,
and a second deadlock running refuses it `another write took the same rows at
the same moment`, `next` `call it again`, `conflict`. The memory store, holding
no tables, runs none and so refuses none, and a fork or a rewind copies no row.
A write made anywhere else, or at once in a repository function, is a deviation
naming this form ([tables](tables.md)).

A repository function reads a table by ``query((sql) => sql<Note>`SELECT id,
text FROM "note" WHERE id = ${id}`)``, answering the statement's rows, with no
cast of the store: it runs at once, on a connection of the store's pool and
outside any transaction, so it reads what is committed, neither the run's staged
facts nor its staged statements, which land at the commit. One whose first word,
past white space and comments, is other than `SELECT` or `WITH` dies, nothing
run: a write is staged. A failing query dies, as a store's failure does in a
repository function. On a store with no database, a test's memory store or
`noJournal`, it builds no statement and dies `query: this store has no
database, so no table is read and no rows are answered; next: run the read on
a store with a database, as the server and an integrated test do, or have a
unit test name in the read's place what it answers`, never answering an empty
table: a unit test names what its code reads (`memoryUsers` in
`backend/test/users.ts`, a corpus's `memoryIndex`) or expects those words, and
a table's rows are an integrated test's.

`refuse(reason, next, kind?)` fails a run with
`Refusal { reason, next, kind? }`, the shape an ask's `refuse` answers and
`Unavailable` is, a plain object with no tag; it dies on an empty `next`. Its
kind, a `RefusalKind`, says what the refusal is, so that each surface answers
it in its own form: `forbidden`, a caller the service does not admit;
`not found`, a record that is not there; `conflict`, a record another holds or
wrote first; `invalid`, an input the service judges wrong; `unavailable`, a
system outside the project that could not be reached. A refusal naming none is
`forbidden`. Every runner hands a refusal on as its reason, next and kind
alone, one naming no kind as its two fields, so one that carries a tag besides
is never taken for a store's failure. A repository function lets a store's
failure die.

A kind tells a caller nothing its words do not. A service asks its read rule
before it reads, and refuses a caller the rule does not admit in the same words
and the same kind, none, whether or not the record exists; `not found` is said
only to a caller the rule admits.

## Running one

Three runners, each providing the caller, the store, the unit of work,
where a run reports its cost and `Sends`, so an offer that leaves one out
does not compile. Each refuses, before the run, an input holding a string, a
value or a key at any depth, that the store cannot hold as given (U+0000, or a
surrogate with no partner, which Postgres would hold as U+FFFD and so as
another; `unstorableIn`): `the input holds U+0000 at <where>, which the store
cannot hold`, `<where>` its keys joined by `.` (`text`, `rows.1.id`,
`payload.(a key)`) to its first 120 characters, never the text, next `give it
without U+0000`, `invalid`, nothing run and nothing written; `runService`
refuses a `key` so, `the key holds …`, before it reads. It is the one place a
caller's text is held to the store, but for the sign-in library's own writes,
which Auth's `databaseHooks` hold to the same `unstorableIn`
([a project's auth](project-auth.md)); text a run makes or a gateway answers is
the run's own, written as the store holds it, U+FFFD, in a fact's payload and
a statement alike:

`runService(svc, input, calling, store, { key? })`, outside a flow, commits the
staged writes in one append, each by its strategy, so a stale read fails the
whole commit `StaleWrite`, nothing of it landing, and retrying it is the
surface's to decide; it fails `Refusal | StaleWrite | StoreError`, and a surface
catches the last two by their tags (`Effect.catchTag(["StaleWrite",
"StoreError"], …)`), the refusal alone left. A staged statement's refusal fails
it with that `Refusal`, nothing of the commit landing, a keyed call's receipt
among it, so the key is free for its retry. A refused or dying run commits
nothing; one staging nothing writes nothing. `calling` is the caller (one the
project's code writes in place is drawn, [readers](readers.md),
*Callers written in code*), or an
effect that reads it, read when a run given it first asks and answered to every
run given it after, a stale commit's rerun among them, as the same caller; the
run's unit of work holds it, its staged signals are sent by it, and the commit
hands it to the store with the append (`AppendOptions.caller`). Given `key`, a
call that stages writes or statements keeps a receipt on `receipt:<key>`,
written new in the same append:
`service_ran { service, input, by?, source, for?, result }`. A key is given with
whom the answer is of (`{ key, for }`), which the compiler asks for: `"caller"`,
the caller's alone, or `user:<id>`, another person's too, kept as the fact's
`for`, so an erasure of either takes the result. An agent acting for a person is
that person's call, `by` theirs; acting for itself it names the person or nobody
does. `input` is the SHA-256 of the input's JSON form by its schema
(`Schema.toCodecJson`), each object's keys in order, so key order is one call
and two maps or two big integers are two; `result` the output as the store holds
it (JSON's), which the call answers too. The same call again under the key (the
same service, input, `by` and `source`) writes nothing and answers that
`result`; another call under it is refused `the key <key> already names a
call`, `next` `give each call a key of its own; one made again is answered only
to the caller known to have made it`, and so is every call under it of a caller
not signed in, `by` none, since nothing tells whether two of them are one: a key
runs their call once and never answers its result again. `by` is the person's,
an agent's, or an outside system's proven party. Where an erasure took the
result ([the store](the-store.md)), the same call succeeds with `ResultErased {
key, service }`, in the answer's type wherever a key is given, so what calls it
with one says what it shows then, and no generated surface gives one: it was
done, once, what it answered is gone, and it is not run again. A keyed commit
failing `StaleWrite` reads the receipt again: a run of the same call that landed
first is answered, another call's refused, and with none the `StaleWrite`
stands. A read, keyed or not, leaves no receipt; a refused call leaves none, so
the key is free for its retry. A statement under a key so runs once.

A store may state its caller statement (`postgresStore`'s `callerStatement`, a
repository function `(id, role)` staging one statement): a commit whose run
asked for its caller (`yield* Caller`), that caller holding a role, and staged
a write or a statement carries it first among its statements, given the
caller's id and role, through `runService`, `inStep` and `agentTool` alike, so
a role taken away after it was read is refused by the statement as the commit
lands, nothing of it written, a keyed call's receipt among it. A run that asks
no caller, a caller holding no role, a run staging nothing, a read and a store
stating none commit with no caller statement. A run one of whose statements
was staged `stageStatement(statement, refusals, { caller: true })` asks its
caller itself, and its commit carries no other; the mark is taken at its word,
nothing checking that its statement asks the caller.

`inStep(svc, input, roleOf?, { whose }?)` runs in a step's effect, `step(name,
inStep(svc, input))`, for the flow's starter (`source: "step"`, `user` its
`flow_started.by`, its role read by `roleOf` on the flow's store when given):
what the run staged is handed to the step's unit of work when it succeeds,
appended with its `step_completed` behind the flow's fence whatever the effect
makes of the answer, its staged statements run in that append after them, and a
resume and a replay answer the step from its fact; outside a step it does not
compile, the body providing no unit of work; a staged statement's refusal at the
step's commit fails the step with that refusal, final for that run of the
effect, so its attempts and its body see it as a refusal of the run, and a
`catch` in the effect never does; an input the service's schema does not read on
its type's side, a value a signal, a report or a model gave the flow among them,
fails the effect before the service runs, kind `invalid`, `<svc>: its input does
not match its schema (<what failed>)`, naming the field and never its value;
what the run spent is the step's `cost`; a refusal fails the effect with its
kind, and a step it fails records its words alone, `<reason>; next: <next>`.
`whose`, `"starter"` or a `user:<id>`, says whose text the answer holds, so an
erasure of that person takes it ([the flow at run
time](the-flow-at-run-time.md)).

`agentTool(svc, roleOf?, options?)` offers it to an agent: a `tool` of the
service's name, description and input, run for the conversation's starter
(`source: "agent"`, its role read when the tool runs). A service whose run
writes, or reaches a sending gateway, takes `options.approval`, `true` or
`false`; a service that does neither takes it or not. `true` puts each call
to a person as a request, run once granted and for the person who granted it
(*Approval* in [asks, tools and cost](asks-tools-and-cost.md)), and `false`
lets a write land, and a send be made, on its own, the mark handed to
`tool()`. A send is refused at the gateway's call when the choice records no
mark and no grant runs it: the run answers `unavailable` in the send's words,
nothing it staged is written, and what it spent is kept, even when the run
catches the refusal and goes on. What it staged is handed to the run step's
unit of work, and what it spent is the run step's cost, `answered(output, {
cost })`, and a refusal is answered `unavailable(reason, next)` whatever its
kind, a model being told the words alone, nothing written, with what the run
spent before it refused as its cost. A staged statement's refusal at the run
step's commit is answered so too, `tool_unavailable` in its words with what the
run spent, the run step not run again. Outside a flow it answers `<name> runs
only in a flow`; in a flow outside a tool's run step it dies.

A tool's run may stage writes itself (`stage`): the run step gives the run a
unit of work of its own and hands what it staged to its own when the choice
records `approval: false` or a person granted the call, so its facts land in
the run step's own append, behind the flow's fence, each write by its strategy
and named in `step_completed.entities`; a run killed before that append has
written none of them and the resume writes them once. Any other run that staged
anything answers `tool_unavailable`, nothing written.

Beside the three, `runUnitOfWork(effect, store)` is a host's way to write
through a repository function where no service runs, a project command that asks
no rule: it runs `effect`, which may require `JournalStore` and `Writes` alone,
on `store` with a unit of work of its own, and commits what it staged as
`runService` commits a run's, one append, all or none, a staged statement's
refusal its failure; it fails as `effect` fails, committing nothing.

Inside an agent's tool's run whose choice records no mark, a run that staged
a write or statement is refused before it leaves its runner (`runService`,
`runUnitOfWork` before the commit, `inStep` before it answers the step),
`<name> writes, and its write lands only once a person approves it or its
definition says approval: false`, next `tell the person; it needs their
approval`, `<name>` the service's or `runUnitOfWork`, nothing written; a run
staging nothing, a marked choice and any runner outside a run step pass;
held in every fiber the run forks, not in a runtime the run starts itself.

## What a service spent

A run that pays for a call, a model's through a gateway, reports what it
spent with `spend(cost)`, the cost a step's `StepCost` (`callCost` forms
one call's, [asks, tools and cost](asks-tools-and-cost.md)), on `Costs`,
which every runner provides; a gateway and a repository function may not
report one (each fails the type check), so the service that called the
gateway reports it from what the gateway answered. `spend` dies on a cost
lacking a field `answered` requires (`spend: its cost has no <field>; …`) and
on a second cost in one run, its own or a service's it yields: `service
<name>: its run spent twice, <model> then <model>; a step records one cost;
next: run each paid call in a step of its own`. The money is spent whatever
the run then does, so a cost is kept when the run refuses, where its writes
are not: `inStep` answers it as the step's `cost`, written on the step's
`step_completed` as an ask's is, once, a resume and a replay answering
from the fact; a step whose run refused fails and records nothing of the
run, its cost among it, as a failed step records none; `agentTool` records it
on its run step's `step_completed`, beside the output or beside
`tool_unavailable`. A run killed before its step's fact lands has recorded no
cost, and the resume records its own once. `runService`, outside a flow,
records it as `model_called` on a stream of its own, and so each call of the
project's models the service made and reported nothing of ([asks, tools and
cost](asks-tools-and-cost.md#a-call-nobody-reported)).

## A gateway replaced in a test

`replaceGateway(gateway, double)` runs an effect with `gateway` replaced by
`double`, a function of its shape (another fails the type check):
`effect.pipe(replaceGateway(embed, scripted))`, or
`replaceGateway(effect, embed, scripted)`. Every run of a service inside
that effect reaches the double, through `runService`, a step's `inStep`
(whose effect runs in a fiber of its own) or an agent's tool, in a flow the
effect runs; outside it, beside it and after it the gateway runs as written.
A sending gateway runs its `Sends` check before the double, so a send neither
marked `approval: false` nor granted never calls it.
A replacement inside another of the same gateway wins; a double that calls the
gateway it replaces reaches the gateway as written, so a double may count the
calls and pass them on (a sending gateway's double may not: a double requires
nothing, and a sending gateway's call requires `Sends`); two gateways of one
shape are told apart, each the function `gateway` answered. The double holds
for what the effect runs, a fiber it forks among it for as long as that fiber
runs; a stream a service answers reaches its gateway where the stream is run,
so a test runs the stream inside the replaced effect. It dies on a function
`gateway` did not answer (`replaceGateway: the function it was given is no
gateway; …`). The doubles live in the effect's context, an Effect reference
empty by default, never in a module's state, the environment or configuration,
so a production path reaches a double only by running its code under
`replaceGateway`.

## A flow started or signalled by a service

`stageStart(definition, id, input, { by?, from?, cut? })` stages a flow's start:
its `flow_started { flow, input, version, from?, by?, cut?, listing? }`, the
bytes `startFlow` writes for the same fields (a server that sends [live
traces](project-telemetry.md#live-traces) adds `trace` beside them),
written new in the run's one commit, so a record's first fact and the flow that
carries its long-running part land together or not at all. It fails `BadFlowId`
for an id no flow may be started at from outside a flow, and `InputRefused`, a
refusal of kind `invalid`, for an input the flow's `input` does not read, as
`startFlow` does, and answers `false`, staging nothing, when the id already
holds a fact; a start landing on the id between that read and the commit fails
the whole commit (`StaleWrite` naming the id outside a flow, `TakenId` in a
step); at a registered flow's `<flow>:<entity>`, an agent's or an outside
party's id every offer runs it again (`staleRefused`, below), so the start that
lost its race answers `false`, as one that comes after.

A generated project stages one through the journal's repository functions in
`backend/src/modules/Journal/registry.ts`, which `new` writes, over the
registered flows the offers hold (`useFlows`, `registeredFlow`):
`begin(flow, input, by, { from?, cut? })` stages `stageStart` of the registered
flow `flow` at `<flow>:<input.id>`, its input whole, `by` the starter and
`from` and `cut` beside it where given, its type argument holding `input` to
the flow's `Input`, `starterOf(flow, id)` reads who started that instance,
its row's `by`, none where there is none, `endOf(flow, id)` how its thread
ended, the holder's id and its end, none while it has not ended, and
`startsBy(flow, caller, { before?, limit }, mayFollow)` a page of the flows of
`flow` the caller started (`Store.instances`, by their party id) that a follow
sends them, each with its last words, in the one page form `page.ts` beside it
holds, which every list of rows takes: each flow's list service hands it its
own caller and its module's `mayFollow`. Every flow's
start is a service staging it with `begin`, so the start lands with whatever
else the service writes, all or none, and the map reads the start as a write;
the journal holds no start of its own; an input the flow's `input` does not
read is refused `invalid`, as any refusal is by the surface that called; `begin`
dies on an id the engine's `startIdProblem` refuses, and each generated start
asks `startIdProblem` of its id first. The module's `create`, called outside a
step, asks the module's `mayCreate`, reads the starter and the record, then
stages the record's first fact and `begin` of the flow it was written for, so
the record and its flow land together, both by its caller; an id whose record is
made or whose flow is begun it refuses `TAKEN`, of the kind `conflict`, nothing
written, whoever holds it, the holder among them. A corpus's `add` stages the
document's first fact and `begin` of its ingestion the same way, refusing
`TAKEN`, `conflict`, an id a document or an ingestion already holds, whoever
holds it, the holder among them; an id no flow may be started at each refuses
`the id "<id>" cannot be a flow's: <reason>`, of the kind `invalid`. A later
flow's start service, `services/<name>Start.ts`, reads the record and begins its
flow alone on a record the module's `mayStart` lets its caller start, refusing
a caller `mayStart` does not admit in `START_REFUSED`'s words, `<Module> <id>
is not one you created`, next `start it on one you created`, a rule's refusal,
`forbidden`, the same whether or not the record is there, and, of a caller it
admits to any, an id no record is created under, `<Module> <id> is not created`,
of the kind `not found`; an agent type's start service takes its agent's tools
from the agents' service `talk`, which refuses a caller the agent's `callers` do
not hold, and every caller of a retired or unknown agent, and gives them
`begin` as the `cut`.

A start or a signal such a service stages is counted where the server's store
writes it, whatever offers the service, as each flow's signal service is
counted: the store is `@psytogen/runtime`'s `capped(store, limits)`, which
`openStore` sets as the server's, the package's `mountWorker` handing it as
`served` with the project's `limits.ts`, the day's count the engine's
`capStarts`. A
start by a user of a flow whose entry in the journal's `FLOWS` states
`MOST_A_DAY` is counted with that user's starts of the flow in the last day
(an id ending `#1` counted, a later segment and a child not), the count and
the commit one transaction under the user's lock, whether or not a request
marked the run; a start or a signal with
no user is counted by the address on the caller of the run that commits it,
which `runService`'s commit hands the store with the append, read only when
there is one to count, once a caller for each entity however often its run is
run again: a request's caller (`trpc`, `http`, `mcp`, `page`) requires
its address, and no other has one. One past a cap is refused, nothing
written, the run dying with the
package's `TooManyRequests`,
which no surface owns and each answers in its own form: a typed call's
`TOO_MANY_REQUESTS` (429), a route's 429 with the cap's words, each with
`Retry-After` where the cap's window ends, an MCP tool's
error in them. A command's, a step's and an agent's tool's caller has no
address and what their runs write is never counted
([limits](project-limits.md)).

A refusal has two readers. Its caller, who may be a stranger, is told what
happened and what to do next, in words that name no source file, setting or
command of the project's; what only its engineer can act on goes to the
server's log, by `@psytogen/runtime`'s `tellLog(line)`: one stderr line,
`refused: <line>`, the same line once a minute at most, so a line names the
setting and never the caller or a count. A service that refuses for a setting
runs `refuseAndTell(line, reason, next, kind)` in place of `refuse`, one call
that does both, drawn on the map as a `refuse` is. A `TooManyRequests` carries
the line as its `cause`, and each surface answers `wordsOf(refusal)`, its
message, which writes that line, so a refusal that is taken back writes none
and a log reading down an error's causes holds it. A command's stderr is its
log, so whoever runs one reads both.

`stageSignal(definition, id, name, payload, { key? })` stages a signal to the
current segment of `id`'s thread, whichever segment `id` names
([the flow at run time](the-flow-at-run-time.md)), sent by the caller of the
run whose unit of work it stages on, the one the surface, the step or the
agent's tool that runs the service gave it, whatever `Caller` is provided
around the staging (on `runUnitOfWork`'s, which no service's run
opened, it dies naming the fix): `signal`'s checks and its read of the flow's
inbox, failing as `signal` does (`NoSuchWait`, `NotAdmitted`, `PayloadRefused`,
`NoSuchFlow`, `FlowEnded`, `KeyReused`), then the
`message_received { name, payload, from?, key? }` `signal` writes, `from` the
party the caller sends as, on the inbox in the run's one commit, so a signal
and the record it tells of land
together or not at all. Keyed, it is fenced at the inbox's highest `seq` the
read found, and a key the inbox already records for the same signal answers
that fact, staging nothing; unkeyed, it lands after whatever the inbox holds,
its thread's, a close beside it failing nothing. It answers the fact a
key sent again found, else none: the signal's `seq` is the commit's, so the
generated signal answers `{ id }`, the flow it went to. In a step or an
agent's tool it is staged on the step's unit of work, so a run killed before
the step's fact lands has sent nothing and the resume sends it once, with no
key; there the caller is the flow's starter, so a step answers the waits its
starter may, and an agent's tool none.

Each flow's signal is a service of its module, `<name>Signal`
(`services/<name>Signal.ts`, which `add flow`, `add agent-type` and `add corpus`
write for every flow), whose run is the journal's service `signal`
(`Journal/services/signal.ts`) with the flow fixed, its input the journal's less
`flow`. The journal's `signal` is one call of `@psytogen/runtime`'s
`admitSignal`, handed `MAX_SIGNAL_BYTES` and the repository functions
`holding` (the thread followed to its holder) and `send`
(`Journal/registry.ts`, over `stageSignal`, which sends it as the service's
caller): the engine holds the waits' rule for the caller every offer builds,
the package every refusal of a signal in its words
([the flow at run time](the-flow-at-run-time.md), *A signal's admission*), and
the signal is staged through `send`, so a service that runs it beside a write
of its own lands both in one commit or neither. Each flow's follow is a service
of its module too, `services/<name>Follow.ts`, written for every flow: it asks
the module's `mayFollow(caller, { starter })` in its `rule.ts` of the starter
the flow's row records, none while it has no row, refusing `forbidden` in
`FOLLOW_REFUSED`'s words; then it reads the flow through the journal's
repository function `watchFlow(flow, id, after)` (`Journal/follow.ts`), which is
handed no caller and no rule, waits for a flow with no row, and answers the
thread's segments (`@psytogen/runtime`'s `followSegments`, the thread followed
to its holder by `holdingIn`), each with its starter and its events as the
caller given them is shown them, a held flow's `resume` named only where the
engine's rule lets the caller send it; it hands on, as `after`, the event its
input's `lastEventId` names only where `mayFollow` admits its caller to the
starter of that event's flow (`starterAt`, in the same file); and it answers
the events of each segment `mayFollow` admits its caller to, a stream, which a
subscription offers. With
auth, each flow's list is a service of its module too,
`services/<name>List.ts`: it asks the module's `mayList(caller)` in its
`rule.ts`, `rule(signedIn)`, refusing in `LIST_REFUSED`'s words, then hands
`startsBy` its caller, whose party id, `user:<id>`, it reads, never an
input's, and its `mayFollow`, and answers the caller's own flows of it that a
follow sends them, each with its last words.

## How a generated project offers one

`psytogen add service <Module>.<name>` writes a service of a module
(`backend/src/modules/<Module>/services/<name>.ts`), and
`psytogen add surface <Module>.<surface> --binding <binding> --offers <name>`
(`--kind` on `trpc`) offers it, one line on each binding, naming no service
writing one of the surface's name ([add service](../commands/add-service.md),
[add surface](../commands/add-surface.md)). A module `add entity` gives an
entity holds its repository, `repository.ts` (`load`, `append`), and its rules,
`rule.ts`,
each `rule(…)` in the words `@psytogen/flow` gives ([access](access.md), *A
rule, in its words*), `mayCreate` and `CREATE_REFUSED` alone; each other rule
and read is written while absent by the command that writes its first caller:
`add flow` writes `mayRead`, asked `mayRead(caller, { owner })`, and
`REFUSED`, the read rule, `mayFollow`, asked `mayFollow(caller, { starter })`,
and `FOLLOW_REFUSED`, the follow rule, and the repository's `ownerOf` and
`watch`, each pure, which its services import; its `get` and `follow`, which
`add flow` writes on its first flow, are two of them, each asking the read rule
before it reads, and each flow's `<name>Follow` asks the follow rule.
`add read-model`, `add agent` and `add corpus` write the repository's `Held`
and `next`, a stored read model's row and its fold, with the module's first
stored read model.
`psytogen add gateway <Module>.<name> --reaches <system>` writes a gateway
beside them
(`backend/src/modules/<Module>/gateways/<name>.ts`), which a service imports to
reach a system outside the project ([add gateway](../commands/add-gateway.md)),
and `psytogen add surface <Module>.<name> --binding command` a project command
offering one ([add surface](../commands/add-surface.md)).

The offers are a provider's, `backend/src/providers/offers/offers.ts`, which
`new` writes, below the modules, so every module's surfaces and every host reach
them, and the journal, a module, holds no host's library: `serve(svc)` a typed
call's resolver and `serveStream(svc)` a subscription's, each a procedure's
`.query`, `.mutation` or `.subscription` given `.input(svc.input)`, so tRPC
decodes by the service's one schema; `handle(svc)` a route's handler, decoding
the route's query, body and parameters together by the schema, the path's
parameters last so a query or a body never replaces the path's id, 400 naming
what failed when they do not decode, its answer sent as JSON, or, given a
second argument, `handle(svc, { type, cache })`, as a document's text of that
content type, its `Cache-Control` `cache` (`add seo`'s routes), a refusal or a
failure answered as any route's, with neither; a service answering a
`Download` of `@psytogen/runtime` (`download(body, { type, size, name })`) has
its file sent as it is read, to be saved and never shown, by the headers
[add files](../commands/add-files.md) lists;
`receive(url, hook, svc)` the route `POST <url>` an outside system calls, a
plugin registered in a scope of its own (`app.register(receive(…))`), which
a paragraph below states; and
`ran(svc, input, calling)`, what
the MCP endpoint runs a tool's service with. Each runs the service with
`runService` for the caller the request's session and address give
(`callingOf(source, session, address)`; none signed in under `--no-auth`),
one caller for each call, each tool call of an MCP request its own, the
address read through `@psytogen/flow`'s `ipOf`, a route's session read by
`handle` only when the service asks who is calling and once for the request,
however often a stale commit runs the service again (a
route's `requireSession` hook, where it has one, reads it before the handler
whatever the service asks), a typed call's source `page` where its context
says so (a server-rendered page's loader), on the server's
store, read when the service touches it (`useFlowStore`, `flowStore`), a store's
failure the server's error. A refusal is answered by its kind from one table,
`ANSWERS`, a command's exit code by the engine's `perform`, each surface with
`<reason>; next: <next>` (the engine's `said`):

| kind | typed call | route | command |
|---|---|---|---|
| `forbidden`, or none | `FORBIDDEN` | 403 | exit 1 |
| `not found` | `NOT_FOUND` | 404 | exit 1 |
| `conflict` | `CONFLICT` | 409 | exit 1 |
| `invalid` | `BAD_REQUEST` | 400 | exit 2 |
| `unavailable` | `SERVICE_UNAVAILABLE` | 503 | exit 75 |

A kind outside the table, reached by a cast, is answered as `forbidden`. An
MCP tool answers every kind the same way, its words marked `isError`, as an
agent's tool tells a model the words alone. A write another landed first
between the service's read and its commit (`StaleWrite`) is a refusal too,
`conflict`, `what this call read changed before its writes landed`, next
`call it again` (`STALE`), nothing of the call landing, but at a flow's id or
its inbox, the id one a start from outside takes (an instance's of a flow the
host registered, `<flow>:<entity>`, an agent's or an outside party's), or on a
party's inbox or reading (`user:<id>/inbox`, `user:<id>/delivery`): there
another start, signal, message or reading landed first, and the whole run is
run again, reading it, as often as one does, and answers as a call that comes
after, nothing of the lost commit having landed, but a run that reached a
sending gateway (`sends: true`) is never run again, its stale commit refused
`STALE` wherever it went stale, so a call sends once
(the engine's `staleRefused`, which every offer shares, a command's `perform`
among them;
every run of the call given its one caller, `runService`'s one read). A
commit fails at the first of its writes found stale, in the order they were
staged: a record's, whatever its id ends with, is `STALE`, run once. A typed
call's refusal
is thrown as `RefusalError` (`backend/src/providers/procedures/trpc.ts`), whose
words the error formatter keeps under every `NODE_ENV` whatever its code,
and which writes no stderr line: a refusal is the service's answer, never the
server's error. A call past one of the journal's caps is a typed call's
`TOO_MANY_REQUESTS`, a route's 429 and an MCP tool's error, each in the cap's
words, and any other failure of the server a route answers as the server's
error handler does.

**A route an outside system calls.** `receive(url, hook, svc)`, `hook` a
`webhook("<Module>.<gateway>", { scheme, secret, limits })` of
`@psytogen/runtime` (`scheme` `"standard"`, `"stripe"` or `"github"`, `secret`
read at each call, `limits` the project's `Journal/limits.ts`): its call is
counted by its address before anything of it is read, as a signal of a caller
who is not signed in (`ADDRESS_SIGNALS`, 429 past it, [its
limits](project-limits.md)); its body is taken as the bytes sent, of any
content type, at most `MAX_SIGNAL_BYTES` (413 past it, refused as it streams;
at 0, 413 before it is read); then `@psytogen/runtime`'s `provenCall` proves
the bytes received as the scheme signs, each an HMAC-SHA256 under the secret
compared in constant time (Standard Webhooks: `webhook-signature` of
`<id>.<timestamp>.<body>`, its delivery id `webhook-id`; Stripe:
`Stripe-Signature`'s `v1` of `<t>.<body>`, its delivery id the body's `id`;
both timestamps within five minutes of the server's clock either way; GitHub:
`X-Hub-Signature-256` of the body alone, no time signed, its delivery id the
body's SHA-256, [add gateway](../commands/add-gateway.md); a secret unset or
of no bytes proves nothing; a delivery id of no characters, more than 256 or a
control character proves nothing either), else 401 with what failed; parses
the bytes proven, UTF-8, as a JSON object and decodes it by the service's
schema with `key` the delivery id under its gateway,
`<Module>.<gateway>@<id>`, a `key` of the body's replaced (400 where they do
not); and names the caller the outside party
`outside:<Module>.<gateway>/<source>`, `source` the decoded input's (400 where
it names no party), no person and no session. The service is then run as that
party: a message it stages is from that party, under `key` a repeat of the
delivery writing nothing, and another message under it `KeyReused`, which the
service answers `conflict` (409); a rule asking for a person or a role refuses
it, a wait answered `anyone` alone admits it. Nothing else of the request is
read: no cookie, no query, no path parameter. Its answer is the service's, as
a route's. `psytogen add gateway <Module>.<name> --reaches <system> --receives
<scheme>` writes the hook, the route and its service ([add
gateway](../commands/add-gateway.md)).

A subscription whose service refuses `unavailable` before its first event is
answered `SERVICE_UNAVAILABLE`, which tRPC's client reads as a dropped
connection: it connects again, running the service again every few seconds
while its page is open, the subscriber's `onError` never called. A stream's
service over a failing gateway refuses with another kind or ends its stream;
no generated stream service refuses `unavailable`.

`serve`, `handle` and a command's `perform` take a service by the engine's
`Whole`, which
refuses at compile time one whose answer is a stream (`a stream is offered by
a subscription (serveStream) alone`), and so does the MCP tools file's
`tool()`: a stream is offered by a subscription alone, but for a `Download`, a
stream of one file's bytes, which a route's `handle` alone takes. An agent's
tool, `agentTool`, and a step's `inStep` take a `Whole` too: what either
answers is written in the journal, where no stream belongs.

The MCP endpoint runs the service each tool offers for the request's caller,
`source: "mcp"`, listing the tool by the service's description and input schema,
which the MCP library decodes a call by once; a tool's access is its
endpoint's, a role asked in the rule of the service it offers. A project
command runs one with `perform(io, <svc>, (input,
calling, store) => runService(<svc>, input, calling, store))`, `source:
"command"`, its user the one `pnpm command … --as <user id>` names, read with
their role by Auth's `userOf` before the command runs, else nobody signed in,
on the journal's store the command runner opens
with `openStore`, the inline read models kept and the modules' flows
registered, both handed to it (`io.store`, `io.flows`; a command handed no
store dies when its service touches one, and `noJournal`, the engine's store
of a project that keeps no journal, answers every read with nothing and
refuses every write in one line), so a command offering `create`, or a
corpus's `add`, begins its flow. An agent type's tools offer a service
with `agentTool(<svc>, roleOf, { approval: true })`, Auth's `roleOf` reading the
starter's role when the tool runs, `approval: true` so each call is a request
a person grants. A flow's step runs one with `inStep(<svc>, input)`, as the
generated `create` is run in its flow's first step; the start of the flow
`create` begins offers that `create`, as a mutation, with auth and without. A
corpus's ingestion start offers its `add` with `serve`, the ingestion's day
counted where its start is written, as every start's is.

A role a service needs is asked in its module's rule: `add service …
--access role:<r>`, or `add surface … --access role:<r>` naming no service,
writes the service asking `holds<Role>`, the module's `rule(hasRole(<ROLE>))`,
before anything else and refusing any caller it does not admit in
`HOLDS_<ROLE>_REFUSED`'s words, `this service is for a person holding the
role <r>`, next `ask an admin for the role`, so a procedure and a route, each on
the session's gate, an MCP tool, whose access is its endpoint's, and an agent's
tool, which runs for the person who started the conversation, answer only such
a person; a surface's `--access role:<r>` with `--offers` is refused. Each role
is named once, in `backend/src/providers/procedures/roles.ts`, and asked in a
rule alone ([access](access.md), *A rule, in its words*).

## What the map reads of it

The reader reads the structure by imports, never by walking a surface's
handler; a service's body is read for its steps alone (below), never for what
it reads or writes. A top-level declarator bound to a call of
`service`, `repository` or `gateway`, each imported by name from
`@psytogen/flow`, is a service, a repository function or a gateway; a name
is bound to one when its file declares it so or a named relative import names
a file that does and exports it by that name, `export { x as name }` read as
`x` (one hop: a re-export is not followed).

A surface **offers** a service when its handler is a name bound to one, or a
call one of whose arguments is (`serve(note)`, `handle(note)`,
`serveStream(follow)`); an MCP tool `tool({ name, service, approval })` offers
the one its `service` names. Its reads and writes are its service's
(below); what the service reaches is read from what its file imports, each
import not type-only, so two services of one file reach what the file imports:

- an import of `effect` or `@psytogen/flow`, or of `node:crypto`,
  `node:buffer`, `node:url` or `node:util` (the modules of the globals `crypto`,
  `Buffer`, `URL` and `TextEncoder`) or `node:path`, or of a subpath of one, is
  nothing; but
  `JournalStore`, `Writes`, `stage`, `stageStart`, `stageSignal`,
  `stageRead`, `stageStatement`, `query` and `runUnitOfWork` of
  `@psytogen/flow`, and a
  namespace or default import of it, give a run the journal, which is a
  repository function's, and leave the form (below);
- an import of any other package the `package.json` nearest the importing file
  lists in its `dependencies` is a **library**, named `@scope/name` or `name`,
  a subpath dropped: in the form, never read inside, and drawn in the service's
  `libraries`, as are those its pure files import; a package that
  `package.json` does not list there, one in its `devDependencies` alone or in
  a workspace root's alone among them, and a Node module but those above
  (`node:fs`, `node:os`), which reach past the process, leave it, a gateway's
  to import;
- a repository function is walked alone, its function's body with the rules of
  the reach ([declarations](declarations.md)), a `stage(…)`,
  `stageStart(…)`, `stageSignal(…)` or `stageRead(…)` of `@psytogen/flow` read
  as an append, a
  statement under the tag `stageStatement` hands its function read as a write
  to its table, `staged`, a statement under the
  tag `query` hands its function read as that function's read of its table, and
  a call of `load`, `subscribe`, `highest`, `highestOfKind`, `noLaterThan`,
  `instance`, `instances`, `waitingFor` or `waitingCount` on the store (a
  value annotated `StoreReads`,
  `Store` or `PostgresStore`, or one a same-file alias of them annotates, or
  `yield* JournalStore`), or a call of `rebuildReadModel`, `inboxPage`,
  `readUpTo`, `unread` or `outboxOf` of `@psytogen/flow`, as a journal read; a
  call there of a repository
  function of the same file is followed into that function, as if the caller had
  made its calls, and so is a name bound to a `Context.Reference` of `effect`
  whose `defaultValue` returns one (`() => fromTable`), the value a run reads
  unless it is given another, and each top-level function or object literal of
  the project its code names is followed, in its file or through a named
  relative import; that is a repository function's one form, and a name there
  leading to the project's own code it does not read (a class, a value made by
  `new` or by a call of a function of the project, a definer of another file, a
  default or namespace import of a relative file, an import it cannot follow),
  or a statement given as text, a database client's call, a tagged statement
  under a tag that is not the store's that writes or reads a table of the
  schema, or a call of `append` or `fork`, the store's writes, on any receiver
  but a package's import, leaves it outside the form, its reads and writes
  unread and its file one line,
  `outside-the-form <file>: the repository function <name> reaches <first
  line>` (form `repository`, [readers](readers.md); [tables](tables.md));
- a gateway is named and never walked, but that a gateway its file imports is
  reached with it: the system outside the project is on the
  map by the name its `reaches` gives, and nothing in it is read; its options
  are read in place, the gateway's second argument an object literal of two
  properties, `sends: true` or `sends: false` and `reaches: "<system>"`, a
  string of one line with more than spaces; any other form (a `const`, a
  spread, a computed value, a template, a third key, either missing) one line
  at its file, once a gateway, reached or not, `a gateway's options are
  written in place, { sends: true or false, reaches: "the system it reaches" }:
  <first line>`, what was not read left off the gateway; a gateway in a `.js`
  or other script file is not read, one line naming the form
  ([readers](readers.md));
- another service is followed, its own imports read the same way, each file
  once;
- a pure file is read as nothing, a module's core (`rule.ts`, `state.ts`,
  `decide.ts`) among them: a file whose every import, an import for its effects
  alone among them, is read as nothing above or is of a library or a pure file,
  that defines none of the three, re-exports nothing, imports nothing
  dynamically, uses neither `fetch`, `process` nor `globalThis` and makes no
  database client's call.

A library changes nothing else the reader reads: its call in a body is no step,
as pure code's is, and what it does is not drawn; a `yield*` of one is a body
not read whole (*A service's steps*). A service reaches a table only through a
repository function, so a statement given as text or a database client's call,
spelt as a repository function's reach reads them (above), in a service's file
or a pure file leaves the form.

Anything else a service's file imports, a package its `package.json` does not
list among them, and a
use there of `fetch`, `process` or `globalThis` nothing of the file binds, a
dynamic `import(…)` or a database client's call there, leaves the service's
form: each service of the
file is drawn unread at the first line doing so (*A service's steps*). A
journal read or
an append a repository function reaches in another file (a shared helper of
the journal) is named by
the function's module where the read's own file's module declares no entity;
the journal's own repository functions, `begin` and `starterOf` of
`Journal/registry.ts`, which each flow's start imports, and `watchFlow` of
`Journal/follow.ts`, which each flow's follow service imports, are walked as
any other is.

A service reads and writes what the repository functions its steps call read
and write, and what each service they call does, never what a function its
file imports and leaves uncalled does; a service whose body, or that of a
service it calls, is not read whole reads and writes nothing it can name: its
walk stops at that body's line, `stops` in its entry, and the surfaces
offering it are drawn `unchecked`. Each repository function a non-test file
defines is walked alone as well: `check --format json` writes it in
`reading.repositories`, `{ name, file, writes, reads, stops? }`,
a staged statement's write carrying `staged: true`, by file then name, and the
map in its module's `repositories`
([map](../commands/map.md)).

A call of `agentTool`, `inStep` or `runService` in a non-test file whose first
argument is no name bound to a service (an offer through a local alias, say) is
one line, once, `the reach stops, <runner> runs a service the map cannot name;
offer it by the name its service(…) is bound to: <text>`, unless its first
argument is a parameter of a function around it (an adapter's own, as in the
offers' `offers.ts`); it runs no service.

No surface's handler is walked: a surface that offers no service draws no
reads and no writes ([readers](readers.md)). A project command whose run's walk
([declarations](declarations.md)) calls `runService(<name>, …)`, the name
bound to a service, offers that service: it runs it, when every call of
`runService` the walk reads is given that one service so.
`agentTool` and `inStep` hand a service to a flow instead, which runs it in its
own steps.

An MCP tool offers the service its `service` names; its access is its
endpoint's, the route its server registers in its
own file, `tool({ name, service, approval })` its one form, `approval`
optional: a line holding anything else, a `role` among them, or a spread, is
no access read, `access unread`. An MCP
server's route whose every tool offers a service, `POST /mcp`, reads what they
offer together, its handler never walked. An agent's offer, `agentTool(svc)`
in an agent type's offers, is the service there and a tool of the service's
name, so a page may declare it.

The map's `offers` on a surface and on a command names the service as
`<Module>.<name>`, the module covering its file, else its name alone, and a
flow's `offers` names each service its agents' tools offer the same way, each
other tool by its name; a module's `services` lists each service its files
define: its name, file, description and input as written, what it reads and
writes (absent when its walk stopped), the services it imports and the
gateways it reaches, each `<Module>.<name>`, and `sends`, the names among
its gateways that say `sends: true`, absent when none, and `libraries`, the
libraries it and the services it imports use, by name, sorted, absent when
none ([diff](../commands/diff.md)); a module's
`repositories` lists each repository function its files define, its name and
file and what its own walk reads and writes, named the same way, and
`staged`, the names among its writes made at the commit, its appends' and its
staged statements' (each absent when its walk stopped); a module's `gateways`
lists each gateway a non-test file it covers defines, reached by a service or
not, its name, file, `sends` and `reaches`, each absent where not read, and
`config`, the configuration values it
reads, absent when none: each value of the Env provider
([declarations](declarations.md)) its file imports by name,
and each value a file of a declared module, its own or another, imports so,
where the gateway's file imports a value from that file, never through an
import of types alone, sorted. A value read in any other form is
the line [declarations](declarations.md) already prints, never a gateway's. A
gateway no service reaches is on the map and no line of `check`, its card drawn
unused but where the server's start or its health calls it, which its card
says; `diff` prints
a gateway added or removed, its `sends` or `reaches` changed, and its
`config` added,
removed or changed by a value, one line each.
A service in a module's file
that no surface offers, no agent's tool, step (`inStep`) or `runService` is
given and no other service imports is `service-unoffered`
([check](../commands/check.md)); a service that writes offered by a tRPC
query or subscription, or by a `GET` or `HEAD` route, is `write-by-get`
([declarations](declarations.md)).

## A service's steps

A service's body is read for its steps, in the order it runs, from its file
and the definers it imports, never run: its `steps` on the map, the module's
`services` row's one key for it; a flow's body by the same reader
([the walk](the-walk.md), *A flow's steps*). A step is one of:

- `caller`: `yield* Caller`, the caller read;
- `read` or `write`: a call of a repository function, a write where its walk
  above stages one, a read where it stages none;
- `gateway`: a call of a gateway, named and never read inside;
- `rule`: a call, given the caller (`yield* Caller` or a `const` bound to it),
  of a function imported from a relative file that defines no definer of that
  name: the module's rule asked (`mayRead`, `mayWrite`, `admits`);
- `service`: another service run, `yield* <service>.run(…)`;
- `spend`: `spend(…)`, a cost reported;
- `deliver`: `Effect.orDie(stageMessage(to, …))`, a message to an outside
  party, named by its delivery, the `<name>` of `outside:<name>/<destination>`
  that `to` opens with: a string, a template whose text before its first hole
  holds it or whose first hole is a same-file `const` string holding it, or
  such a `const` alone; the service, and each surface offering it or a service
  running it, writes the journal's `facts`;
- `message`: `stageMessage(to, …)`, yielded or under `Effect.orDie`, `to`
  opening as above with another party's prefix (`user:`), a message to that
  party, writing the journal's `facts` as `deliver` does; `to` opening with no
  prefix is not read;
- `refuse`: `refuse(reason, next, kind?)`, or a `const` bound to one and
  yielded later, its reason and next as written and its kind where the code
  writes one as a string (none is answered as forbidden);
- `branch`: an `if` and its `else`, a `?:` holding a step, a computation
  `Effect.try` runs, taken when it throws (its `catch` making a refusal), and
  each failure a step's `.pipe(…)` handles by `Effect.catchTag`,
  one a tag, `<step> fails <tag>`, its handler a refusal or, where the
  step's value is what the body returns, a value answered (`Effect.succeed`);
  `Effect.as` in a pipe names the answer;
- `each`: a `for … of`, the steps it runs for each; of a **registry**, a
  top-level `const` object literal whose every property is an object literal
  of names bound to repository functions and gateways, words written in place
  beside them passed over, walked by
  `for (const [name, entry] of Object.entries(<registry>))`, `entry.<key>(…)`
  is one step for each entry, the one under `<key>`, and the service reaches
  the gateways under the keys its file calls alone;
- `call`: a function of the service's own file the body runs, its steps under
  it, or hands, called, to a repository function that runs it; and
  `admitSignal(input, { … })`, `@psytogen/runtime`'s admission of a signal,
  `call admitSignal · @psytogen/runtime`, its steps the repository functions
  its object hands it, each a `read` or `write`, in the order written; a
  property naming no definer is no step; a third object, the service's own rule
  (`{ admits }`), is no step;
- `answer`: what the body, or the call it stands in, answers; a body that
  runs nothing answers `undefined`, as a flow's does.

Each dependency is named on the map by its name and the module covering its
file (none where no module does), in a reading by its name and file. A form
the reader does not follow (a statement other than a declaration, an
expression, an `if`, a `for … of`, a `return` or a block, or one after a
`return` or a refusal yielded; a `yield*` of anything else, or one the
reading does not reach, in a refusal's words say; a step on the right of
`&&`, `||` or `??`, or of `&&=`, `||=` or `??=`; a step in a pattern's
default, in an optional chain past its `?.`, or in a `.pipe(…)` argument; a
pipe or a handler of another form; a repository function, gateway or service,
a function of the file answering `Effect.gen`, or a name of the file bound to
one, named where no `yield*` runs it, as `Effect.runSync(append(…))`; an
`admitSignal` call handed no object, or one holding a spread or another
definer, or a third argument that is not an object of plain properties; a
repository function whose walk stops; a run answering anything but
`Effect.gen(function* () { … })`, a service's one form of run, as
`Effect.succeed(…)` or another service's run alone does), or a file that
leaves the form by what it imports or uses (*What the map reads of it*),
makes the whole body one `unread` step, the first line it stopped at: a body
read in part is never drawn. Its file is one line, at its first such service,
`outside-the-form <file>: the service <name> reaches <first line>`, form
`service` ([readers](readers.md)), which an opt-out may mark; a body read
whole is none. A repository function whose walk stops is drawn as the step
that calls it, `write` where its walk found a write, else `read`, what it goes
through `<Module> · repository · unchecked`, the stop its own and the
service's walk stopping with it. `psytogen diff` compares two sides' steps
line by line, each step its own line (its fields but the steps under it), so a
step inserted under a branch or not is one `+`, one taken out one `-`, a line
`<path>: <kind> <text>`; a body whose steps one side alone holds is one line,
`<path>: <n> step(s)`.

## What a service admits

Who a service answers rather than refuses is read from the rules it names,
never declared and never worked out from its code: its `admits` on the map,
beside its `steps`, in the words `anyone`; `no one`; `signed-in`, `owner`,
`starter`, `agents`, `listed callers` and `role:<name>`, in that order and the
roles by name, joined by ` or `; or `custom rule`. A rule named is an export
of a module's `rule.ts`, imported by a relative specifier, that the service's
`run` calls or gives a call (`scopeOf(mayRead, …)`), written in the rule
vocabulary ([access](access.md), *A rule, in its words*); an object exported
beside it (`REFUSED`) is none. A rule called reads `owner`, `starter` or
`agents` only where its second argument, an object literal, names `owner`,
`starter` or `agent` (`mayRead(caller, { owner })`), as the word refuses a
caller given no such record; a rule given a call reads all its words. A
service admits what every rule it names admits, and what every service it
runs admits; one naming none and running none admits `anyone`. `listed
callers`: `isListed`, a caller holding an address the record's `callers`
list, a list an admin records. A service whose `run` calls the run time's
`admitSignal` with an object literal naming `flow`, a string or a `const` of
one, and `name`, a string, holds that flow as its `flow` and that name as its
`wait` on the map; an object naming either otherwise is one line, `the service
<name> signals a flow by admitSignal, …` (form `service`). Handed a third
object, `{ admits: <rule> }`, a rule its module's `rule.ts` exports, for the
wait `end` or `retry`, the service states its own rule: it admits what that
rule admits, with the record `{ starter }`, and holds `ownRule` beside `wait`;
another form of it, or one for another wait, is one line, `the service <name>
hands admitSignal its own rule, …` (form `service`). `custom rule`: a
service that stages a signal (its body writes through a repository function
calling the engine's `stageSignal`, the journal's `signal`) stating no rule of
its own, whose waits' answers are each wait's, read at run time from the flow
holding the thread, and every service running it; a run of a service whose
body is not read whole; a service naming a rule not written in the
vocabulary, the rule's one line
`outside-the-form <rule.ts>: <name> is not written in the rule vocabulary` (form
`rule`, an opt-out allowed), never `anyone`. A test of the caller written in a
service's body is its own code, drawn among its steps and not read as a
rule. A body not read whole holds no `admits`: its one line is its file's
`service` line (*A service's steps*).
Generated code reads as its form: a module's `mayRead`, `owner or
role:admin` with auth and `anyone` without; its `mayFollow`, `starter or
role:admin`, `anyone` without; each `<flow>List` its `mayList`,
`signed-in`; the agents' `admits`, `role:<name>` or
`signed-in`; a corpus's `mayRead` by `--read` (its `get` and `follow` with
`{ owner }`, its `search` through `scopeOf`, its `query` with `{ owner }`
the caller's own id, and the `answerStart` and `benchStart` that run it); a
service written with `--access role:<r>`, `role:<r>`; a module's `create`
and `make` its `mayCreate`, a later flow's `<flow>Start` its `mayStart`
(`owner` with auth, `anyone` without), a corpus's `add` its `mayWrite` by
`--write`; the keys' `issueKey` `owner`, `listKeys` and `revokeKey` `owner or
role:admin`; Auth's `me` its `mayAskMe`, `signed-in`.
`listed callers`: the agents' `talk` and `send` and each agent type's
`<name>Start`, whose `mayTalk` is `rule(isListed)`; each agent type's
`<name>Run` and `<name>Stop` its `mayRun`, `role:admin`, the stop's handed to
its `admitSignal`. `custom rule`: the journal's `signal` and each
`<flow>Signal`, whose flow's card says the answer of the wait each sends.
A service whose body is the run alone of a service that stages a signal,
`return yield* <service>.run({ … })` in its `Effect.gen`, given `flow` a
string or a `const` of one, the object's last property with no spread after
it and no parameter of the run of its name, holds that flow as its `flow` on
the map (each `<flow>Signal`); any other run holds none but the
`admitSignal` form above; the page draws that flow's waits, or the one its
`wait` names, on it and on each surface offering it. `psytogen diff` prints a
change of `admits` as any value's.
A service's `starts` are the flows its `run` begins, each a call of a
repository function whose definition calls the engine's `stageStart` (the
journal's `begin`), its first argument the flow, a string or a `const` of
one, its fourth argument absent or an object with no spread, its place
`agent:<id>` where that object's `at` is `agentParty(…)`, in place or a
`const` of the run bound to it, else `<flow>:<id>`; a start read otherwise is
one line, `the service <name> starts a flow by <callee>, …` (form `service`).
Its `messages` are the parties its `stageMessage` calls reach, by the text
each opens with as its steps read it: `agent:<id>` for one opening `agent:`, a
flow's name for `` `flow:${at}` `` with `at` a `const` of the run bound to
`flowOn(<flow>, …)`, another opening `flow:` one line, `the service <name>
sends a message to a flow's party by stageMessage, …` (form `service`); any
other party is not listed. The page
draws a `starts` connector from the service to each flow it begins and a
`messages` connector to each flow whose party it reaches, `agent:<id>`
reaching every flow some service begins at an agent's id; each flow's card
says, for each place it is begun, who starts it and sends it messages there,
each with what it admits, and an agent type's inbox there; who stops it (`end`),
who resumes it (`retry`) and who signals it otherwise, each with the wait it
sends and that wait's answer, or the service's own rule, where it names one; and
an agent type's reply ([a project's
agent types](project-agent-types.md)); `psytogen diff` prints a change of each
as any value's.

## What the page draws of it

The map's page ([map](../commands/map.md)) draws the map's services. When some
module holds a service, the map gains a column of them directly after the
entities, since a module's logic comes before the surfaces that offer it,
`services`, each module's cell its services' count opening to each; the page's
counts gain `services: N` after the entities.

A service opened on the page draws its `description` and `input` as read,
`offered by`, its `reads` and `writes` as read (`unchecked` where its walk
stopped), the `services` it imports (`<Module>.<name>`) and its
`gateways`, each
`<Module>.<name> (outside: <system>)`, or `<Module>.<name> (outside: <system>,
sends)` where its `sends` names it, the system its `reaches` names or `not
named`, a gateway no module covers `(outside)`, named and never read inside,
its `libraries` by name where
it uses one, then its file; where it admits as read, a field `admits` after
its `input`, `<words> · read`. `offered by` names every surface
whose `offers` is the service, `<name> (<binding>, <access>)` (`access
unchecked` where its access was not read), `, approval` or `, no approval`
after an MCP tool's access where its mark is read, in the map's order; then,
by the runners the check output reads given the service, each agent type whose
`offers` name it, `<flow> (agent's tool)`, or `<flow> (agent's tool,
approval)` or `<flow> (agent's tool, no approval)` where that flow's
`approval` holds the service (`an agent's tool (agentTool)` where no agent type
names it), `a step (inStep)`, and each command whose `offers`
names it, `<command> (command)` (`a call (runService)` where no command names
it), or, where the check output holds no reading, `agents, steps and calls
unchecked`; `none` when nothing offers it. Where its steps were
read, a field `steps` after its `gateways`, `<n> · read`, or `unread, the
body drawn as the line where the reader stops`; then, after its file, its
steps, one a line in the order they run, each listed under the branch, loop or
call it stands in: its mark, its word (`CALLER`, `READ`, `WRITE`, `GATEWAY`,
`RULE`, `SERVICE`, `SPEND`, `REFUSE` with `NEXT` under it, `IF` and `ELSE`,
`EACH`, `CALL`, `ANSWER`, or `UNREAD`) and its text, and what it
goes through (`<Module> · repository`; for a write `staged` where every write
of its function is made at the commit, `at once` where none is, both, each
before its writes, where some are, and `repository` where the map holds no such
function; `repository · unchecked` where its walk stopped; then what the
repository function reads and
writes as the map holds it, `reads user`, `writes Order`;
`gateway, outside` or `rule`, `<Module>.<name> · its own steps`, a refusal's
kind); `▲` on a
refusal, `●` on the answer, `╱` on an unread body.

A surface that offers a service, a command among them, draws it after its
name in its summary on the page, `order.status → Order.status`, and, opened, a
field
`offers`, a surface's after its `access`, a command's after its `needs`; a
surface's, where its service admits as read, a
field `admits` after its `offers`, the service's. Wherever surfaces are counted
by their access without being opened, a surface whose service admits fewer
than its access lets through (`no one`, `custom rule`, or words holding neither
`anyone`, `signed-in` nor, under a role's gate, that role) is counted apart,
`<access> admits <admits> <n>`: the page's binding cells
(`5 · signed-in admits role:admin 5`) and its counts' `access:`, and the text
render's `access` column; a read model's `audience` names it the same way. A
surface whose service admits as many, or holds no `admits`, is counted by its
access alone.
