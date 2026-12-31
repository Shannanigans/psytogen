# Access

The reader reads a surface's access in one place, `accessOf` in the surface rule
([readers](readers.md)), only for a surface in its one form, from Psytogen's own
definitions, followed from where they are used and read by their generated form,
never by name: `t.procedure` `anyone`, the session check's `.use(…)` `signed-in`
(`protectedProcedure`, its refusal's words, where it gives any, by the name of
the constant that holds them), the hook `requireSession` `signed-in`, the guard
`AuthRequiredRoute`; an MCP tool its endpoint's access; a route with no hook
`anyone` where no server file calls `addHook` with `onRequest`, `preParsing`,
`preValidation`, `preHandler` or a hook not written as a string, but one whose
handler is a call of `@psytogen/runtime`'s `countArrival`, `countBatch`,
`joinRequest`, `refuseOtherSites` or `refuseWhilePaused`, the five a generated
server mounts, which ask nobody who they are; a surface outside its form none,
drawn by its name, never open or omitted; a page under no guard `anyone` where
no layout of the project's own or wrapping element sits around it;
any other builder, hook or guard, a role's among them, or a body edited out of
its form, reads none, shown `unchecked · builder: <name>`. A surface's gate is
`anyone` or `signed-in`; a role is asked in the rule of the service a surface
offers, never at its gate (*A rule, in its words*, below).

Unread access is counted: `check` prints `access unread: N`, each sighting and
page a reader read for which it read no access named under it,
`<file>: <name> (<binding>)` with ` · builder: <name>` when kept, a page by its
client root and `(page)`, then the binding's one form of a gate: `build its
procedure on publicProcedure or protectedProcedure, a role asked in its
service's rule`, `give its route no
hook or onRequest: [requireSession], a role asked in its service's rule`,
`write its tool tool({ name, service, approval: true }) and its endpoint's route
app.route({ method, url, handler }) with no hook or onRequest:
[requireSession], a role asked in its service's rule` (a tool's access is its
endpoint's, so a route of the endpoint not read leaves each of its tools
unread), or `put its route under AuthRequiredRoute or under no guard`. It is no
deviation (the reader is being honest): a line under `access unread`
([check](../commands/check.md)).
`psytogen diff` prints a surface's or a page's access, what a service admits
and an approval mark read differently at two refs, each a difference under its
path ([diff](../commands/diff.md)).

**The gate.** Where a module's `registration.ts` names a `gate`, as `add gdpr`
writes it ([its GDPR support](project-gdpr.md)), the map holds the module's
`gate`, that file, and each service's: `open` where its own module's
registration names it in `ungated`, else `gated`: whoever the gate stops calls
it as a stranger, answered or refused by what it admits. Both are read, never
declared. The text map's `Gate` table lists them, the service's card says it
under `gate`, and a service moved from one to the other is one line of `psytogen
diff`. A project naming no gate says nothing of either. One form is read
([readers](readers.md), *Outside the form*): where an `ungated` is not read
whole, a service not named open has no `gate`, rather than be called gated.

The project has sessions when some builder the procedures file exports,
`<service.path>/src/providers/procedures/trpc.ts`, or a hook or guard read,
grants `signed-in`.

## A rule, in its words

