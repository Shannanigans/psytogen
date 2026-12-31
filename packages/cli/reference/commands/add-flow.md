# `psytogen add flow`

## Usage

```text
  psytogen add flow <Module>.<name> [--start-only] [--on <kind>] [root]
                                   add a flow to a module: one step and one
                                   recorded wait, its unit test on the memory
                                   store, the lint door, its kill test, and
                                   its <name>Start procedure; the server's
                                   worker runs it

add flow:
  <Module>.<name>       the module, as add module took it, and the flow's name:
                        a lower-case letter, then letters and digits, at most 26
                        before pnpm install (its procedure <name>Follow, at most
                        the surface name's 32), any length after it
  --start-only          the start alone: no <name>Follow, <name>Signal or
                        <name>List, no module get or follow, none of their
                        services or tests; the journal's signal offered by
                        the command journal.signal, as add surface
                        Journal.signal --binding command writes it
  --on <kind>           a reaction, started by each fact of the kind committed
                        after it first runs and by nothing else, given once a
                        kind: the flow listing on, its input ReactionInput,
                        one step running the placeholder service <name>Take,
                        its test; no start, follow, signal or list;
                        journal.signal as --start-only writes it. A kind no
                        module's facts.ts holds is refused, naming those the
                        modules hold; message_received, a party's message, is
                        taken. Refused with --start-only
  root                  as add module; default "."
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

```text
  writes, creating what is absent and never overwriting:
  backend/src/modules/<Module>/flows/<name>.ts (one step running the
  module's service make, inStep(make, { id }, roleOf) with auth, Auth's
  roleOf reading the starter's role when the step runs, inStep(make, { id })
  without, which records the entity's
  first fact through the module's decide, its write staged and fenced at
  the last seq read, an entity that already holds its first fact left as it
  is, so the step stands a second run; given final: true, so a refusal by
  the service ends the flow; then one recorded wait) and, on the module's
  first flow, services/make.ts, that service, and services/<name>Start.ts,
  the flow's own start, which makes the entity and begins the flow in the
  same commit
  (begin, backend/src/modules/Journal/registry.ts), an id whose record is
  made or whose flow is begun refused whoever holds it, its caller too, each
  asking the module's mayCreate first and reading and staging through the
  module's repository, its test services/<name>Start.test.ts (five cases,
  on the memory store); each door test's caller who makes a record (in it,
  in the start tests and in services/<name>Start.test.ts) holding the role
  admittedRole of backend/test/users.ts answers, the first of no role and
  the roles of roles.ts that mayCreate admits (with --no-auth none), so a
  rule tightened to signed-in or a role fails none of them, a caller a rule
  refuses kept as written; <name>.test.ts (on the memory
  store, eight cases of the body as written, each run started by a person but
  one, holding the role admittedRole answers for mayCreate: its fact
  recorded once and its wait journalled, a run for a person
  recording them as the entity's owner on its first fact, a second run, an
  entity already holding its fact, a run migrated to a newer version, a run with
  no starter recording its fact where mayCreate admits one and ending on its
  refusal where it does not, so a tightened rule fails none, a run for a
  starter holding each role of roles.ts, or none, recording its fact where
  mayCreate admits them as the user table holds them when the step runs and
  nothing where it does not, a replay; the
  project's to rewrite with the body); on the module's first flow,
  flows/biome.json, the lint door (a nested Biome config: no Date,
  Math.random, fetch, process, performance, crypto, setTimeout or Node
  module); backend/test/integrated/<Module>.<name>.kill.test.ts and its
  <Module>.<name>.worker.ts (the flow killed with SIGKILL during its wait and
  resumed); backend/src/modules/<Module>/<name>.start.test.ts (one case: the
  module's router reaches the flow, its start, on an id nothing holds on
  the module's first flow, else on a record its caller owns, recording it at
  its registered version, by the caller, and refusing the id again, or
  another, its follow answering as the module's rule does, its signal
  refusing a name the flow does not list; the project's to restate when it
  changes the start's input); on a later flow, services/<name>Start.ts, the
  flow's start service, and its test services/<name>Start.test.ts (four
  cases, on the memory store); on every flow, services/<name>Signal.ts, the
  flow's signal service, running the journal's signal for <Module>.<name>,
  and services/<name>Follow.ts, the flow's follow service, asking the
  module's follow rule, then reading the flow through the journal's
  watchFlow, a segment at a time, and asking the rule of each,
  mayFollow in rule.ts, given the caller and the flow's starter, before any
  event (with auth a flow's starter or an admin; without, every caller; the
  project's to change; inserted with FOLLOW_REFUSED at its // psytogen:rules
  while absent), and, with auth, services/<name>List.ts, the flow's
  list service, asking the module's list rule, mayList in rule.ts (a
  signed-in caller; inserted at its // psytogen:rules while absent), then
  listing the caller's own flows that its follow sends them through the
  journal's startsBy, handed mayFollow;
  surfaces.ts while absent; on the module's
  first flow, backend/src/modules/<Module>/flows.ts, which declares the
  module's flows for the map, and the services services/get.ts and
  services/follow.ts, each asking the module's read rule, mayRead in
  rule.ts, given the caller and the record's owner, so every surface reads
  an entity under one rule (on a flow not --start-only, mayRead with
  REFUSED inserted at its // psytogen:rules, and the repository's ownerOf and
  watch at its // psytogen:repository, each while absent); on
  the project's first flow, the journal's files into the module Journal,
  backend/src/modules/Journal/ (follow.ts, watchFlow, the repository
  function a flow's follow service reads a flow through once the module's
  mayFollow admits its caller: waited for while it has no row, and answered
  at once with nothing for an id no start from outside may take
  (startIdProblem), and its segments, each with its starter,
  @psytogen/runtime's followSegments handed the journal's holdingIn, the
  registered definitions and the
  pages' module's navigate and navigationOf: the events FollowEvent
  declares, each shaped from a fact, each step's progress the worker
  publishes, and a navigation after a completed call of navigate by a flow
  whose registered definition offers that tool;
  signal.ts,
  holding the journal's service signal, which each flow's signal service
  runs: one call of @psytogen/runtime's admitSignal, handed the journal's
  MAX_SIGNAL_BYTES, holding and send;
  limits.ts, the project's caps;
  from.ts, a start's from held to its bounds, tested in from.test.ts;
  procedures.test.ts, the start, follow and signal tested once, on a flow
  the file states itself, never the project's, in the form with sessions or
  without as the project is written; the count by address of the starts
  and signals of a caller who is not signed in, @psytogen/runtime's, tested
  through the server in backend/src/wiring/server/address.test.ts; and the
  worker, in the host Worker, backend/src/wiring/worker/worker.ts,
  @psytogen/runtime's mountWorker handed the project's store, its limits
  (the caps and the step timeout) and WORKER, started when the server
  listens, stopped when it closes: a failed run is a run_failed fact
  on the flow and one stderr line (one whose run_failed cannot be written
  run again after a longer delay each time, never held); a sweep that cannot
  read the journal is one line when sweeps start failing and one when one
  reads again, the runs going on, and
  a store that will not open restarts the worker after SWEEP_INTERVAL; a run
  whose body made a mistake, or whose step used up its attempts without
  final: true, holds the flow at once, one stderr line; a model call
  recorded with a token count its provider did not give is one stderr line,
  flow <id> step <step>: <model> gave no <input|output|input or output>
  token count; it is recorded as 0, so the call's cost is understated;
  without auth it refuses to mount a flow listing a wait answered otherwise
  than anyone, and with auth or without, one listing no retry or listing it
  answered flow, tested in @psytogen/runtime),
  backend/test/integrated/Journal.caps.test.ts (the starts and signals a
  request writes, counted by the server's store on Postgres, on a flow and
  caps of its own); and, while absent, the pages' module,
  backend/src/providers/pages/ (module.ts, a pages.ts declaring no page and a
  urls.ts naming no client, as add client writes them, declared.ts, and
  navigate.ts with its test, the tool navigate whose answer the journal's follow
  reads), its path registered at backend/psytogen.ts's // psytogen:modulePaths.
  Inserts the worker in index.ts, as mountStore's worker, with
  backend/src/wiring/worker/registrations.ts's registrations; the flow in its
  module's registration.ts (written while absent), the module's line in
  backend/src/wiring/worker/registrations.ts once; its <name>Start mutation in
  the module's router (protectedProcedure with auth, else publicProcedure),
  offering the service that begins flow <Module>.<name>:<id> in its one
  commit, by the caller: on the module's first flow, its own
  services/<name>Start.ts (the record and its flow, both the caller's;
  CONFLICT (<Module> <id> is taken, next create it under another id) for an
  id taken, its caller's too); on a later flow, services/<name>Start.ts,
  written with its test, taking { id }, as the first flow's does, and
  answering { id, started }: the flow
  begun alone on a record the module's mayStart lets its caller start (with
  auth its owner, without every caller; mayStart with START_REFUSED and the
  repository's ownerOf inserted while absent), never the record's first flow;
  FORBIDDEN in the words of the module's START_REFUSED (<Module> <id> is
  not one you created, next start it on one you created) for a caller
  mayStart refuses, an admin on another's too, an id no record is created
  under alike, and NOT_FOUND (<Module> <id> is not created, next create it
  first) for such an id where mayStart admits every caller, nothing written
  either way;
  BAD_REQUEST, nothing recorded, for an id no flow may be started at (one
  ending /inbox or /thread, a segment's #<n>, or one holding ~, the form a
  step's started child and a fork take); the service calls the journal's
  begin with the flow's Input as its type argument, so a field Input
  requires that the service does not give fails the typecheck there; a
  plain flow's start records no from; its
  <name>Follow subscription beside it (protectedProcedure with auth, else
  publicProcedure), offering the module's service <name>Follow, taking
  { id } and, once the module's mayFollow admits the caller (asked of the
  flow's starter, flow_started.by, a flow not yet started asked about at
  once as one with no starter and waited for only by a caller admitted then;
  otherwise FORBIDDEN, <Module>.<name>:<id>: you may not follow it;
  next: follow one you may follow, nothing
  sent), yielding the events @psytogen/runtime's follow shapes from each fact as
  it lands (FollowEvent: started, step, message, said, tool, state), never
  a fact, and each piece of a model's output as it arrives
  (progress), until its last fact or the caller leaves (a flow whose
  registered definition offers the tool navigate, an agent type's, also yields
  after the events of a fact recording a completed call of navigate a
  navigation, { type: "navigation", flow, seq, path }, its seq that fact's,
  to the same caller; any other flow none, whatever its steps record),
  its rule tested in the journal's procedures.test.ts, its events in
  @psytogen/runtime's own tests, its reach of the flow in
  <name>.start.test.ts; its <name>Signal mutation (publicProcedure with auth
  too, its access read from that builder), offering the module's service
  <name>Signal, taking { id, name, payload, key? }, answering { id } and
  staging the signal on the inbox of <Module>.<name>:<id>, or of the flow
  now holding its thread, alone when the flow's waits list name and its
  answer admits the caller; each refusal answered by its kind: BAD_REQUEST
  for a name not listed, a wait answered flow, a key reused, a key or an id
  holding U+0000 or an unpaired surrogate, an empty key or a signal too
  heavy; FORBIDDEN for a caller the answer does not admit, nobody signed in
  among them, and for an agent's tool;
  NOT_FOUND for a flow never started; CONFLICT for one that ended and for a
  retry to one not held; tested there too; with auth, its <name>List
  query (the start's builder), offering the module's service <name>List,
  taking { before?, limit? } (limit 1 to 50, 20 when absent) and answering
  { items, next? }: the flows of <Module>.<name> the caller started from
  outside a flow, a conversation once, at its current segment, newest
  first by when that segment started, each { id, state, segmentStartedAt,
  last? }, its id the entity's, last its last words as its follow sends
  them, and next, the before of the page after, when the page is full;
  UNAUTHORIZED for a caller not signed in, as the start, and the service's
  LIST_REFUSED on a surface
  that lets one through, the service asking the module's mayList,
  rule(signedIn), so the map draws it admitting signed-in; the caller's own by
  construction, the service handing the store's instances the caller's party id,
  never an input's; tested in <name>.start.test.ts;
  the start records the caller's party id, `user:<id>`, as by; on a module's
  first flow (and on any later run, each piece while absent) its get query
  (taking { id },
  answering { state, seq }: the entity's state folded from its facts and its
  last fact's seq) and its follow subscription (taking { id, after }, yielding
  { seq, kind } for each fact of the module's own kinds on the entity after
  after until the caller leaves), each offering the module's service of its
  name, services/get.ts and services/follow.ts, which ask the module's
  mayRead given the caller and the record's owner (the user its first fact
  records as by, the repository's ownerOf: by default the owner, or a user
  holding the role admin; FORBIDDEN otherwise, in the words of the rule's
  REFUSED whether or not the record exists, nothing read or sent) and then
  read through the module's repository, load and watch, the subscription
  watch opens being the engine's, tested in it;
  the module's entity.test.ts
  beside the router, the project's to restate when it changes the module's
  router, reading its own entity alone, the owner and another user each
  answered or refused as the module's rule answers, a fact that no longer
  parses the server's error; the flow's test holding that a run for a person
  records them as the entity's owner on its first fact (those cases and the
  flow's tests build the entity's facts from the module's
  samples.ts, which the command writes where the module holds none; where
  the module's decide takes no create, a corpus's or one whose commands the
  team changed, the file is not written, the services make, which the
  flow's first step runs, and the first flow's start, which begins it,
  each sending create, are the module's to rewrite with their test
  and the flow's, and a line by hand says each); their
  declarations in surfaces.ts (name, module; writes read); the
  flow's declaration in the module's flows.ts (defineFlow, named
  <Module>.<name>, at // psytogen:flow-declarations, its waits read from its
  flow(…) call, never declared); each at the anchor psytogen new, add module
  or add entity wrote; and the flows bullet at the briefing's
  <!-- psytogen:runtime -->, once (see new --harness), short, its detail in
  psytogen project-flows --help.
  Refused, writing nothing, when the flow's alias in its module's
  registration.ts (the router key and the flow's name capitalised) is
  imported there from another file, as Rebuild.totals after the snapshot
  read model Rebuild.totals; when
  backend/src/wiring/worker/registrations.ts holds no single anchor; when
  the router holds a <name>Start, <name>Follow, <name>Signal or
  <name>List key, or surfaces.ts or flows.ts their declarations, and there
  is no flows/<name>.ts ("<file> already holds <key>, and there is no
  flows/<name>.ts; add flow did not write it"); when a declaration of the
  flow's, getSurface or followSurface names another thing or states a field
  the map reads; and when the MCP server's surfaces.ts holds an MCP tool of
  that name (<key>_<name>StartTool, <key>_<name>FollowTool,
  <key>_<name>SignalTool, <key>_<name>ListTool). With flows/<name>.ts
  there, each piece present is left alone, whatever its text, and each
  absent is added; the module's get and follow, present, are the module's,
  never refused. One is add flow's while the router imports the service of
  its name (services/get.ts, services/follow.ts) and that service, when it is
  there, imports load (for get) or watch (for follow) from the repository,
  so a placeholder add surface wrote under the same key is not; one present
  otherwise is kept as found:
  while entity.test.ts is absent the run writes none, binds no import only
  the kept procedure would use, and prints "kept: <router> holds a get add
  flow did not write, so <path>, the test of the get and the follow it
  writes, is not written; remove the key and run add flow again to have
  both" (a follow, or a get and a follow and the keys). The run after the
  key is removed adds each import the router lacks as a line of its own,
  which the project's formatter merges where it is installed; before pnpm
  install the lines stand apart and the project's pnpm lint fails on its
  import order until pnpm exec biome check --write is run. Refused and
  printed as add module. new writes the
  engine into backend/package.json, so on a project new wrote it writes
  nothing there; on one listing neither, it writes effect@4.0.5 and
  @psytogen/flow at the version the project holds,
  each while it lists none, never changing one it
  lists (backend/package.json counted as written), then "run pnpm install,
  to install the flow engine's dependencies written into
  backend/package.json: <each>"
```

`add flow <Module>.<name> [--start-only] [--on <kind>] [root]` adds a flow to a
module `add module` and `add entity` wrote (refused, writing nothing, on the
module `Agent` that `add agent` wrote, naming `add agent-type`, and on a module
with no entity in one line naming its absent `entities.ts` and `add entity`):
`flows/<name>.ts`
(one step running the module's
service `make` for the flow's starter, `inStep(make, { id }, roleOf)` with
auth: their role read when the step runs by Auth's `roleOf`, as an agent type's
and a corpus's steps read it, never one held at the start, so a role the rule
asks taken away since, or a role of theirs taken away while the step's write
commits ([access](../topics/access.md)), refuses the step and ends the flow
`flow_failed`; `inStep(make, { id })`
without auth, there being no role to read;
`services/make.ts` and the first flow's start, `services/<name>Start.ts`,
written on the module's first flow, each ask the module's `mayCreate`
(`rule.ts`) first, refusing a caller
it does not admit in `CREATE_REFUSED`'s words, then read the entity's
state through the repository's `load`, folded from its facts (a fact of the
module's own kinds that its `facts.ts` no longer parses is the server's error,
never the service's refusal: the run fails naming its `seq`, kind and version,
`FactUnreadable`, and is retried as every failed run is, the fifth failure
holding the flow until a `retry`, so a fixed `facts.ts` and a `retry` carry it
on; another kind passed over), and record the entity's first fact through the
module's `decide`, for its caller (`sampleCreate(id, caller.user?.id)`: in the
step, the flow's starter, recorded as the fact's `by`, the record's owner),
staged by the repository's `append`, fenced at the last
`seq` read and giving the module's `versions`, which the step records with its
own fact; `make` leaves an entity that already holds its first fact as it is,
nothing staged, whoever made it, so the step stands a second run (a
migration that leaves its answer out asks it again); the first flow's start,
called outside a step (a typed call,
a route, a tool, a command), first reads who started the flow it was written
for on that id (`starterOf` of `backend/src/modules/Journal/registry.ts`, that
instance's row, its `by`) and the record, and refuses `TAKEN`
(`<Module> <id> is taken`, next `create it under another id`, its kind
`conflict`), nothing written, an id whose flow is begun or whose record is
made, whoever holds it, its caller too, then stages the flow's start beside
the record's first fact, `begin(FLOW, { id }, caller.user?.id)` (`FLOW` the
flow's journal name, `"<Module>.<flow>"`, named once in the file; the
registry's `begin`, `stageStart` of the registered flow at
`<Module>.<flow>:<id>`), so the record and its flow land in one commit or not
at all, both by the caller; an id no flow may be started at is refused with
the engine's reason (`startIdProblem`, asked before anything is staged), next
`create it under an id of another form`, its kind `invalid`, nothing written,
as is a command `decide` refuses; each one's input's `id` holds at least one
character, an empty one not decoding; the start's test,
`services/<name>Start.test.ts`, written with it, holds each on the memory
store with the module's
registered flows; the
step is given `{ attempts: 1, final: true }`: a refusal by the service, a
command `decide` refuses, is the domain's answer, so it ends the flow,
`flow_failed`, where a step whose attempts run out without `final` holds
it, `flow_held { reason: "step", step }`, a `retry` giving the step its attempts
afresh;
one recorded wait;
its `flow(…)` lists `retry`, answered `role:admin` with auth, else `anyone`, the
signal that resumes it when held, read by the map from that call (a wait the
hand adds is listed with its payload's schema,
`note: { answer: "anyone", payload: Schema.Struct({ text: Schema.String }) }`,
and taken by the `waitFor` `flow` hands the body, `(input, { waitFor })`,
typed by that schema); it states its input once, `export const Input =
Schema.Struct({ id: Schema.String })`, given as `input: Input`, which types the
body and reads every start ([at run time](../topics/the-flow-at-run-time.md)),
a field added there being one the start's service must give; and declares
`version: "1"`, which `flow`'s type requires (`FlowOptions.version`), the one
statement of it, every start reading the definition's; called with none from
untyped code, `flow` throws `flow <name>: it states no version; next: give it a
string such as "1"`; it is recorded on each instance's `flow_started` (`begin`
stages the registered flow's, and its full `listing` when it has one): a
run of another version than the recorded one fails `VersionDiffers`, and no
worker makes one, leaving the instance to a worker of its version, so a change
to the body that a waiting run would not replay changes the version;
`psytogen migrate <id> --apply` crosses such an instance, waiting or held, to a
version stating `migrations: { "<old>": migration(…) }`, from the step it stands
at ([migrate](migrate.md)), no worker calling it, and
`psytogen end <id> --reason <why>` ends one, waiting or held, for good
([end](end.md));
a step's name is letters alone, written out, and what varies of it is its `key`,
`step("mail", effect, { key: id })`
([at run time](../topics/the-flow-at-run-time.md)); a second `step` of one name
and key in one pass of the body holds the flow,
`RepeatedStep`, `flow_held { reason: "body" }`, until code that does not repeat
it runs and a `retry` resumes it), declared in the module's `flows.ts`
(`defineFlow({ name, module })`, at `// psytogen:flow-declarations`, its waits
read from its `flow(…)` call;
`psytogen check` reports each `waitFor(name)` or `guard(name, …)` in a flow's
code (as the walk reads it) whose name its `flow(…)` does not list, and each
`or` name of a `waitFor(name, { or })` it does not list (`or` an array literal,
each name read as a wait's name is), `wait-unlisted` at the flow's file, and
each that opens the reserved `retry`, among its `or` too (a signal `retry`
resumes a held flow), listed or not, `wait-reserved` at the flow's file instead,
and, in a project without sessions (no builder, hook or guard read as needing
one), each wait read answered otherwise than `anyone` or `flow`,
`wait-unanswerable` at that `flows.ts`), its unit test on the memory store, and
on the module's first flow `flows/biome.json`, the lint door (`root: false`,
`extends: "//"`);
on a module's first flow (and on any later run while absent)
`backend/src/modules/<Module>/deps.ts`, what the module's flows and tools are
handed: `interface Deps` (`pause` first), `deps`, the server's
(`pause: "1 second"`), and `testDeps(given?: Partial<Deps>)`, a test's
(`pause: "1 millis"`), each
value built at import and never from the store (a step takes it from
`FlowContext`'s `store`, a service from `JournalStore`: the flow's own in a step
or an agent's tool, the server's under a surface's offer), its anchors
`// psytogen:deps-imports`, `// psytogen:deps`, `// psytogen:deps-values` and
`// psytogen:test-deps`, a `deps.ts` holding one of them other than once refused
by the anchor rule's line, each anchor followed by where it stands, `(a line of
its own, <where>)`, `<where>` `after the imports`, `last in interface Deps`,
`last in deps` or `in testDeps, before ...given`;
the flow's `definition(deps: Deps)`, its wait `deps.pause`, its unit test, its
start test, its kill test's worker and its eval each calling
`definition(testDeps(…))`;
and `backend/test/integrated/<Module>.<name>.kill.test.ts` with its worker,
killed with `SIGKILL` during the wait and resumed;
its `<name>Start` procedure in the module's router (a mutation,
`protectedProcedure` with auth, else `publicProcedure`), offering the service
that begins the flow (`serve`, its refusal answered by its kind,
`<reason>; next: <next>`): on the module's first flow, its own
`services/<name>Start.ts` (or, run again, the start there that writes the
record through the repository's `append`), with auth and without, so the
record and its flow land in one commit, both the caller's; on a later flow,
`services/<name>Start.ts`, written with its test `services/<name>Start.test.ts`,
its input `{ id }`, as the first flow's, its run reading the record through the
module's repository, never making it: a caller the module's
`mayStart(caller, { owner })` does not admit (with auth anyone but the
record's owner, an admin too; without auth none) refused in `START_REFUSED`'s
words (`<Module> <id> is not one you created`, next `start it on one you
created`, without auth `ask whoever runs this project to let you`), a rule's
refusal, `forbidden`, the same whether or not a record is there, then an id no
record is created under, which only a rule admitting every caller lets it reach,
refused `not found` (`<Module> <id> is not created`, next `create it first`),
nothing written either way; on a record its caller may start the flow begun
alone, never the record's first flow, answering `{ id, started }`.
Every start's service stages the flow's start with `registry.ts`'s `begin(flow,
input, by, { from?, cut? })` in the service's one commit, so the start lands
with whatever else the service writes, all or none, and the map reads it as a
write; `begin` takes the flow's `Input` as its type argument
(`begin<Input>(FLOW, { id }, caller.user?.id)`, `Input` imported as a type from
the flow's file), so a field `Input` requires that the service does not give is
a type error at that call (`Property '<field>' is missing in type … but required
in type '{ … }'`), until the service's input takes the field and hands it on, a
choice that is the project's (`add agent-type` and `add corpus` write their
starts' services the same way; a start already in the router is left as it is,
and nothing is recorded differently: the type argument is erased). The start's
`id` is a string of one character or more, an empty one refused `BAD_REQUEST`
before anything is read (its flow's id `<flow>:` would name no entity; as `add
agent-type` and `add corpus` write their starts' `id` too); the flow's input is
recorded whole on `flow_started` (`{ id }`; an agent type's `{ id, agent }`),
and with auth `by`, the caller's party id (`user:<id>`), beside it, which the
body reads as `FlowContext`'s `by` (who may start a flow is its start's builder
and its service: a later
flow's start the module's `mayStart`, the first flow's start
`mayCreate`, its id first come, first served). A plain flow's start takes no
`from`: what a client sends
beside `id` is dropped by the decode and never recorded; an agent type's, the
answer's and the bench's take `from`, `{ page, entity? }`, decoded by the
journal's `startedFrom` (`from.ts`), which holds each part to its bound in
`limits.ts`, and recorded on `flow_started` beside the input, never in it. Every
start and signal a request writes is counted where the server's store writes it,
the store `@psytogen/runtime`'s `capped(store, limits)`, which the worker sets:
a user's start of a flow whose entry in `FLOWS` states `MOST_A_DAY` by that
user's day, one with no user by the request's address ([a project's
limits](../topics/project-limits.md)); a start of an id already started writes
nothing and answers `started: false` (the first flow's start refuses it
`TAKEN`, `CONFLICT`),
so no cap counts it; two starts of
one id at one moment land one, and the other, run again, is answered as one
that comes after, `started: false`; two of the first flow's starts at once
land one, the other's record write the stale one, answered `CONFLICT`, `call
it again`, after which `TAKEN`. `cut`, the tool
names the flow's asks may offer, is given only
by the service's code, never by the client (an agent type's start service takes
its agent's configured tools from the agents' service `talk`, which `add
agent-type` writes; a plain flow's start gives none), recorded as
`flow_started.cut` and read as `FlowContext`'s `cut` on every run, resume and
replay, each `ask` then offering the offered tools `cut` names (absent: no
narrowing; `[]`: none), then `describe` (none under `listing: "full"`), a list
of tools the client puts beside `from`'s page dropped by the decode and never
recorded. An id no flow may be started at from outside a flow (the engine's
reason: the flow's id empty, ending `/inbox` or `/thread`, another flow's inbox
or thread, ending `#<n>` with `n` of 2 or more, a segment's, which only a close
writes, holding `~`, which only a step's started child and a fork take: the
agent type's delegates are started by its step's `started(…)` at `<id>~<turn>`,
so a start from outside never takes one first, or longer than 1,024 UTF-8 bytes)
is refused `BAD_REQUEST`,
`the id "<id>" cannot be a flow's: <reason>`, the id to its first 120
characters and `…` (`shown`), next `start it under an id of
another form` (the first flow's start's, `create it under an id of another
form`), its kind
`invalid`, nothing recorded (each start's service asks the engine's
`startIdProblem` before it stages anything, and the journal's `begin` dies on
such an id); the start is declared in `surfaces.ts` (its `writes` read:
`facts`, and the record where its service writes one), and its test
`<name>.start.test.ts` beside the router, one case that the module's router
reaches the flow (its start: on the module's first flow, on an id nothing
holds, making the record and recording the flow once at the version it is
registered with, holding the input, its caller its starter, and refusing the
id again `CONFLICT`, its caller's or another signed-in user's, nothing more
written; on a later flow, on a record its caller owns, made as a flow's step
makes one (`make`) so that no flow is begun on it, recording the flow so and
refusing another signed-in user `FORBIDDEN`, nothing written; its follow
answering its starter and another
signed-in user as the module's `mayFollow` does, its start where the rule
admits the caller and `FORBIDDEN` where it does not; its signal refusing a name
the flow does not list), each call made through the router's caller by the
procedure's key as a literal type, so a start whose input the project changes
fails to compile there, the project's to restate; with auth it calls as
signed-in users holding no role and states no rule of its own, so a rule the
project changes leaves it passing, and a builder that asks more than a session
is the project's to restate there; a later flow's service test,
`services/<name>Start.test.ts`, runs the service on the memory store: an id no
record is created under refused as another's is, or `not found` where the rule
admits its caller to any, and no flow begun; on its owner's
record this flow begun alone, by them, and none again; on another's refused in
`START_REFUSED`'s words where `mayStart` refuses, an admin too; an id no flow
may take refused `invalid`;
its `<name>Follow` subscription beside it (the start's builder,
`.input(<alias>.input).subscription(serveStream(<alias>))`, offering the
module's service `<name>Follow`, `services/<name>Follow.ts`, with the flow
`<Module>.<name>` fixed in it as `FLOW`, so a caller never names the flow; the
line printed as Biome prints it by `procedureLines`, the offer's call broken at
its argument where even its own line passes the project's line width;
taking `{ id, lastEventId? }`, the last the id of the event to go on after; the
service reads the flow's starter, the `flow_started.by` of
`<Module>.<name>:<id>`, from its row (`starterOf`, `Journal/registry.ts`), none
for a flow not yet started, and asks the module's
`mayFollow(caller, { starter })` in its `rule.ts`; admitted, it reads the flow
through the journal's repository function `watchFlow(FLOW, id, after)`
(`backend/src/modules/Journal/follow.ts`), `after` the `lastEventId` where the
rule admits the caller to the starter of the flow it names (`starterAt`, in the
same file), else none; it waits for a flow not yet
started (an admin's follow, or every caller's without auth), answers nothing at
once for an id no start from
outside may take (`startIdProblem`: an inbox's, a thread's, a step's child's or
a segment's among them), and answers the thread's segments, each with its
starter and its events, the rule asked of each
(a close and a handoff refuse nothing: each segment is sent where the rule
admits the caller to the starter its row records, else nothing of it); a
caller it does not admit refused
`forbidden`, `FOLLOW_REFUSED` (`<Module>.<name>:<id>: you may not follow
it`, next `follow one you may follow`), the same words
whether or not the flow exists, `FORBIDDEN` on a typed call, nothing sent; a
stream service is offered by a subscription alone, so a route, an MCP tool or a
command offering it fails the project's typecheck, and an agent's tool offering
it compiles and answers the stream object, no event read;
then yielding the events `@psytogen/runtime`'s `followSegments` shapes from each
fact (read
by `flowFactOf` of `@psytogen/flow`) of `<Module>.<name>:<id>`, or of the flow
holding its thread when the follow begins (`holdingIn`, `Journal/registry.ts`,
over `holderOf`), as they land, and each
piece of a model's output as it arrives,
each event naming the flow it is of (`flow`) and each but a piece its fact's
`seq`: `started`; `step` (`running`, `completed`, `failed`); `message`, the
`text` a person answered a wait with, where the flow's registered `waits` name
that wait's answer other than `flow`, with `erased`, `erased <when>`, where an
erasure took text of it, as a `step` whose answer was emptied has; `said`, an
agent's words (a model's
answer, or what it said beside a tool call; never an agent type's summary, whose
step is sent `completed` alone); `progress`, a piece of them; `tool`, a tool's
name and whether it ran, never its input or output; `state`, the flow's state as
the engine reads it in its row's words (`flowStateOf` of `@psytogen/flow`), sent
when it differs from the last, at the `seq` of the last fact read (`open`;
`running`; `retrying`; `waiting`, with its wait's name, kind `signal`, `guard`
or `timer`, a guard's reason and the `seq` its wait opened at; `failing`, with
its wait while one is still open; `held`, with the signal that resumes it where
the engine's rule of who answers it (`answerRefused` of `@psytogen/flow`) lets
the follower send it, else none; `completed`, with the `ended` word of the
result it completed with; `failed`; `ended`, from outside; `closed`), a state
that is an end carrying it as `end` (`completed`, `failed`, `ended` or `closed`,
`endedAs` of `@psytogen/flow`),
so a follower names no state an end (`FollowEvent`, an Effect Schema of
`@psytogen/runtime`);
never a fact, nor a field its event does not declare: no configuration,
instructions, cut, model, cost, worker, person's id, tool input or output, or
error reaches a follower, an admin as the starter; after each followed flow's
last fact going on into the flow the thread's holder then names when it is one
not yet followed (the next segment `continueAs` closed into), each segment of
the thread before that holder not yet sent read whole from its journal and
sent first, in order, one naming another starter than the first segment's
sent nothing, until a last fact with no newer holder or the caller leaves),
declared, its `offers` read `<Module>.<name>Follow` and its `writes` `[]`, its
events tested in `@psytogen/runtime`'s own tests, which hold every event shaped
from a fact of every kind to `FollowEvent` with no field more, and the rule
asked whatever surface runs the service in the journal's `procedures.test.ts`;
after the events of each fact recording a completed call of
`navigate` (`navigationOf`, `backend/src/providers/pages/navigate.ts`), by a
flow whose registered definition offers the tool `navigate` (an agent type's), a
navigation, `{ type: "navigation", flow, seq, path }`, its `seq` that fact's,
to the caller the rule admitted and to no other; a flow not offered the tool
sends none, whatever its steps record;
its `<name>Signal` mutation beside it (`publicProcedure` with auth too, read
`anyone`; `.input(<alias>.input).mutation(serve(<alias>))`, offering the
module's service `<name>Signal`, `services/<name>Signal.ts`, which runs the
journal's service `signal` (`backend/src/modules/Journal/services/signal.ts`)
with the flow `<Module>.<name>` fixed, so a caller never names the flow;
taking `{ id, name, payload, key? }`, an id or a key holding U+0000 or an
unpaired surrogate, or an empty key, refused `invalid` by the schema and again
by the service's own run, so another service running it with no decode is
refused the same, nothing written;
staging the signal `name` with `payload` in the run's one commit
(`send`, `Journal/registry.ts`, over `stageSignal`)
on the inbox of `<Module>.<name>:<id>`, or of the flow now holding its thread
(`holderOf(store, id)`, `@psytogen/flow`: the thread followed to its last
holder: the flow `<id>/thread`'s last `thread_held` names, then the flow that
flow's own thread names, and so on, until a thread names no flow or names the
flow it belongs to, a handoff writing on the first id's thread and a close
writing none; then that flow's thread's open segment, its greatest segment's
row, else the flow itself; an id read twice (a circle) a defect naming the ids
in the order read), its own `waits` deciding,
alone and answering `{ id }`, the flow it went to, when the flow's `waits`
(`flow(NAME, body, { waits: { <name>: { answer } } })`) list `name` and its
`answer` admits the caller, each refusal with its reason and what to do next,
by its kind: a name not listed (a timer's among them) `invalid`,
`no wait "<name>" on <flow>`; else `forbidden` for a caller the answer does not
admit, nobody signed in among them (`…, and nobody is signed in; next: sign in
first`, 403 on a typed call; a route or an MCP tool offering it refuses a caller
with no session at its own gate, 401, before the service runs); and
`forbidden` for an agent's tool whoever it acts for, before anything is read
(`a wait is answered by a person or a flow's step, never by an agent's tool`,
next `ask the person to answer it`), so a service offered as an agent's tool
never answers a person's wait:
`starter`, the user who started the flow, its `flow_started.by`;
`role:<name>`;
`signed-in`, any signed-in caller;
`anyone`, every caller, one with no session among them, and with `flow` the only
answers a project without auth honours, whose server refuses to start with a
flow listing any other;
`flow`, no caller: a wait only a step's report answers, a child flow's
`reportTo(definition, parent, name, payload)` (`@psytogen/flow`, admitted only
between a parent and a flow its step started: the signal on the inbox of
the parent's thread, the thread of the parent's first id (`<first>` of a
segment `<first>#<n>`), or of the flow it was handed to, written `any`,
`from: "flow:<the child's first id>"`, whichever segment reports: the store's
unfenced write, so two reports in one step, or many children at once, each
land once and none conflicts; every
segment of a thread reads its first id's inbox, so a report landing beside a
close is the next segment's and is never lost to it), and, for a wait given
`from`,
that child's end, which the engine writes on the same inbox in the append of
the end, the engine's `signal` refusing
it `NoSuchWait` before any read and the service `invalid` for every caller,
before the caller is asked, saying a step's report answers it, a report from
another application answered by a role;

*A write's fences, a child flow, a close, a key and a wait at run time are in
[the flow at run time](../topics/the-flow-at-run-time.md). The signal's passage
ends:*

`Store.load(entityId, { after, upTo })` answers the facts with
`after < seq ≤ upTo`, raw, `Store.highest(entityId)` the highest `seq`, 0
for none, `Store.highestOfKind(entityId, kind)` that of its facts of one
kind, and `Store.instance(id)` its row ([the store](../topics/the-store.md)),
on both stores, and `signal` reads through the first two and the row, a wait
through the first two), and
one on a name the flow's `waits` do not list holds the flow, `UnlistedWait`,
`flow_held { reason: "body" }` naming it, until code that lists it runs and a
`retry` resumes it), declared, offering `<Module>.<name>Signal`, its `writes`
read `["facts"]`, so a query or a route's `GET` offering it is
`write-by-get`, tested in the same file;
with auth, its `<name>List` query beside it (the start's builder,
`.input(<alias>.input).query(serve(<alias>))`), offering the module's service
`<name>List`, `services/<name>List.ts`, with the flow fixed as `FLOW`; taking
`{ before?, limit? }`, `before` at most 2,676 characters and `limit` a whole
number from 1 to 50, 20 when absent,
and answering `{ items, next? }`, the one page form `Journal/page.ts` holds
(`PageInput`, `pageOf`, `nextOf`, `Paged`), from the journal's repository
function `startsBy(FLOW, caller, { before, limit }, mayFollow)`
(`Journal/registry.ts`, over `Store.instances`,
[the store](../topics/the-store.md)), reading the caller's party id,
`partyOf(caller)`, and never a field of the input, so a caller lists their
own flows alone and an input naming another user is read as theirs; of
those rows only what a follow sends the caller, a thread begun at the
flow's id on an entity whose recorded starter the module's `mayFollow`
admits them to (an agent run at its party id is none);
each item
`{ id, state, segmentStartedAt, last? }`, `id` the entity's id the flow was
begun at (a conversation's once, whatever segment it stands at), `state` its
row's (`InstanceState`), `segmentStartedAt` when its current segment started,
ISO (a flow's start, a conversation's latest continuation, never its first
start), newest first by it; `last` its last words, the person's or the agent's,
as its follow sends them, of its current segment or else the one before
(`lastSaidIn` of `@psytogen/runtime`, at most two journals read an item),
absent where the flow said nothing; `next`, the `before` of the page after,
when the rows read hold `limit`; the service asking first the module's list
rule, `mayList(caller)` in its `rule.ts`, `rule(signedIn)` with
`LIST_REFUSED`, which `add flow` inserts at the file's `// psytogen:rules`
(and `signedIn` at its `// psytogen:rule-imports`) while absent, found by its
name and left as the project holds it, so a caller not signed in is refused
`UNAUTHORIZED` by the query's builder and `LIST_REFUSED`, nothing read, by
the service on a surface that lets them through, and the map draws the
service admitting both rules' words, `starter or role:admin` as written;
declared, offering `<Module>.<name>List`, its `writes` `[]`;
tested in `<name>.start.test.ts`; without auth none, no caller being anyone's;
on a module's first flow (and on any later run, each piece while absent) its
gate `backend/src/modules/<Module>/facts.test.ts` (every `*.history.json` under
the back end's `src` and `test` read through `readFact`, red on a fact its facts
file cannot read), its `get` query (taking `{ id }`, answering `{ state, seq }`:
the entity's state folded from its facts and its last fact's `seq`;
a fact of the module's kinds that no longer parses fails it, naming its `seq`
and kind) and its `follow` subscription (taking
`{ id, after, lastEventId? }`, `after` a
whole number from 0 to `MOST_SEQ`, the most a fact's `seq` holds, else refused
as any input its schema does not read, yielding
`{ seq, kind }` for each fact of the module's own kinds, its `versions`' keys,
on the entity after `after` until the caller leaves), each taking the entity's
bare id and reading the facts its module's `entityId` stores it under, so
another module's entity of the same bare id, or a flow's inbox given as the
id, is never read or sent, and a kind the module does not hold is passed over;
each offering the module's service of its name, `get` and `follow`
(`services/get.ts` and `services/follow.ts`, written from the flow set while
absent: `get: <builder>.input(<module>Get.input).query(serve(<module>Get))`
and `follow: <builder>.input(<module>Follow.input)
.subscription(serveStream(<module>Follow))`, the offers imported in
the router's one block at `// psytogen:offer-imports`, as `add surface` writes
them), each service first asking the module's rule, never waiting,
`mayRead(caller, { owner: yield* ownerOf(id) })`, given the service's caller
and the record's owner, the user its first fact records as `by` (the
repository's `ownerOf`, which reads that fact alone), then reading through the
module's repository, `load(id)` and `watch(id, after)`; a caller the rule does
not admit is refused the rule's `REFUSED`, `FORBIDDEN` on this surface, the
same words whether or not the record exists, nothing read or sent;
on every flow but a `--start-only` one and a reaction, `add flow` inserts what
they call while absent, each found by its name and left as the project holds
it: `mayRead` (with auth `rule(anyOf(hasRole(ADMIN), isOwner))`, without
`rule(anyone)`) and `REFUSED`, and `mayFollow` and `FOLLOW_REFUSED`, at
`rule.ts`'s `// psytogen:rules`, their words at `// psytogen:rule-imports` and
`ADMIN` at `// psytogen:role-imports` (or, where the file imports no role, as
one import at `// psytogen:imports`), and `ownerOf` and `watch` at the
repository's `// psytogen:repository`, `Stream` at `// psytogen:effect-imports`;
a later flow's start inserts `mayStart` and `START_REFUSED` and `ownerOf` the
same way; the first flow's start, which writes the record and begins the flow
in one commit, is offered by that flow's `<name>Start`, `<name>Start:
<builder>.input(<module><Name>Start.input)
.mutation(serve(<module><Name>Start))`, with auth and without, a mutation, which
tRPC never runs for a `GET`, since the service writes; any other surface a
command writes may offer it too (`add surface … --offers <name>Start`), without
auth to every caller, each call's flow counted by `ADDRESS_STARTS` where the
server's store writes it, as every start's is
([a project's limits](../topics/project-limits.md));

*The rule a read asks is in [access](../topics/access.md). The list goes on:*

declared, their `writes` read `[]`, the subscription `watch` opens the engine's,
tested in it, and the module's reads in `entity.test.ts` beside the
router (`get` answering the record's owner the state folded from its facts,
`follow` sending each fact after `after`, or, where the module's `mayRead`
does not admit the owner, both refused `FORBIDDEN`; another signed-in user
answered or refused as the rule answers them, the rule asked of each read's
own owner; a record of the same bare id in another module or a flow's inbox
never read; a fact that no longer parses the server's error), the project's
to restate when it changes the module's router;
the module's entity test and the flow's tests (its unit test and its kill test)
build the entity's facts from the module's `samples.ts` (the create command and
the facts it leaves, each for an owner when given), the entity test's folding
them through the module's `apply` for the state it expects, so a create that
takes more fields breaks none of them once `sampleCreate` gives those fields;
the service `make`, which the flow's first step runs, and the first flow's
start send that
same command for their caller,
`decide(record.state, sampleCreate(id, caller.user?.id))`, imported from
`../samples.ts`, so a run for a person
records them as the record's owner, a command run `--as <user id>` that user,
and a caller signed in nowhere none, and so the
flow typechecks and its tests pass on a module whose create takes more than an
id, and they record the samples' values until the services are rewritten for
the command the flow is to send;
where the module's own `samples.ts` exports no `sampleCreate` and re-exports
nothing from another file, the command prints, on the run that writes
the first flow's start, `by hand: <make.ts>, the service <flow's file>'s first
step runs, and <its start>, which begins the flow, send the create
<samples.ts> exports as sampleCreate, and that file exports none: export it
there, or rewrite them for the command the flow is to send; pnpm typecheck
fails until then` (never beside the line below, said
in its place where the module's `decide` takes no `create`); the command writes
`samples.ts` as `add entity` writes it where the module holds none, listed as
written, and leaves one present alone, listed nowhere; whether the module's
`decide` takes a `create` is read from the `type` each member of `Command`
states in its `decide.ts`, and where every member is read and none is
`create` (a corpus's module, or one whose commands the team changed) the
command writes no `samples.ts`, which would send `create`, and still writes
the flow and the services `make` and the first flow's start, which send it:
unless the
module's own `samples.ts` is read to export `sampleCreate` (the team's, giving
the module's own command, so the flow typechecks as written and nothing is
said), it prints `by hand: <make.ts>, the service <flow's file>'s first step
runs, and <its start>, which begins the flow, are written for a module whose
decide takes a create command, which <decide.ts> does not: rewrite them for
the module's commands, and the flow's tests with them (<its unit test>, <its
kill test>); pnpm typecheck fails until then`
on the run that writes the services, and, where the module holds no
`samples.ts`, `by hand: <samples.ts> is not written: <decide.ts> takes no
create command, which the samples add flow writes send; the tests it wrote
read sampleFacts from that file, so write the module's samples before pnpm
typecheck (for a corpus's module, psytogen add corpus <Module> again writes its
own)`; a `decide.ts` that is absent or states its commands another way (an
imported type, an interface) is not judged, and the command writes as for any
module;
a `get` or `follow` the router holds is `add flow`'s while the router imports
the service of its name (`./services/get.ts`, `./services/follow.ts`) and that
service, when it is there, imports `load` (for `get`) or `watch` (for
`follow`) from `../repository.ts`, so a placeholder `add surface Order.get`
wrote, whose router line and file path are the same, is not; one otherwise is
kept as found (its service file, present, skipped as any file present is):
while `entity.test.ts` is absent the run writes none,
binds no import only the kept procedure would use, and prints, on every run
while the test is absent, `kept: <router> holds a get add flow did not write,
so <path>, the test of the get and the follow it writes, is not written;
remove the key and run add flow again to have both` (`a follow`, or
`a get and a follow` and `the keys`); the run after the key is removed adds
each import the router lacks as a line of its own, which the project's
formatter merges where it is installed: before `pnpm install` the lines stand
apart and the project's `pnpm lint` fails on its import order until
`pnpm exec biome check --write` is run;
refused, writing nothing, when the router holds a `<name>Start`, `<name>Follow`,
`<name>Signal` or `<name>List` key, or `surfaces.ts` or `flows.ts` their
declarations, and there is no `flows/<name>.ts` (`the flow name "<name>" is
refused: <file> already holds <key>, and there is no flows/<name>.ts; add flow
did not write it`), when a declaration of the flow's, a `getSurface` or a
`followSurface` names another thing or states a field the map reads, or when
the MCP server's
`backend/src/wiring/mcp/surfaces.ts` holds an MCP tool of that name
(`<key>_<name>StartTool`, `<key>_<name>FollowTool`, `<key>_<name>SignalTool`,
`<key>_<name>ListTool`);
with `flows/<name>.ts` there, each piece present is left alone, whatever its
text, and each absent added, and the module's `get` and `follow`, present, are
the module's, never refused;
on the project's first flow the journal's files, into the module `Journal`,
`backend/src/modules/Journal/` (`follow.ts`, the repository functions
`watchFlow` a flow's follow service reads a flow through, handing
`@psytogen/runtime`'s `followSegments` the journal's `holdingIn`, the
registered definitions and the pages' `navigate` and `navigationOf`, and
`starterAt`, who started the flow an event names,
`signal.ts`, the journal's service `signal`, which each flow's signal service
runs, one call of `@psytogen/runtime`'s `admitSignal` handed the journal's
`MAX_SIGNAL_BYTES` and its repository functions `holding` and `send`
(every refusal: [the flow at run time](../topics/the-flow-at-run-time.md),
*A signal's admission*),
`limits.ts`, the project's caps (the table of them all:
`pnpm psytogen project-limits --help`),
`from.ts`, a start's `from` held to its bounds, tested in `from.test.ts`,
the server's `backend/src/wiring/server/address.test.ts`, the count by address
of the starts and signals of a caller who is not signed in
(`@psytogen/runtime`'s, refused past the project's caps, `TooManyRequests`,
which each surface answers in its own form) through a server built as the
project's is, a typed call's and a route's address counted alike,
`procedures.test.ts`, a start (a service of the file's own staging the flow's
start with `begin`) and a follow (one of the file's own over `watchFlow`), the
journal's follow and signal tested once, on a
flow, a rule and a router the file states itself, registered by no module and
drawn on no map, so a change to the project's flows or rules leaves it as it
is (the copy with sessions where the project has auth, else the one without,
the signal's bound the file's own, `@psytogen/runtime`'s `useSignalBytes`, but
in the one case that reads `limits.ts`'s; the admission's refusals are tested
once, in the package);
and the worker, in the host `Worker`,
`backend/src/wiring/worker/worker.ts`, a call of `@psytogen/runtime`'s
`mountWorker`, mounted with the composition's list
(`worker: mountWorker` in `index.ts`, inside the `mountStore` the server calls
before it listens, which hands it whether the server has sessions, with auth
Auth's `callerStatement`, which `openStore` opens its store with, its close,
and never the server itself), refuses, mounting nothing, a registration listed
twice or a flow's name registered twice, and opens the store before the server
listens, handing the registered flows to the journal's `signal` service and to
the services that begin a flow (`useFlows` of
`backend/src/providers/offers/offers.ts`, which `new` writes;
a start or a signal of a flow no registration lists is refused, `no flow <name>
is registered: list its module's registration in
backend/src/wiring/worker/registrations.ts`, nothing recorded), once
`verify(required(registrations))` passes (every table of `requiredTables` and
each registration's tables), else one stderr line per piece,
`database: <piece>`, and one naming `db:deploy`, the process exiting 1 before
it listens (a later mismatch, once the store has opened, closes the server with
exit code 1) and stops when it closes. The name it records on each step is
`WORKER`, the export `add flow` writes at `env.ts`'s `// psytogen:config`,
`server-<pid>` unless set, and `.env.example` names it commented;

*The worker's failures, holds and timeouts are in
[the flow at run time](../topics/the-flow-at-run-time.md). The worker's list
goes on:*

without auth `mountWorker` refuses, before the server listens, a flow listing a
wait answered otherwise than `anyone` or `flow`, and with auth or without, after
that refusal, the first flow listing no `retry`,
`<flow> lists no wait "retry": a held run of it could never be resumed; list
retry in its waits with who may answer it`, or listing it answered `flow`,
`<flow> lists retry answered "flow", which no signal answers: a held run of it
could never be resumed`, each tested in `@psytogen/runtime`;
`backend/test/integrated/schema.test.ts`, the migrated database passing and a
dropped `seq` naming its pieces;
`backend/test/integrated/Journal.caps.test.ts`, on Postgres, a flow and caps of
its own: one user's starts through a flow's start service, a typed call and a
route share one day's count, a cap that is no whole number admitting up to the
next, a start through the server's store that no request marks counted all the
same and one the worker's store appends not, starts sent at once taken up to
the count, and signals one address sends at once to one inbox each counted
once;
the worker added in `index.ts`;
the journal imports no module, only the providers it reads: each module
registers with it, so the map reads `Journal`'s `imports` as `Env`, `Pages` and
`Procedures`), each flow registered at `// psytogen:flows` in its
module's `backend/src/modules/<Module>/registration.ts` (written
while absent, its types `@psytogen/runtime`'s:
`export const rebuilds: Record<string, Rebuild> = {}`,
`export const registration: Registration = {
flows, inline, followers, rebuilds, tables, facts }` and the anchors
`// psytogen:registration-imports`,
`// psytogen:flows`, `// psytogen:projections`, `// psytogen:followers`,
`// psytogen:derived-tables`, `// psytogen:facts`, `// psytogen:rebuilds` and
`// psytogen:repositories`)
handed the module's `deps` (`import { deps } from "./deps.ts";`, inserted there
once), imported there as
`import { definition as <alias> } from "./flows/<name>.ts";`, and the module's
two lines
(`import { registration as <key>Registration } from
"../../modules/<Module>/registration.ts";`, `<key>Registration,`) inserted once
into the composition `backend/src/wiring/worker/registrations.ts`, refused,
writing nothing, when its alias (the router key and the flow's name capitalised)
is already imported in that `registration.ts` from another file, as the flow
`Rebuild.totals` after the snapshot read model `Rebuild.totals`
(`rebuildTotals`);
a flow name is at most 26 characters before `pnpm install`, so `<name>Follow`
and `<name>Signal` fit the surface name's 32 (a surface name is at most 32
there), any length once the project's Biome is installed;
it adds the flows bullet at the briefing's `<!-- psytogen:runtime -->`, once,
short, ending with its `Detail:` line, the detail in
[a project's flows](../topics/project-flows.md);
`new` writes the engine's two dependencies into `backend/package.json`, since
every module's repository, read rule and services import them, so on a project
`new` wrote `add flow` writes neither; on one listing neither it writes
`effect` at `@psytogen/flow`'s pin and `@psytogen/flow` as
its version, each while it lists none, never changing one it lists,
then prints `run pnpm install, …`.

With `--start-only` it writes the flow, its start's service and procedure and
their tests, the start's `<name>.start.test.ts` calling the start alone, and
none of the flow's `<name>Follow`, `<name>Signal` and `<name>List`, the
module's `get` and
`follow`, their services or their tests, so nothing reads or signals the flow
from outside; who may start it is unchanged. The journal's `signal`, which no
flow's signal service then runs, is offered by the command `journal.signal`,
written while absent as `add surface Journal.signal --binding command` writes
it, so a held run's `retry` is sent from the operator's shell. A later run
without the option adds what it left out, keeping the start's test as found.

With `--on <kind>`, given once for each kind, it writes a reaction, which acts
only on facts committed after the worker first runs it
([the store](../topics/the-store.md), *A reaction*): `flows/<name>.ts`,
`flow(NAME, (input) => Effect.gen(function* () { … }), {
version: "1", input: ReactionInput, waits: { retry }, on: ["<kind>", …] })`,
the kinds in the order given, `retry` answered as the plain flow's is, and one
step `take` running `inStep(<name>Take, input)`; `services/<name>Take.ts`, a
placeholder taking the fact's `{ entityId, seq, kind }` and answering it, asking
no rule, since a reaction's steps run for no person, so the map reads it
admitting `anyone`, as `add service` without `--access` writes one, and a
surface added offering it offers it to whoever that surface admits; to offer it
under a rule, write a service that asks one and calls it; and
`flows/<name>.test.ts`, on the memory store, which hands the reaction a fact of
its first module kind twice (`reactionsOf`, the feeder's reader), one
`flow_started` at `<flow>:<entity>@<seq>`, and runs it to `flow_completed`.
Beside them the module's lint door, `flows.ts` declaration, registration,
`deps.ts` and facts gate, and the worker, as for any flow, and the command
`journal.signal` as `--start-only` writes it; no start, follow, signal or list,
no module `get` or `follow`, no `make`, start service or samples, no kill test:
the worker's feeder alone starts it. Refused before anything is written, exit 2:
`--on` beside `--start-only`; a kind given twice or empty; a kind no module's
`facts.ts` holds as the map's facts rule reads it, naming the kinds the modules
hold (`message_received`, a party's message, taken); `--on` where
`flows/<name>.ts` holds a flow that lists none, and no `--on` where it holds one
that lists `on`.

See also: [the add commands](../topics/the-add-commands.md),
[the flow at run time](../topics/the-flow-at-run-time.md),
[access](../topics/access.md), [exit codes](../topics/exit-codes.md).
