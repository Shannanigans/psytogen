# Vocabulary

The words the reference uses with a fixed meaning, in alphabetical order. Each
entry says what the thing is, then names the file that says more.

## Access

Who may use a surface, a page or a service: `anyone`, `signed-in`, or a role,
written `role:<name>`. A surface's own gate asks only whether somebody is signed
in; a role is asked by the service's rule. More: [access](access.md).

## Adapter

One way of answering a port: the code that does what the port asks by calling
one outside system. A port may have several, each held to the port's contract.
More: [add adapter](../commands/add-adapter.md).

## Agent

A record an admin makes that configures one assistant: its persona, its model,
its tools and its role. It is data, never code; the code that runs it is its
agent type. More: [a project's agents](project-agents.md).

## Agent type

A flow that asks a model, for the agent it is started for, with the tools and
models its code gives it. One agent type can run many agents. More: [a project's
agent types](project-agent-types.md).

## Always-on agent

An agent run on one thread of its own, at the id `agent:<id>`, which takes the
messages of anyone allowed to write to it and has no end of its own. An agent
type started at any other id is a conversation, begun for one starter, and it
ends. More: [a project's agent types](project-agent-types.md).

## Anchor

A comment line the generator writes into a project's file, `psytogen:` and a
name (`// psytogen:routes`), marking where an `add` command inserts its lines.
More: [the add commands](the-add-commands.md).

## Ask

A step of a flow that calls a model and records its answer, so a resumed flow
reads the answer and does not pay for it again. More: [asks, tools and
cost](asks-tools-and-cost.md).

## Briefing

The file at a project's root that a coding agent reads first, `CLAUDE.md` by
default. More: [new](../commands/new.md).

## Budget

The credits asks may spend, one credit being one US dollar: those of one
instance of a flow together, or those of one ask given a budget of its own. The
call that crosses it finishes, and the next is refused with no model called.
More: [a project's limits](project-limits.md).

## Caller

Whoever a service runs for: the surface the call came through, the signed-in
person if there is one, and the flow if one made the call. More: [the service
layer](the-service-layer.md).

## Cap

A limit a project sets: on what its flows may start, spend and take, or on what
one caller may ask of its server. More: [a project's limits](project-limits.md).

## Case

One recorded history that an eval runs from, kept in a file beside the eval.
More: [eval](../commands/eval.md).

## Child flow

A flow started by a step of another flow, its parent. It has its own id and
journal, and when it ends the parent is told. More: [the flow at run
time](the-flow-at-run-time.md).

## Client

A web front end of a project, a single-page application (`spa`) or one rendered
on the server (`ssr`), served by the project's server under a path of its own.
More: [a project's client](project-client.md).

## Command

A way in to a project from a shell: a named entry of a module's list of
commands, run by `pnpm command <name>`. A command of the `psytogen` binary is
another thing, a tool for working on a project. More: [a project's
commands](project-commands.md).

## Corpus

A module that keeps documents to be searched: the documents' facts, the flow
that takes them in, an index with a row for each chunk of text, and the search
over it. More: [add corpus](../commands/add-corpus.md).

## Coverage

The share of a project's files that lie under a declared module or client. It
says nothing of how much of the code the tests run. More:
[check](../commands/check.md).

## Declaration

What a project states about itself because its code cannot say it, such as its
modules, its entities and the names of its surfaces. `check` compares it with
what the reader found. More: [declarations](declarations.md).

## Deviation

One place where the code and the declaration disagree, or where the code breaks
a rule of the form. `check` names each with its file and fails on any; a
sighting is only something found, right or wrong. More:
[declarations](declarations.md).

## Drift

The difference between a project's files and what the commands in its recipe
would write today. A project is meant to change its files, so drift is no fault.
More: [drift](../commands/drift.md).

## Entity

One thing a project keeps track of, such as an order, whose facts are its
history. In the store the word is wider: an entity is anything facts are
recorded on, a flow and an inbox among them. More: [add
entity](../commands/add-entity.md).

## Eval

A flow's recorded history, cut at a point, run forward under a change, and
graded by a judge. It shows what a change to a prompt or a model does. More: [a
project's evals](project-evals.md).

## Event

One item a follow sends to a page as it happens. It is worked out from facts,
but for a piece of a model's answer, sent while the model is still writing. A
fact is stored for good; an event is only sent. More: [a project's
flows](project-flows.md).

## Fact

A record of one thing that happened, kept on the entity, the flow's instance or
the inbox it happened to, with its kind, its data and its number in order. It is
added and never rewritten, except that a person's data can be erased from it. An
event is only the news of one, sent to a page. More: [the store](the-store.md).

## Flow

A function whose steps and waits are recorded, so that it carries on where it
stopped after a crash or a long wait. It is the code; one start of it, carried
to its end, is an instance. More: [a project's flows](project-flows.md).

## Fold

The function that works out a state from facts, reading them in order. More:
[add entity](../commands/add-entity.md).

## Follow

A streamed answer that a page keeps open, to be sent the events of a flow or an
entity as they land. More: [a project's limits](project-limits.md).

## Form

The one way a kind of code is written, as the `add` commands write it. The
reader reads code in its form and reports what it cannot read. More:
[readers](readers.md).

## Gateway

A function of a module that reaches a system outside the project. It says which
system, and whether it sends something there or only reads. More: [the service
layer](the-service-layer.md).

## Guard

A check in a flow that lets it go on or pauses it with a reason, until a signal
lets it pass or refuses it. A guard given a time limit refuses when it runs out.
More: [the flow at run time](the-flow-at-run-time.md).

## Harness

The program a coding agent runs in, such as Claude Code. `new --harness` names
it, to write the briefing where that program looks for it. More:
[new](../commands/new.md).

## Held

The state of a flow's instance that has stopped and needs somebody: after five
failed runs in a row, a step out of attempts, code that no longer fits its
journal or is mistaken, or, for an always-on agent, a spent budget. A `retry`
signal sets it going again. More: [resume](../commands/resume.md).

## Inbox

Where the signals and messages sent to a flow, an agent, a person or an outside
system are recorded, apart from the flow's own facts. All the segments of a
thread share one. More: [the store](the-store.md).

## Instance

One start of a flow, carried to its end, with its own id and its own journal.
The flow is the code, and many instances of it can be open at once. A run is
less: one pass of the worker over an instance, which waits, fails and is run
again. More: [versions](../commands/versions.md).

## Journal

The record of everything a flow's instance has done, kept as facts in order.
When the flow resumes, each step already in it is answered from it and not run
again. The word also names all the facts in a project's database together, and
`Journal` is the module that holds them. More: [the store](the-store.md).

## Layer

A named group of modules and clients, with the layers its code may import from.
In a generated project the business modules are in the layer `modules`, what
they build on in `providers`, and what starts the server in `wiring`. More:
[declarations](declarations.md).

## Library

A package from npm or the workspace that a service calls as ordinary code. The
map draws its name and does not look inside. More: [the service
layer](the-service-layer.md).

## Manifest

Everything declared and read of a project, as one JSON document. The map is that
document drawn, as text or as a page. More: [map](../commands/map.md).

## Map

A project's parts and how they connect, drawn from its manifest: who can reach
what, and what each part reads and writes. More: [map](../commands/map.md).

## Mark

A word around a field in a schema that says the field names a person,
`person(…)`, or is that person's data, `personal(…)`, so that the data can be
found and erased. More: [declarations](declarations.md).

## Message

Words sent to a person, a flow, an agent or an outside system, recorded on the
receiver's inbox. A signal answers one of a flow's waits by name; a message is
addressed to whoever is to read it. More: [the store](the-store.md).

## Migration

The code that says how a flow's instances started at an older version, open or
failed, go on at the new one. A migration of the database is another thing, the
SQL that changes its tables. More: [add
migration](../commands/add-migration.md).

## Module

A directory of a project's code, declared with a name and a layer, that holds
everything about one subject: its entities, services, flows and tables. A
package is npm's unit, with a `package.json`, and can hold many modules. More:
[add module](../commands/add-module.md).

## Observatory

The map as a page in a browser, where an engineer reads a project and, with its
database, its running flows. More: [view](../commands/view.md).

## Opt-out

A file named in the project's settings where code outside the form is allowed,
with the reason. Some forms, a flow's and a surface's among them, allow none.
More: [settings](settings.md).

## Outside system

A system that is not part of the project, such as a model's API, reached through
a gateway. More: [the service layer](the-service-layer.md).

## Page

One screen of a client, declared with its name and what it reads and calls. The
reader finds its path in the client's routes. More: [add
page](../commands/add-page.md).

## Party

Anyone or anything that can send or be sent a message: a user, a flow, an agent
or an outside system, each with an id such as `user:<id>`. More: [the
store](the-store.md).

## Platform part

A module of the layer `providers` or `wiring`, which the server is built from,
such as its settings or its sign-in checks. It is not about the project's own
subject. More: [declarations](declarations.md).

## Policy

A document the project puts to its people: its terms, its privacy notice, a
consent. More: [a project's policies](project-policies.md).

## Port

The interface through which a module reaches one kind of outside system,
answered by any of several adapters, with a contract each of them is tested
against. The number a server listens on is another thing. More: [add
port](../commands/add-port.md).

## Projection

The code that writes a read model's tables from facts. More: [a project's read
models](project-read-models.md).

## Reaction

A flow started by facts and by nothing else: each new fact of a kind it lists
starts one instance. A message starts one only when it is sent to a person.
More: [the store](the-store.md).

## Read model

A view of an entity worked out from its facts to be read quickly, such as a list
of open orders. One kept `on-read` is worked out each time it is asked for; one
kept any other way has a table, which can be deleted and worked out again from
the facts. More: [a project's read models](project-read-models.md).

## Reader

The part of Psytogen that reads a project's code and finds its parts, as a named
list of rules. `fastify-trpc` is the one that reads a generated project. More:
[readers](readers.md).

## Recipe

The list of the `new` and `add` commands that wrote a project, kept in a file at
its root. More: [the add commands](the-add-commands.md).

## Refusal

An answer that says no and is expected, with the reason and what to do next. It
is not a failure of the code. More: [the service layer](the-service-layer.md).

## Repository

The functions that reach one entity's data. Each reads it or prepares a write to
it, which is saved when the service that called it finishes. More: [the service
layer](the-service-layer.md).

## Request

A tool's call that waits for a person's permission: what the agent wants to do,
for whom, and who may grant or decline it. More: [asks, tools and
cost](asks-tools-and-cost.md).

## Rule

A function in a module's `rule.ts` that answers whether a caller may do
something. More: [access](access.md).

## Segment

One part of a long flow's life. A flow with a long history ends its instance and
goes on in a new one that starts from a summary; each such instance is a
segment, and together they are a thread. More: [the flow at run
time](the-flow-at-run-time.md).

## Service

One piece of a module's logic, written once and offered by any surface in one
line. The service does the work; a surface is a way in to it. More: [the service
layer](the-service-layer.md).

## Sighting

One place in the code where the reader found a part it knows, such as a surface,
a service or a flow. A declaration says what should be there; a sighting is what
is there. More: [readers](readers.md).

## Signal

A named word sent to a flow, with data if it has any, which the flow's wait of
that name takes. It is recorded as it arrives, so a wait that opens later can
still take it. `retry` alone is taken by no wait: it sets a held flow going
again. More: [the flow at run time](the-flow-at-run-time.md).

## Step

A named piece of a flow's work whose result is recorded when it finishes. It is
the only place a flow reaches anything outside itself. More: [a project's
flows](project-flows.md).

## Store

The part of Psytogen that keeps facts in Postgres and reads them back, and the
tables it keeps them in. In a declaration a store is a database, the one its
tables are in. More: [the store](the-store.md).

## Surface

A way in to a service: a tRPC procedure, an HTTP route, an MCP tool, a command
or an agent's tool. The service does the work, and the surface says how it is
reached. The map keeps a command in a list of its own, and an agent's tool on
the agent type that offers it. More: [add
surface](../commands/add-surface.md).

## Table

A table of the database, of one of three kinds: one that holds facts; a read
model's, worked out from facts and never the only copy; or a stateful one, as
`add table` writes, whose rows are changed in place and keep no history. More:
[tables](tables.md).

## Template

A text with named slots that a module fills, such as a mail or a prompt. More:
[add template](../commands/add-template.md).

## Thread

A flow's first instance and every segment it goes on in, taken as one and known
by the id of the first. They share one inbox, so what is sent to any of them
reaches the one that is open. A flow may hand its thread to another flow, which
is then sent what comes to it. More: [the flow at run
time](the-flow-at-run-time.md).

## Tool

Something a model may choose to call while a flow asks it, most often one of the
project's services. More: [asks, tools and cost](asks-tools-and-cost.md).

## Unmanaged code

Files the project's declaration lists as `unmanaged`: known to be there, and
held to no form. A file that is neither listed there nor under a declared module
or client is a deviation. More: [tables](tables.md).

## Unread text

A line of code the reader could not read, which `check` counts and names so that
nothing is missed in silence. More: [readers](readers.md).

## Upcaster

A function that turns a fact recorded in an older shape into the next one as it
is read, leaving the stored fact as it was. More: [a project's
flows](project-flows.md).

## Version

A name a flow's code gives itself, changed when an instance already started
could not go on under the new code. An instance runs only at the version it
started at unless it is migrated. A fact's version is another thing, the number
of its kind's shape. More: [a project's upgrade](project-upgrade.md).

## Wait

A place where a flow stops, using no process, until a signal arrives or a time
passes. More: [the flow at run time](the-flow-at-run-time.md).

## Worker

The part of a project's server that runs its flows: it takes up each instance
that was started, resumes it when its wait ends, and tries again a run that
failed. It also hands new facts to reactions and to the read models kept
`after`. More: [a project's flows](project-flows.md).