A module's rules are its `rule.ts`, each `export const <name> = rule(…)`
built from the words `@psytogen/flow` exports and nothing else: `anyone`;
`signedIn`; `hasRole(<ROLE>)`, a signed-in caller holding the role, or an
agent acting for itself whose configuration holds it ([a project's
agent types](project-agent-types.md)), `<ROLE>`
its name in `backend/src/providers/procedures/roles.ts`, where each role is
named once; `isOwner`, the signed-in caller the record's first fact records
as its owner (`{ owner }`); `isStarter`, the signed-in caller who started the
flow (`{ starter }`); `agents`, a read in an agent's conversation
(`{ agent }`); `isListed`, a caller holding an address the record's `callers`
list (`user:<id>`, `signed-in`, `role:<role>`); and `anyOf(…)` and
`allOf(…)`, each of no rule admitting no one. A rule is asked with the caller
and the record, `mayRead(caller, { owner })`, a word that reads the record
refusing a caller given none; `rule(…)` answers false for a rule that throws,
so a failing rule refuses. Beside each rule stands what a caller it refuses is
told, `<NAME>_REFUSED` or `REFUSED`, one value a rule. The map reads who a rule
admits from its words alone, and nothing else: `rule(…)` of the words, a role
a string or a `const` of one in the file or one relative import away, a rule
naming another `const` of its file such a rule, `mayRead = admits` among them;
`anyone`, `signed-in`, `role:<name>`, `owner`, `starter` and `agents`,
joined; `isListed`, a list an admin records, as `listed callers`. A rule written
any other way (a function of its own, a helper's answer, a rule under a test)
is not read: its one line, `outside-the-form <rule.ts>: <name> is not written
in the rule vocabulary` (form `rule`, an opt-out allowed), and each service
naming it admits `custom rule`, opted out or not, never `anyone` (*What a
service admits*,
[the service layer](the-service-layer.md)).

A role a service needs is the module's rule `holds<Role> =
rule(hasRole(<ROLE>))` with `HOLDS_<ROLE>_REFUSED`, which `add service …
--access role:<r>` and `add surface … --access role:<r>` naming no service
insert into the module's `rule.ts` while absent, the service asking it before
anything else; a surface's `--access role:<r>` with `--offers` is refused.

## A read's rule at run time

*From [add flow](../commands/add-flow.md):*

who may follow a flow is the module's follow rule, `mayFollow` in its `rule.ts`
(`add flow` writes it while absent), the rule each of the module's flows'
follow services, `services/<name>Follow.ts`, asks of its caller, whatever
surface offers it, before any event is sent: pure, given who is calling and
the flow's starter (its `flow_started.by`, read by the journal's `starterOf`,
none for a flow not yet started, which a caller the rule admits then waits
for), that of the flow an input's `lastEventId` names, an id of one it refuses
being as none, and that of each segment before its events, and never a call,
with auth `rule(anyOf(hasRole(ADMIN), isStarter))`, the starter or a caller
holding the role `admin` (`ADMIN` in
`backend/src/providers/procedures/roles.ts`, the session's `user.role`), a
caller with no session none, and
without auth every caller; a caller it does not admit is refused `forbidden` in
`FOLLOW_REFUSED`'s words (`<Module>.<name>:<id>: you may not follow
it`, next `follow one you may follow`), the same words
and as soon whether or not the flow exists, nothing sent, so a follow tells
no caller whether an id is held: a page that follows a flow before starting it
follows it again once its start is answered (an agent type's
conversation, whose id its start makes, is waited for by no one, an admin
among them: an id no start made is refused at once in the same words, [a
project's agent types](project-agent-types.md)), while an id
no start from outside may take is answered alike whatever any flow's state, so a
step's child's or a later segment's events are sent through a module's follow to
no one, an admin included; a corpus's `mayFollow` is
the same whatever its `--read`, so, with auth, a corpus anyone reads is
followed by a flow's starter or an admin alone;
who may list flows is the module's list rule, `mayList` in its `rule.ts`,
`rule(signedIn)` with `LIST_REFUSED` (`add flow` inserts it with auth while
absent; a corpus writes it with its rules), which each flow's list service,
`services/<name>List.ts`, asks of its caller before anything is read; the
store's `instances` takes no caller and answers whoever calls it the rows its
query names, each on a thread begun at the flow's id on an entity, never an
agent's at its party id, so no page's `next` names one, and the service names
its own caller's party id as the starter, never an input's, so a caller lists
their own flows alone, a caller not signed in none (refused), an admin no more
than their own, and a starter whom a rule no longer lets start still their
own, as they still follow them; of those it answers only what a follow sends
the caller, asking the module's `mayFollow` of each row's starter, so the map
draws the service admitting `starter or role:admin` as written;
who may read a record is the module's read rule, `mayRead` in its `rule.ts`
(`add flow` writes it while absent), the one rule every service of the module
asks, whatever surface offers it: its `get` and `follow`, services `add flow`
writes on the module's first flow, each asking it before anything is read or
sent, and a service of the project's own; pure, given who is
calling and the record's owner and never a call, with auth
`rule(anyOf(hasRole(ADMIN), isOwner))`, the owner or a caller holding `ADMIN`,
a caller with no session none, and without auth every
caller; a caller it does not admit is refused in the words of the rule's
`REFUSED`, naming no kind, the same words and kind whether or not the record
exists (`FORBIDDEN` on a typed call, 403 on a route, an error result on an MCP
tool, exit 1 on a command), so no kind tells such a caller whether a record
exists, and one it admits is answered a record that does not exist as the
module's `initial` state at `seq` 0;
a record's owner is read from its first fact, never from an id or a flow: the
user that fact records as `by` (the repository's `ownerOf`), which the
module's first flow's start writes from its caller, so that start, offered
beside `get` and `follow`, writes the person calling, a
flow's step the flow's starter (`flow_started.by`, which a child `started` with
`by` and a next segment copy), a project command run `--as <user id>` that user,
and a caller signed in nowhere none; an input naming `by` is never the owner,
the service's input taking none; a record whose first fact records no `by`, or
that has no facts, is the role's alone;
who may create a record is the module's `mayCreate` (every caller as
written), asked by its first flow's start and its `make` before anything is
read; that start writes the record and begins the flow it was written for in
one commit, so the record is its caller's when the call answers; it refuses
`TAKEN` (`<Module> <id> is taken`, next `create it under another id`, its kind
`conflict`), nothing written, an id whose record is made or whose flow is begun,
whoever holds it, its caller too: an id is first come, first served, as a
corpus document's is ([what a refusal tells](#what-a-refusal-tells)); the
flow's first step runs `make`, which makes the
record for the step's caller, the flow's starter, and stages nothing for one
already made, asking `mayCreate` of the starter with the role Auth's `roleOf`
reads for them when the step runs, never one held at the start, so a role
the rule asks taken away since refuses the step, and a role of theirs taken
away while the step's write commits refuses that write whatever the rule, as
every write of a person holding a role is asked again as it commits
([a project's auth](project-auth.md)), the flow ending `flow_failed`; who may
begin a later flow on a record is the module's
`mayStart` (its owner with auth, every caller without; `add flow` writes it
while absent with a later flow), its `<flow>Start`
refusing another, and an id with no record alike, in `START_REFUSED`'s words
(`<Module> <id> is not one you created`), the refusal a rule's, `forbidden`; a
flow started through its own `<flow>Start` on an id with no record writes the
record in its first step, so its starter is refused the record until that step
lands (a generated page reading the entity says the refusal at once, and a page
that shows a flow from its start follows the flow: [a project's
client](project-client.md));
the module's `get` offered to an agent type's agents (`add surface
<Module>.get --binding agent`), asks the module's read rule too, of
the party the agent type's `actsFor` names ([a project's agent
types](project-agent-types.md)): acting for itself, the agent alone under the
role its configuration holds; acting for the sender, as written, the
person who started the conversation, where no request carries a session: its
caller the starter's user id and the role the `user` table holds for it when
the tool runs (Auth's `roleOf`, `backend/src/modules/Auth/repository.ts`, the
role of its `userOf`, the one read of a role where no session carries it, which
a project command run `--as <user id>` reads too; refused on a store with no
database, so a test names its users with `memoryUsers(…)`, from
`backend/test/users.ts`, which only tests and evals import, so no production
path reads a role from anything but the `user` table), so a role granted or
taken away counts from the
next call, and a role reader that fails runs no service, the flow's step
failing; and the record's owner, the repository's `ownerOf`, a conversation
named after a record never making its starter the owner; a person the rule
does not admit, and a run with no starter, is refused, the tool answering it
unavailable, nothing of the record read, and one it admits is refused an
entity with no fact as `not found`, the one refusal a generated service says is
`not found`, said only after the rule admits
([add agent-type](../commands/add-agent-type.md));
a role a service needs is asked in its module's rule: `add surface … --access
role:<r>` with no `--offers`, or `add service … --access role:<r>`, writes the
service asking `holds<Role>`, the module's rule `rule(hasRole(<ROLE>))`,
before anything else, refusing any caller it does not admit in
`HOLDS_<ROLE>_REFUSED`'s words (`this service is for a person holding the
role <r>`, next `ask an admin for the role`), so each of its offers, a typed
call, a route, an MCP tool and an agent's tool, answers only such a person,
while the map draws each offer at its own gate (a procedure at its builder's, a
route at its hook's, an MCP tool at its endpoint's, `signed-in`, an agent's tool
as its agent type's offer), never narrower than it answers, and the service
`admits role:<r>`, so a surface's access reads `signed-in admits role:<r>`; the
service's test beside it holds its refusal of every other caller
([add service](../commands/add-service.md));
a corpus's module (`psytogen add corpus`) holds rules of its own in its
`rule.ts`, in place of the default, written from `--read`: `mayRead`, given
the caller, a document's owner (the `by` its first fact records) and whether
the read runs in an agent's conversation (a flow an agent's configured tools
started), `anyone`, `signedIn`, `anyOf(hasRole(ADMIN), isOwner)`,
`anyOf(hasRole(ADMIN), agents)` or, for a role, `anyOf(hasRole(ADMIN),
hasRole(<ROLE>))`; its `get` and `follow` ask it of one document, never an
agent's read;
`scopeOf(mayRead, …)`, in its `scope.ts`, answers the documents the rule admits
a caller to, every one where it admits them whatever the owner, those they
ingested where it admits them as the owner, none otherwise, and its service
`search` asks it itself for its caller, the index applying the scope before it
ranks, so every offer of `search` reads under it, the answer's step, its agent's
tool and the bench's steps among them; the services the answer's and the bench's
starts offer, `answerStart` and `benchStart`, run the service `query`, which
answers the scope `mayRead` admits its caller to, before anything is begun,
since each flow reads the corpus as its starter, a caller it admits to no
document refused `QUERY_REFUSED`, nothing recorded, and the start records that
scope as the flow's `scope`, no more than which any read in the flow is
answered, whatever the rule admits its caller to then; and each flow's `may`,
`inStep(query, {}, roleOf)`, asks it again inside each live step, as the role
`roleOf` reads then, so a starter who has lost the read is refused at that step
in the same words, and one it no longer admits to every document the start
recorded in `SCOPE_REFUSED`'s, the flow ended failed with them; the answer's
tools are `TOOLS`, a constant of `answer.tools.ts` the flow imports, as an
agent type's are, `gatedTool(agentTool(search, roleOf))`, and each step runs
`search` with `roleOf`,
the role reader its `access.ts` names, Auth's with auth and under `--no-auth`
a read answering no role ([add corpus](../commands/add-corpus.md));
and a second rule in the same file, written from `--write`, says who may add a
document: `mayWrite`, given a service's caller, asked by the module's service
`add` of its caller before anything of the corpus is read, so every offer of
`add` adds under it, the ingestion's start among them, a writer
it refuses answered `WRITE_REFUSED`, a `Refusal`, nothing written, and an
ingestion begun another way finds no document and adds nothing;
the agents' module (`psytogen add agent`) holds its rule in its `rule.ts`, in
place of the default, written from `--access`: `admits(caller)`, a caller
holding the role it names or, under `signed-in`, any signed-in caller, asked by
each of its five services, `configure`, `retire`, `list`, `get` and `follow`,
before anything is read, a caller it refuses answered `REFUSED`, naming the
role, the same words whether or not the agent exists; its five procedures are
on `protectedProcedure`, the session's builder alone, so a signed-in caller the
rule refuses hears its words on the typed call as on every other offer, and the
map draws the five at their builder, `signed-in`, and each one's service
`admits` the rule's role ([add agent](../commands/add-agent.md)); who may
talk with an agent is the agent's own `callers`, addresses an admin records
with `configure`, one at least: the agents' service `talk`, which `add
agent-type` writes, run by each agent type's start and, for the starter, by each
conversation before each of its steps runs (its flow's `may`) and in each
delegation, asks the agents' rule `mayTalk`, `rule(isListed)` in the module's
`rule.ts`, of the addresses the agent answers
(`callersOf` in its `state.ts`: its callers while usable, none otherwise), a
caller holding none of them, and any caller of a retired agent, refused
`TALK_REFUSED`, the same words whether or not the agent exists, and the agents'
service `available` lists to a caller only the agents `mayTalk` admits them to,
so a person learns of no agent that does not answer them
([add agent-type](../commands/add-agent-type.md));
the map reads each surface's access from its builder or hook, and what each
service admits from the rules it asks, `admits` on its row, drawn on the
service and on each surface offering it
([the service layer](the-service-layer.md), *What a service admits*);

A read is asked of its rule when it runs, and what it answered stays where it
was recorded: a starter whose role is taken away still follows the text of an
answer that completed while they held it, the record of what they were told
then, and an agent type's conversation goes on showing its model what its tools
read under the earlier role; only the corpus's answer and bench, whose starts
record their reach, refuse their starter at the next live step once the rule no
longer admits them to all of it (`SCOPE_REFUSED`).

## The session at run time: one reader, and the origin rule

*From [new](../commands/new.md) and [add surface](../commands/add-surface.md):*

every read of the session goes through the server's one session reader,
decorated on the server as `sessions`: with auth
`backend/src/modules/Auth/sessions.ts`'s `sessionsOf(auth)`, which asks once
for each request (`@psytogen/runtime`'s `readOnce`, keyed by the request object)
and answers every later reader of that request the same read, so a hook and the
service it guards see one session, a session ended between them counting from
the next request; without
auth `NO_SESSIONS`, answering null (`sessions` declared on `FastifyInstance` in
`backend/src/providers/procedures/trpc.ts`, where every reader reaches it, as
`Sessions`, answering the signed-in user's id and role alone, or null, the
session as every surface reads it, so a rule reads the id and the role alone
and a service wanting more of the user reads it from the table, as `me` its
email): the tRPC context
(`req.server.sessions.getSession(req)`), both hooks
(`request.server.sessions.getSession(request)`, the form the map reads), the MCP
provider's context and a server-rendered page's caller. `app.ts` wraps it once
in `countedSessions`, which counts the request against the account it answers
([limits](project-limits.md)).
Its rule, applied before better-auth reads anything: a request whose method is
not `GET`, `HEAD` or `OPTIONS`, carrying a `Cookie` header and an `Origin`
header whose value is not, as a whole string, one of `trustedOrigins()` (an
`Origin` of `null` never is) has its cookie's session not honoured:
`getSession` answers null without asking better-auth, whatever else the request
carries (a bearer token beside such a cookie is not read either), so a
signed-in procedure answers `UNAUTHORIZED`, a hooked route 401, nothing is
recorded as that user, and a surface open to `anyone` proceeds as for any
caller with no session; each such read writes one stderr line,
`auth: the session cookie on <METHOD> <path> is not honoured: the origin
<origin> is not trusted; list it in BETTER_AUTH_TRUSTED_ORIGINS`, the path
without its query and the origin's first 200 characters, once a request.
Every other request is handed to better-auth's `getSession` with its headers,
one with no `Origin` (a current browser sends one with every write) among
them, but one presenting
`Authorization: Bearer <key>` and no cookie: that is an Auth-issued key's
holder, or no session without asking better-auth, so a session token sent so
is no session ([a project's auth](project-auth.md)). It is written in the
reader, and not as a server-wide `onRequest` hook, because the map reads a
route with no hook as `anyone` only where no server file adds one.
Nor is the cookie honoured, no line written, on a request a browser says a page
of another origin made (`Sec-Fetch-Site` `cross-site` or `same-site`, its
`Origin` none or not trusted): the session's cookie, `SameSite=Lax`, goes with a
link from another site, so a route reached by one answers as to a caller not
signed in, and no other site has a visitor's browser run a route's query as
them. A page of an `ssr` client opened by such a link keeps its session, and its
loader runs as its visitor: offer a service that costs to an action, never a
loader. A request with no such header, an older browser's among them, is not
held to this, so nothing that writes or sends is reached by a `GET` or `HEAD`
route or by a tRPC query or subscription (`write-by-get`,
[declarations](declarations.md)); tRPC answers a mutation only to a `POST` and a
query or a subscription only to a `GET` (405 `METHOD_NOT_SUPPORTED` otherwise;
the generated server sets no `allowMethodOverride`).
A typed call is refused before any of this where the browser says a page of
another origin sent it: `mountSecurity` (`wiring/server/security.ts`) answers
403 to a request on `/trpc` whose `Sec-Fetch-Site` is `cross-site` or
`same-site`, a link followed among them, unless `corsAllows` admits its
`Origin`, the one list of other origins the project trusts. A caller that is no
browser sends no such header and is answered. A route is not refused so, since
another site may link to its address: it answers with no session, as above, so
one open to `anyone` runs for whoever follows the link, as it does for anybody.

`trustedOrigins()` (`auth.ts`) is the one list, read when called, so the root
`.env` counts once `loadEnv` has run: the base URL's origin (`BETTER_AUTH_URL`,
else under `NODE_ENV=development` `http://127.0.0.1:<PORT>`), then each
non-empty entry of `BETTER_AUTH_TRUSTED_ORIGINS` split on `,`, trimmed, or,
while it is unset or blank under `NODE_ENV=development`, each client's own dev
server, `http://localhost:<port>`, its port `readConfig` of the export
`<NAME>_PORT` (`add client` inserts each; a value not a number is refused);
and under `NODE_ENV=development` the server's own address under both its names,
`http://localhost:<PORT>` and `http://127.0.0.1:<PORT>`; each once. Under every
other `NODE_ENV`, unset or misspelt among them ([a project](project.md)'s
environment), it is the base URL's origin and the variable's entries, nothing
else. better-auth is given the same list as `trustedOrigins` (it keeps
its own check of the origin on `/api/auth/*`); an entry holding `*` or `?` is a
pattern to better-auth and is never equal to an origin in the reader.

## What a refusal tells

A read, a follow, a send, a change and a later flow's start refuse an id
nothing holds and one that is another's alike: the same words and kind, neither
waited for where the other is refused. Two answers tell a caller that something
is held, never whose it is, and stay so: a start or an add on an id already
held answers *is taken* (`conflict`: `CONFLICT` on a typed call, 409 on a
route), since an id is first come, first served and a start sent twice must not
begin two. A sign-up with an address already registered is told nothing: it
answers as a new one does, and the address's owner is written to
([a project's auth](project-auth.md)). Where being a customer is itself
private, make ids nobody can guess.

The words of a refusal name what the caller sent to its first 120 characters
and `…` (`shown`): each string of a service's input, a key of it among them, is
cut wherever the refusal's reason or next holds it, a staged statement's
refusal too; the service itself is given its input whole. The run does it,
once, for every surface that offers the service, so a rule's words write the id
as it is, `Order ${id}`, and the project's own refusals are cut the same way.
