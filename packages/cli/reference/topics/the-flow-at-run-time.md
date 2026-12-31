# The flow at run time

The first and third passages continue [add flow](../commands/add-flow.md)'s:
the first its signal procedure, the third its worker; the second is a
signal's admission, the same in every project.

## Writes, child flows, closes, signals and waits

A step's name is text its code writes out, and its `key` what varies:
`step("erase", effect, { key: id })`. The journal names the step `<name>-<key>`,
`erase-u1`, the name alone where no key is given; the map draws `erase-*`, and a
trace says `erase` and never the key. A name is letters alone, `a` to `z` and
`A` to `Z`, `followUp` for two words. The compiler refuses any other, and a
`string`, a template holding one and `any`: so the first `-` ends the name, and
no two names and keys are written alike. A `/`, `#` or `%` of a key is written
escaped (`%2F`), so no key reads as a tool's run, `<ask>/<tool>`, and so are
U+0000 and half a character, which no database keeps. `1` and `"1"` are one key.
A timer's name (`wait(name, duration, { key })`), an ask's, an `askUntil`'s (its
turn follows, `turn-3-1`), a guard's, `runGranted`'s (its step
`<name>-<key>/run`) and `spentBy`'s are held alike; a guard takes no key, its
second check of a name written `<name>#2`. A function that hands a name on takes
it as the step does, `<const N>(name: Fixed<N>)`.

What the compiler does not see, a cast, an `any` given a literal's type, a type
guard that lies or untyped code, meets the engine: a name that is not letters
alone fails the run `UnfixedName { flow, what }` (`the name of a <step|timer|
guard|ask|granted run> of <flow> is not letters alone, and is not told here
since it may be a person's words; next: write the name out in the code, in
letters alone, and give what varies as its key`), a defect no `catch` in the
body recovers, before anything of it is read or written. A word of letters alone
so given is not told from a name; in a flow's file `psytogen check` reports each
name not written in place ([the walk](the-walk.md)).

each write a step stages names its strategy, `Recorded.fence`: `fresh`, the
default for a write giving `after`, the `seq` its step read: a fact landed since
fails the step `StaleWrite`, which the worker records as
`step_conflicted { step, entityId, seq, worker }` and runs again at its next
sweep, the tenth of one step since the flow last moved (`STALE_AFTER`) and each
after it recorded with a `run_failed` (`StaleWrite ×<N> on step <name>: …`), so
the fourteenth holds the flow;
`new`, an entity never written (`after: 0`): a fact there fails the step
`TakenId`, a failed run at once;
`any`, the default for a write giving none: the store's unfenced write, after
the entity's highest `seq`, never failing for a race, a report's write to an
inbox among them;
a step's writes naming the flow's own id, or one entity in two writes not all
`any`, die; so does a write giving its module's fact schema,
`Recorded.schema`, one of whose facts it does not read as the store will hold
it, at its version in `versions`, as `readFact` reads it, nothing appended (a
service's commit outside a flow alike);
a step writes one way: what its effect stages on the step's unit of work
(`Writes`), which the step opens for each run of its effect, `stage`, `started`,
`continueAs`, `reportTo` and a runner (`inStep`, `agentTool`) alike, lands in
the step's append in the order staged, whatever the effect makes of an answer
(`Effect.as`, a `map`, a second runner beside it), and a step's answer carries
no writes; `inStep`, `started` and `continueAs` yielded in a body outside every
step do not compile, and `agentTool`'s run outside a tool's run step dies;
a step's statements, those its runners staged (`stageStatement`), run in its
append after its writes and its `step_completed`, once, a resume and a replay
answering from the fact; a commit refused by a statement's `held` or `none`, or
by a projection, is final for that run of the effect: an agent's tool's run step
answers it as the tool's refusal, and any other step fails with the `Refusal`
when anything was staged on its unit of work, the store's `StoreError` when
nothing was, the refusal in the step's failure type only when its effect
requires `Writes` (`Refused<R>`), and a step given `attempts` counts it as one
attempt, its next attempt running the effect as any attempt does; otherwise only
a stale write runs an effect again, since only it says the effect decided on
what another writer has since changed;
`step(name, effect, { onConflict: "abandon" })` completes a step whose `fresh`
write is stale with none of its writes written and none of its statements run,
`step_completed.abandoned { entityId, seq }`, answering the body
`Conflicted { entityId, seq }` in place of its result, on every resume and
replay;
a flow's `may` (`flow(name, body, { version, waits?, may })`, a function of the
input answering an effect that may fail a `Refusal`; another value refused at
`flow`) is asked inside each step of the body that runs live, after its
`step_started` and before its effect, before each attempt of the step (a
step given no `attempts` makes one), never for a step the journal answers or
in a replay: refused, the step records
`step_completed { step, result: null, worker, entities: [], refused: { reason,
next } }` and fails `StepRefused { flow, step, reason, next }` (`step "<name>"
of <flow> was refused: <reason>; next: <next>`), its effect not run, then and
on every resume and replay; a body that catches it runs on, its next step
asking again, and uncaught it ends the flow, `flow_failed` with those words, as
a refused guard does; a follower is shown that step, and one whose ask its
budget or a model without a price refused, `refused`, never why; it is read at
that one point, so a standing changed
while the step's effect runs lets that step's answer and writes land and
refuses the next step; a `may` that writes or spends (a service's staged
write or statement, or its `cost`) dies naming the step, nothing of it recorded;
the starter's role a service's `roleOf` read for the
`may` is recorded on that step's `step_completed` as `role`, a string or
`null`, where it differs from the last `role` the journal records, and an
eval's run forward is given the role its history recorded nearest the cut (the
last at or before it, else the first after it) in place of every `roleOf`;
the condition counts `conflicts` and the trace draws each `step_conflicted` on
its step's span;
a step starts a child flow by
`yield* started(definition, id, input, { by?, from?, cut? })`, staged, the
child's `flow_started` made by `startOf` as every start is (the
definition's `version` and `listing`, `cut` the server's) and `parent`, the
running flow's id (every `flow_started` a step records records it but a close's
next segment's), written
`new`, so its
`step_completed.entities` names the child, and an id another entity holds fails
the step `TakenId`, a failed run at once, the fifth holding the flow, while an
id no flow may be started at (empty, holding U+0000 or an unpaired surrogate,
ending `/inbox` or `/thread`, beginning `user:`, `flow:` or `outside:`, a
party's id, or a segment's `#<n>`) makes `started` die
`BadFlowId`, a failed run; a flow's instance on an entity is at
`flowOn(<flow>, <entity>)`, `<flow>:<entity>`, its entity read back by
`entityOf(<id>, <flow>)`, both in `id.ts`, which every generated line that
builds or reads one calls; an id is taken as a flow's once where it enters
(`flowIdOf`, `FlowId`), so `runFlow` at an id no flow can be at, a journal there
or not, fails `BadFlowId` before it reads, and a replay of one diverges; an id
holding `~` is a step's child's to take (the generated agent type starts
each delegate at `<id>~<turn>`) and `started` writes it, while a start from
outside a flow, `startFlow` or a new `runFlow`, refuses it `BadFlowId`
(`it holds ~, which only a step's started child and a fork take`), writing
nothing, so no start from outside takes the id first and fails that step
`TakenId`, and refuses an id of more than 1,024 UTF-8 bytes alike (`it is <n>
bytes long, and a flow started from outside takes an id of at most 1024`), so
every address built on one fits the facts table's indexes, which take an entity
id of at most 2,676 bytes; a fork's copy at `<id>~<tag>` holds its copied
`flow_started`, so its id is never asked;
a version is a non-empty string, one rule (`flowVersionOf`), and a start is
made in one place, `startOf`, and frozen, no field of it set, added or deleted
once made (the values its `input`, `from` and `cut` hold are the maker's),
which `startFlow`, a new `runFlow`, `started` (`stageStart` among its
callers), a close, a migration and an eval's fork call, each with the version
and the `listing` its flow's definition states: `startFlow(store, { flow, id,
input, from?, by?, cut? })` takes the definition as `flow`, so an instance of
another version is started by a definition of that version; a
start whose definition's `version` is not one (absent, or of another type, a
definition made without `flow`, or `""`)
dies `<startFlow|runFlow|started> <id>: it states no version; next: give it the
flow's version, such as "1"` (or `… the version <v> is not a non-empty string;
…`), writing nothing, as `flow` throws for a flow declaring none (`flow <name>:
it states no version; …`), and a step's or a service's staged write holding a
`flow_started` `startOf` did not make, a start built by hand in place of
`started`, dies before its append (`… records a flow_started on <id> built by
hand; next: start it with started(definition, id, input)`), so every start
records its version; a raw append of one recording none is refused, writing
nothing (`the flow_started on "<id>" is none a start writes: it states no
version; next: start a flow with startFlow or started`);
a `message_received { name, payload, from?, key? }` is made in one place too,
`messageFact`, and frozen: a signal, a staged signal, a report (`reportTo`), a
child's end and a message to a party (`stageMessage`,
[the store](the-store.md)); `from` the sender's party id (`user:<id>`,
`flow:<first>`, `agent:<id>`); a step's or a service's staged write holding one
made elsewhere, a signal built by hand with any sender, dies before its append
(`… records a
message_received on <inbox> built by hand; next: send it with stageSignal, sent
by the run's caller, or report to a parent with reportTo`);
a step's or a service's staged write holding a fact the engine did not make
(a module's), or a message to a party (`user:<id>/inbox`, `outside:…/inbox`),
on an entity id of more than 2,048 UTF-8 bytes dies before its append (`…
writes "<its first 120 characters>…", an id of <n> bytes, and a module's
entity or a party's takes one of at most 2048; next: give a shorter id`), so
a reaction's id built on any entity it is handed, `<flow>:<entity>@<seq>`,
fits the indexes' 2,676 ([the store](the-store.md), *A reaction*); a start or
a signal to a flow, made by the engine, is held to its id's own rules instead;
each start and each signal is made for one id, the flow it starts or the inbox
it is sent to, and is written there once, a start as the first fact of a write
`new`, which opens its journal; a step's or a service's staged write holding
one at another id, moved there or written at a second id too, dies before its
append (`… records on <id> a <flow_started|message_received> made for <other
id>; next: write each start and signal once, at the id it was made for, as
started(definition, id, input) and stageSignal make them`), as does one holding
it twice (`… records on <id> one <flow_started|message_received> twice; …`) and
a start that would not open its journal (`… records on <id> a flow_started
that does not open its journal; …`), so a journal holds one start, landed where
the caps that count it counted it, and a signal reaches an inbox once, only
past the rule of who answers its wait, a flow's report among them, or as a
flow's end;
a flow passing its thread on (a handoff) stages, in the same step, beside the
next flow's `started`, `thread_held { flow: <next id> }` on
`threadOf(<the thread's first id>)` (`<id>/thread`) fenced at its highest `seq`,
a later flow reading the first id from its input; a step's `thread_held` on a
thread names a flow the same step starts or the thread's own first id (handing
it back), and only the flow holding that thread writes one (`holderOf`'s walk),
else the step dies before its append (`step "<name>" of <flow> hands the thread
of <first> to <id>, a flow it does not start; …`, or `… hands the thread of
<first>, which <holder> holds, not <running>; …`), and a commit outside a flow
writes none (`service <name> hands the thread of <first> on outside a flow; …`),
so no flow and no service routes a flow's reports or signals by handing a thread
it does not hold, or to a flow it did not start;
a long history closes into its next segment with `continueAs(input)`
(`@psytogen/flow`) in the body's last step,
`yield* step("close", continueAs({ summary, recent }))` (the generated agent
type's close hands on a summary its step `summary` asked of the agent's model
and the last messages: [a project's agent types](project-agent-types.md)),
continuing as the running flow: from `<first>`, or from `<first>#<n>` (`n` of 2
or more; any other id is a thread's first), its result the next id `<first>#<n +
1>` (`<first>#2` from a plain id), the step's one append recording the next
segment's `flow_started`, staged on its unit of work, so it lands whatever the
step makes of the answer, made by `startOf` as every start is (the running
flow's `flow` and `version`, its `from`, `by` and `cut` as the run reads them,
then the closing segment's own `listing`, `parent` and `requests` (those its
thread holds open or granted, which the next segment keeps), each absent when
none, with the input given, then `bounds`, each signal name's bound the closing
segment took, `[name, seq]` pairs, absent when none; `takenBounds`), written
`new` (a next id already holding facts fails the close `TakenId`), and nothing
else: every segment of a thread reads one inbox, `<first>/inbox` (`inboxOf`),
so what the closing segment has not taken stays there for the next, a message
landing while the closing step runs fails nothing and is the next segment's,
and a key answers once for the thread's life; a close writes no `thread_held`,
the thread's open segment being its greatest segment's row (`instances`,
`thread` and `segment`, read by `instances_thread`); a segment whose thread was
handed to another flow fails `ThreadPassed`, recorded as `flow_failed`, nothing
of the close written;
the same append ends the segment, `flow_closed { to: <next>, worker }` after
the close's `step_completed`, so from
that append every reader reads the segment ended `closed` (`lifecycleOf`): the
condition and the follow read `closed`,
and neither the sweep nor `statePage` finds it; a superseded segment's row
stops at its close, its `inbox` the highest it saw;
a caller goes on with the id it has: `signal`, `stageSignal`, `endFlow` and
`migrate`, given any segment's id, act on its thread's current segment
(`currentSegment(store, id)`, one read of `instances_thread`, whatever the
thread's length), an end never past an earlier end (below), and a refusal, an
end and a migration name the segment they met; an earlier segment's own id,
`<first>#2` among them, is followed alike,
since a closed segment takes nothing, and an id past the thread's last segment
is no flow's; a close or a migration landing between that read and the write is
followed too, by a signal and an end, so a signal lands once on the thread's
inbox and one segment takes it; a migration is refused then, to be made again;
a read is of the journal named: `psytogen trace` and `history` answer the
segment given and say which it is; a thread handed to another flow is followed
by `holderOf`, never by these;
`continueAs` needs the step's unit of work, so yielded in a body outside every
step it does not compile;
the run writes nothing after its close: a step, a wait or a second close the
body reaches after it dies `<id> closed into <next>, so nothing more is
written; next: close in the body's last step, …`, and `runFlow` answers the
next id whatever the body returns; the closed segment's facts are kept and the
summary is the next segment's input;
a segment's `flow_started` may hold a `snapshot` of the segment before it,
`{ from, at, spent, spentBy?, passed, open }`: `from` that segment's id, `at`
when the thread's first segment started, `spent` the credits counted against
the flow's budget, `spentBy` what each step spent, `{ step, spent, resumed? }`,
which an ask's own budget counts (`resumed` where a
`retry` of a `budget` hold began it again, so its own `spent` is not; absent
where no step spent any or was so resumed, and in a snapshot written before it
was recorded, whose steps read as having spent nothing earlier), `passed` the
facts that answered its body, in order (`step_completed`, `step_failed`,
`wait_ended`, `guard_refused`), none with its `cost`, and `open`
the `wait_started` of each wait it left open. One function, `laid`, lays
`passed` before the segment's own facts at `seq` 0 and below, and the run, a
resume, a replay, an eval, the trace, the condition's stages, the steps `view`
draws done and an end's withdrawals read that list; the lifecycle, the row and
the cost are read from the segment's own facts. The body runs from its top: a
step is answered by its name and a wait by its name and its place among the
waits of that name, so a step of a new name between two carried ones runs and
they do not. A wait in `open` is opened again by the segment's own
`wait_started`, which keeps its `until` where the body still states a deadline
and its `above` where the wait is still fresh. `now()` starts at `at`, and the
first asks of the segment are refused where `spent` has reached the budget,
until a `retry` resumes a `budget` hold. A replay finds a carried answer by
name and the segment's own facts by position, and takes a carried end the body
could no longer make, a deadline it does not state among them, as the run does.

Every flow states `input`, the schema of its body's input, beside its `version`,
and the body's parameter is typed by it; a flow that takes nothing states
`Schema.Null` and is started with `null`, one that lists `on` states
`ReactionInput`, which every fact fits. The schema describes the value as the
journal holds it, since the body is handed the recorded value as it stands: one
that reads another form than it answers (`Schema.DateFromString`, a default
filled in) does not compile, a branded field is stated by `Schema.toType` of its
schema. What JSON does not keep compiles, and a start that holds it is refused:
for a `Date`, state a string and make the `Date` in the body; for a
`Schema.Class`, its fields in a `Schema.Struct`; for a field that may be
undefined, whose key JSON drops, `Schema.optional`. Every start is read by it
where its `flow_started` is made, before anything is written, a field it does
not name let through: `startFlow`, a new `runFlow` and `stageStart` fail
`InputRefused { id, flow, issues }`, a refusal of kind `invalid`; a child's
start and `continueAs` die with it, a failed run of the step whose `run_failed`
names the path; a worker's boot start writes nothing and is told `flow-failed`;
an eval whose change takes another input dies before it runs. The input an
instance already holds is never read again.

A close hands no snapshot on; an instance crosses to a new version of its flow,
from the step it stands at, by `migrate(store, definition, id, { before?, to?,
apply?, by?, standing? })` (`@psytogen/flow`), only when it is called, as
`psytogen migrate` calls it ([migrate](../commands/migrate.md)): no run and no
worker migrates one. The new version states how, by each older version, named
itself:

```ts
flow(name, body, {
  version: "3",
  input: Schema.Struct({ asked: Schema.Number }),
  migrations: {
    "1": migration({
      snapshot: (old) => ({ ...old.snapshot(), asked: old.facts.length }),
      transform: ({ asked, ...rest }) => ({ ...rest, input: { asked } }),
    }),
    "2": migration(),
  },
});
```

`snapshot` answers what is taken of the old instance, `old`: its `id`,
`version`, `input`, its `facts` with those it carries before them, and
`old.snapshot(cut)`, the engine's own snapshot, which is what is taken when no
`snapshot` is given. `transform` makes of that the opening `{ input, passed,
open }`, its input typed by the new body and its argument by what `snapshot`
answered. One left out is the identity: what was taken opens the segment as it
stands, its input carried. Every opening is then read by the flow's `input`, as
every start is: a misfit is the migration's `problem`, naming the path and what
was expected, and the body is not replayed. The compiler holds a stated
`transform` alone, the old version's type being in no code; an input carried is
held at the dry run.
A migration from the flow's own version is never stated: `migrate` then
takes the engine's snapshot and the same input, a reset.

The engine's snapshot, `snapshotOf(facts, { before?, to? })`, is a plain call on
a loaded journal, so a script can read it to start a flow of another name. It
holds every answer the body passed and the open wait, and leaves out what is to
be asked again: the failure its hold's step names, or the one whose words its
`flow_failed` holds, a refused guard's verdict with it (a failure the body
caught is kept, and so is one the body failed in words of its own: end it before
that step); a failure a `retry` resumed past; and, under `migrate`, a step whose
request was since withdrawn. `before` ends it before the first answer or wait of
that name, which the journal must hold, a wait so named opening afresh; `to`
ends it at that `seq`. An end from outside is passed over. `before` and `to`
given to `migrate` are where `old.snapshot()` ends; a `snapshot` that names a
cut of its own or reads `facts` ends where it says.

`migrate` first replays the new body over the segment it would open, writing
nothing, and answers `{ id, next, from, to, state, live?, exhausted?, problem?,
unreached, leftOut, told?, applied }`: `live`, what the body first asks for that
it is not given; `exhausted`, `{ spent, budget }`, the budget `live`, an ask,
would find reached; `problem`, `{ reason, next }`, why it cannot run and what
puts it right; `unreached`, each carried
answer it had not asked for by then, one asked later, one asked beside `live` or
a name the new body lost, so only those not named are known to be passed;
`leftOut`, each
completed step left out that wrote to an entity, started a flow or opened a
request, which runs again while what it wrote stays; `told`, the parent already
told of the failure, which is told nothing of the migration and then, as by any
end, of the new segment's. Without `apply` that is all.

With `apply`, and no `problem`, one append opens the thread's next segment,
`flow_started { snapshot }` at the new version, and ends the old one with
`flow_closed { to, reason, by? }`, the one close that gives a `reason`, an end
from outside as `endFlow`'s is. A failed instance closes so after its
`flow_failed`, and so does a standing flow's own that `endFlow` ended. The new
segment keeps the starter, the parent, the bound of every signal a wait took, a
left-out wait's among them, what was spent, by the flow and by each step, a
left-out step's among it, and the open requests; an open or granted one a
left-out step opened is withdrawn, and the step asks a new one. An answer
already given to the old one stays on the inbox, and the wait takes it first, so
a body that leaves out a step that asks compares the `request` an answer names.
A wait whose earlier end of its name is left out opens afresh, its deadline
whole. A worker runs the segment as any other. A signal, an end and a next
migration reach it by the old id, as after a close.

It fails `NotMigrated`, nothing written, for an instance that completed, or that
closed while it was read; for one `endFlow` ended, unless `standing` is given,
which says a registration names the flow `standing` now, the id's thread is the
one a worker begins of it (`standingOn(flow)`) and `by` names somebody; for an
earlier segment's id where [`psytogen migrate`](../commands/migrate.md) states
it; for a version no entry names, for a `before` the journal does not hold, for
an entry that throws or answers a promise, and, with `apply` on Postgres, for
one whose lock a worker holds, since it takes the flow's lock; `ThreadPassed`
for a thread handed on; and `StaleWrite` where a fact landed meanwhile, on the
journal or on a request it withdraws. A run that holds no lock, `runFlow`'s in
process or on the memory store, is not refused: once its segment is closed its
next write fails `StaleWrite`, and the step it was in runs again in the new one;
a step reports with `reportTo(definition, to, name, payload)`
(`@psytogen/flow`), staged on its unit of work as `stageSignal` stages a signal:
`message_received { name, payload, from: "flow:<the reporter's first id>" }` on
the inbox of `to`'s thread, or of the flow it was handed to, whichever segment
holds it, written `any`, after `signal`'s checks against `definition`, the
holder's (`NoSuchWait`, `PayloadRefused`, `NoSuchFlow`, `FlowEnded`), and the
one rule's (`answerRefused`, `NotAdmitted`): `to` must be the flow whose step
started the reporter or a flow the reporter's step started, each read from its
start (`<reporter> reports to <to>, which neither started it nor was started by
it`, `forbidden`), and the wait one answered `flow` or `anyone` (`<flow>'s wait
"<name>" is answered by <answer>, never by a flow's report`, `invalid`), never
`end` or `retry` (`… is a control signal, sent by a person or a service, never
by a flow's report`) nor `message` (`… takes the messages sent to the flow's
party`), each `invalid`; a refusal, a report to a flow that has ended among
them, fails the step as any refused staged signal does, nothing written;
a flow's end tells its parent, its `flow_started`'s `parent`: the append of
its `flow_completed` or `flow_failed` (its body's failure, a `final` step's
among them, or `endFlow`'s) carries
`message_received { name: "ended:<first>", payload, from: "flow:<first>" }`,
`<first>` the first id of its thread, the id its parent started, and `payload`
a `ChildEnd`, `{ ended: "completed", result }` (`result` `null` for none) or
`{ ended: "failed", error }`, onto the inbox of the parent's thread, or of the
flow it was handed to, by a report's path, written `any`, so the end and its
telling land once or not at all;
a close or a migration is no end, its next segment keeping the parent, nor is
a failed or held run; the end to a parent that has ended lands on its inbox and
is taken only where the parent is begun again by a migration, and to an id no
flow holds lands on that id's inbox, no row made;
a family's cancellation is the parent's to forward: its body takes a signal
`cancel` it lists and forwards it from a step to each child its steps started,
`reportTo(definition, child, "cancel", payload)` onto a wait the child lists
answered `flow`;
from outside, `endFlow(store, id, { by, reason })` (`@psytogen/flow`) ends a
flow for good, whatever its row's state while it is not over (`over`): it
appends `flow_failed { error, by, reason }`, `error` the text
`ended by <by>: <reason>`, fenced at the journal's highest `seq` as its row
holds it, and on Postgres in one transaction holding the lock a worker runs the
flow under, as `migrate` does (`unlessRunning`), so a step may end other flows
on its worker's own store, and answers the fact; its row's state is then
`ended`, where a flow its own body failed is `failed` (`endOf`);
an end stops at an earlier end: by an id whose thread was ended so at that
segment or a later one and has gone on since, as a delivery's does, it is
refused `NotEnded`, naming who ended it, when, and the current segment, whose
own id ends that one; a signal, a resume and a migration by that id go on
reaching the current segment;
it refuses `NotEnded { id, reason }`, nothing written, a flow never started, one
over and one a worker is running (`<id> is not ended: it is running now; next:
end it again`); a run that takes no lock makes the end `StaleWrite` by a fact
landed first, and writes nothing once the end has landed;
the wait it left open, its deadline with it, wakes nothing, each request it held
open is withdrawn in the same append, and a signal its inbox holds, a `retry`
among them, is left untaken;
the end tells its parent, as every end does, and reaches no inbox, thread or
child of its own: the children it started run on, and the ended id is taken
for good, `startFlow` answering `false` there; the end of a delivery
(`deliveryFlow`, [the store](the-store.md)) also starts its thread's next
segment past the message it held, in the same append, setting it aside;
the walk of `step_completed.entities`, and of a migration's `flow_closed.to`,
that finds the children (`family`) also gives the rolled cost and the nested
trace, every level, each journal whole;
a page reads a parent's children by their rows instead, one level, each child
a thread its steps started, read by its current segment, since its next
segments keep the parent (`childPage`, `childCount`, [the store](the-store.md));
a signal its answer admits, to a flow that has completed, failed, ended or
closed, is sent once to the flow its thread's holder then
names when that is another (a handoff landing between the two reads), else
refused `conflict`, nothing recorded (a held flow has not ended, and takes it);
the engine's `signal` refuses a `retry` to a flow that has not ended and is not
held, by its row, or whose hold a `retry` resumes already (`<id> is resumed
already, by the retry at its inbox's seq <n>`), `NotAdmitted` `conflict`,
nothing recorded, and writes one fenced at the inbox's highest `seq` and, by a
write of no facts, at the journal's, read before its row, so of two `retry`s
one lands, none lands after an end, and each try it makes again follows a
fact landed above what it read, whatever its row holds; a keyed signal
its inbox already records is answered as it was before either refusal, the
flow's state not read;
a wait named `message`, beside the engine's `retry` and `*`, is the flow's
inbox for the messages sent to its party (`flow:<first>`, or `agent:<id>` for
the flow at that id, each staged by `stageMessage`), answered `flow` alone, who
may send being the rule of the service that sends: `flow` throws `flow <name>:
the wait message takes the messages sent to the flow's party, admitted by the
rule of the service that sends them, and is answered by <answer>; next: answer
it flow, or name the wait otherwise` for one answered otherwise, and a signal
to it is refused (6 below);
a wait named `request` is woken by the answer to a request the flow's step
opened, `{ request, granted }` on its thread's inbox, answered `flow`;
every end of a thread, its completion, its failure or an end from outside,
withdraws in the end's own append each request the thread holds open or
granted, `request_withdrawn`, so an answer after it is refused; a close is no
end (*Approval* in [asks, tools and cost](asks-tools-and-cost.md));
a request still open for a person being erased is withdrawn alone where its flow
is another's and goes on (`endPersonStreams`, [the store](the-store.md)), and
the wait `request` takes `granted: false` for it, as for one declined;
what stays a signal acts on an instance and is not words to a party: a guard's,
`end`, `retry`, a child's report and
`ended:<id>`, each admitted by its wait's rule, and `end` and `retry`, the
control signals, by the rule of the service that sends them where it states
one (*A signal's admission*), a stored one told from words to a party by
its inbox and name alone (`isSignal`, [the store](the-store.md));
a wait states the schema of what it takes where the flow lists it,
`{ answer, payload }`, a `Schema` that decodes plain JSON; one with no
`payload` takes none, a guard's states `GuardVerdict` (stating none, it
refuses every verdict), and `retry`, the engine's, never states one (`flow`
throws `flow <name>: the wait retry is the engine's and takes no payload`, and
`… the payload of the wait <name> is no schema` for one that is not a schema);
after the wait's name and who may answer it, the engine's `signal`
reads the payload as the store would hold it by that schema and refuses one it
does not read, or anything but `null` or none for a wait stating none (its
body given `undefined`),
`PayloadRefused { flow, name, issues }` (`the wait "<name>" of <flow> does not
read the payload: <issues>; next: send a payload its schema reads`), the issues
in the schema's words and never the payload's values, nothing recorded; the
generated `<name>Signal` refuses it `invalid`, `<flow>'s wait "<name>" does not
read the payload: <issues>`; a `retry`'s payload is never read; a report is
read by the schema of the definition it names, and a recorded signal is read
again,
by the schema of the name that took it (each `or` name its own), whenever a
wait, `fresh` or `from` alike, takes it: one the schema does not read, sent
before the schema was or changed, or read by another definition's, fails
the run `PayloadUnread { flow, name, signal, issues }` (`the signal <seq> the
wait "<name>" of <flow> took does not read by its schema: <issues>; next: give
the wait a schema that reads it and signal retry, or end the flow`) after the
wait's end is written, the body given nothing and the signal kept, on every
resume, as any failed run, until a schema that reads it and a `retry` carry the
flow on with the decoded value or `psytogen end` ends it (an ask's recorded
answer its `shape` no longer reads fails the run `AnswerUnread` alike, and a
live answer that does not read `AnswerMisfit`, no answer recorded and its
call's cost recorded as `answer_misfit`:
[asks, tools and cost](asks-tools-and-cost.md));
a signal to a flow never started for the entity, no row of the flow on its id,
is refused `not found`,
`no flow <id>; next: signal a flow that was started`, nothing recorded, the
engine's `signal` failing `NoSuchFlow { id, flow }` after the wait's name and
who may answer it are checked, so one sent first is never taken by a flow
started later on the id, while a flow started and not yet run takes a signal
sent before its wait opens;
a signal given a `key` (a string of one character or more;
`@psytogen/flow`'s `signal(store, definition, id, name, payload, { key? })`,
after those refusals and before the flow's end and a `retry`'s hold are read)
that the flow's inbox, its thread's, already records on a `message_received` of
the same `name`, `payload` (as the store holds it, `storable`) and `from` is
answered that fact's `seq` and records nothing, so a caller's retry is one
signal, once for the thread's life, and one the inbox records on another
signal is refused (`KeyReused`; the generated service `invalid`), nothing
recorded;
else it is recorded with `key` beside `from`, the key found by one read of the
index `facts_message_key` ([the store](the-store.md)), never the inbox whole; a
key holding U+0000 or an unpaired surrogate dies the signal before its
inbox is read, nothing recorded, `signal: the key "<key as JSON>" holds U+0000,
which the store cannot hold; next: give a key without it`; the generated
`<name>Signal` answers a key sent again `{ id }`, as it answered the first, and
refuses an empty key, `invalid`, before it reads, its runner refusing a key, an
id or a payload holding U+0000 or an unpaired surrogate, which the journal would
store as another, before it runs (the service layer's);
a `waitFor(name)` takes the next signal of its name the flow has not taken,
even one sent before the wait opened, so one flow looping on one listed name is
a conversation;
a guard's pause, and a `waitFor(name, { fresh: true })`, take only a signal
recorded after they opened: the wait records the inbox's highest `seq` as it
opens (`wait_started.above`, written when above 0), which raises the bound of
its name and each `or` name, so an answer sent before the pause opened (a
second click on an earlier pause) is taken by no wait and wakes no flow, in
this segment or a later one; an answer recorded in the instant a pause is
opening,
after the pause has read the inbox's highest `seq`, is taken by it, so a caller
that may send an answer twice sends a `key`;
`waitFor(name, { from: <a flow's id> })` takes its own name's signal only when
that flow sent it (`from: "flow:<id>"`, a child's `reportTo` from any of its
segments, or a signal its step stages), compared with the
sender's whole id, recorded as `wait_started.from`, a signal of the name from
another sender passed over, and that flow's end too, whichever lands first,
answering its `ChildEnd`, the wait's end recording `took: "ended:<id>"`; a
child's end raises no bound, so every wait from that child takes it, a later
one in the segment that took it and one in a later segment alike, and a
`fresh` wait given `from` takes that end whenever it was recorded, before the
wait opened or after: an end follows nothing, so it is never stale;
a wait reads each of its names above that name's own bound by the index
`facts_message_name`, a page of 50 signals a name at a time, past the ones it
passes over (a reply from another sender), so neither a wait nor an append
reads what the thread took or what other names hold;
a `waitFor(other, { or: [name] })` waiting on another listed name takes it too,
answering `{ took: name, payload }`, its end recording `took` so no later wait
takes that signal again; every wait's end that takes a message records
`from`, the party that sent it, on its `wait_ended`
(`{ name, signal, took?, payload, from? }`; none for a message no party sent,
nor for the wait `*`), and a wait given options answers it as `from`, read
back on a resume;
`waitFor(name, { within })` writes its deadline once as `until` on its
`wait_started` (`within` absent or `undefined`, no deadline), takes a signal
of its names only when it was recorded before `until`, whenever the run that
reads it comes, and once the store's clock has reached `until` with no such
signal ends `{ timedOut: true }`, the sweep waking it, never sleeping in the
run; a signal recorded at or after `until` is not that wait's and stays in the
inbox for the next wait of its name, with any signal behind it: a wait takes
none past an earlier one it has not taken, but a report its `from` passes
over;
an `or` name the flow's `waits` do not list holds the flow as an unlisted name
does;
a wait and a guard are the body's own, called on the fiber the body runs on:
one called under `Effect.race`, `Effect.raceAll`, `Effect.raceFirst`,
`Effect.all` with concurrency, `Effect.timeout`, `Effect.timeoutOption`,
`Effect.timeoutOrElse` or a fork runs on a fiber of the combinator's and fails
the run `WaitForked { flow, what, name }` (`<wait|guard> "<name>" of <flow> is
not run by the body itself: Effect.timeout, Effect.race, Effect.all with
concurrency or a fork is around it, and would leave it behind when the other
side ends; next: write waitFor("<name>", { within }) or guard("<name>", check,
{ within }) for a deadline, or waitFor("<name>", { or: ["<other>"] }) for
another signal`), a defect no `catch` in the body recovers, raised live and in
replay before the wait writes its `wait_started` or the guard runs its check,
whichever side would have ended first and whether or not a timer would have
fired: nothing of the wait or the guard is written, no guard is skipped and
the journal replays with no divergence; `Effect.all` with no concurrency,
`Effect.timed` and every combinator that forks nothing leave a wait the body's
own;
two waits open at once on the body's own fiber, a wait whose `Waiting` the body
caught and a second wait begun after it, fail the run
`WaitsOverlap { flow, first, second }` (`waits "<first>" and "<second>" are
open at once in <flow>: a flow waits on one thing at a time; next: write
waitFor("<name>", { within }) or guard("<name>", check, { within }) for a
deadline, or waitFor("<name>", { or: ["<other>"] }) for another signal`), the
first's `wait_started` written and the second neither reading nor writing;
a body that goes on while something it began has not ended fails the run
`LeftBehind { flow, what, name, at }`, a defect raised before `at` reads or
writes, `at` the step, wait or guard the body began, or its end where it
completes: `what: "wait"` when a wait ended the run `Waiting`, the body caught
that and went on to a step, a guard or its end (`wait "<name>" of <flow> has
not ended and the body went on to <at>: a wait ends its run until it is
answered, and the body caught that; next: let the wait's Waiting fail the run,
catching only the errors the body means to handle`), and `what: "step"` when
a step was interrupted while its effect ran, by `Effect.timeout` or a race
around it or by `Effect.all` with concurrency when another of its effects
failed, and the body went on (`step
"<name>" of <flow> was interrupted while it ran and the body went on to <at>:
Effect.timeout or a race around a step, or Effect.all with concurrency whose
other effect failed, leaves the step with no answer; next: give the step its
own deadline, step("<name>", effect, { timeout }), and let a failure of one
step fail the others' run`); a step's own deadline is its `timeout`, which
dies `StepTimedOut`; steps under `Effect.all` with concurrency are journalled in
the order they end, and a replay hands each its end in that order: a step whose
place in the journal has not come waits until the body's others are handed
theirs, or the body interrupts it as it did live, and once no branch of the body
can go on and none sleeps, the step first asked for is the divergence, whatever
time any of it took; an `Effect.sleep` is slept again, so a branch that never
stops sleeping keeps that answer from coming, and a call outside a step that
reaches outside the process is not waited for, so a step that waits beside one
is the divergence; an end the journal holds of a step so interrupted is passed
over where a later run began the step again, and is the divergence otherwise; a
step the body asks for before another, both at once, is the divergence where the
journal began the other first; not told, since a run cut short, or a body
corrected after a hold, leaves the same journal: a step the journal began and
never ended that the body no longer asks for, and a step interrupted before it
began that the body asks for after the one that failed, once another has ended,
or beside one the journal ended before it began any other; a step forked beside
a wait on the body's own fiber whose end was recorded between the wait's start
and its end is the divergence; a step that `Effect.all` with concurrency
interrupted, the body having caught another step's failure, is refused at the
run in which it was interrupted: that failure being recorded, a `retry` of the
body as it was answers it at once: it begins no other step and goes on where the
step that failed is listed first, and listed later the others begin, are
interrupted again and hold the flow at every `retry`, so the body is corrected
before the `retry`; a step that fails for good (`final: true`) beside others
under
`Effect.all` with concurrency, nothing caught, ends the flow `flow_failed`,
the others interrupted; and a run stopped from outside, a worker
stopping or a server closing, is an interruption alone, never one of these;
from any of the three on, the pass writes nothing more: no wait ends, no later
step runs or records its answer and the flow neither completes nor fails,
whatever a `catch` in the body makes of the failure; under a worker the flow
is held at that run, `flow_held { reason: "body" }`, a failure that also holds
a `Waiting` read as the mistake;
what the pass wrote before it stays in the journal, an overlap's or a left
wait's `wait_started` with no end and a left step's `step_started` with no
answer, and a corrected body and a `retry` resume on the journal as the
stopped pass left it:
a wait of that name resumes the one recorded, with its `until` or with none as
it was opened, and a replay reports the fact when the body no longer reaches
it; the sweep reads a flow's latest `wait_started` with no end as its open
wait, the one the condition names (`lifecycleOf`), so the wait the corrected
body opened is the one that wakes it, and while the body opens none the wait
left open does: a timer's `until` ahead wakes it by no signal and no other
deadline, once passed the flow is run at every sweep, and a signal wait the
body no longer makes wakes it only by a signal of that name; ending the flow
(`psytogen end`)
is the way out that leaves none of this, and the work is then started under
another id: an ended id is taken for good, and a start there answers
`started: false` and runs nothing;
a deadline on a wait is `waitFor(name, { within })`, and on a guard's pause
`guard(name, check, { within })`, its `until` written once on the pause's
`wait_started`: a verdict recorded before it ends the pause as one without a
deadline ends, a verdict recorded at or after it is not that pause's and stays
in the inbox, where no later guard's pause takes it, and once the store's clock
has reached it with no verdict taken the pause ends refused,
`wait_ended { name, timedOut: true, worker }` and
`guard_refused { name, reason, timedOut: true }` in one append, the guard
failing `GuardRefused { name, reason, timedOut: true }`, so an unanswered guard
fails the flow unless its body catches the refusal;
a refused guard's words, its `flow_failed`'s error, are `guard "<name>" was
refused: <reason>; next: start the work again under another id if it should
still be done`, and at its deadline `guard "<name>" was refused: no verdict
came before its deadline, its pause's reason <reason>; next: start the work
again under another id and answer its pause in time, or give the guard a
longer within`, the reason the refusal's appended with that pause's end, never
an earlier refusal of the name, in one line and cut at 200 characters (whole in
its `guard_refused`), and one carrying its own `; next:` followed by `, then`
and the guard's next, so the words hold one `next:`;
`Effect.sleep` in a body is no recorded wait: it is slept again on every resume
and no step's deadline bounds it;

## A signal's admission

`@psytogen/flow`'s `signal` and `stageSignal` take no sender. `signal` reads
who is calling from `Caller`, which a host that runs no service (a test, an
eval) gives by `provideCaller(caller)`; `stageSignal` sends as the caller of
the run whose unit of work it stages on, the one the surface, the step or the
agent's tool that runs the service gave it, whatever `Caller` is provided
around the staging, and dies on a unit of work no service's run opened
(`runUnitOfWork`): `stageSignal: the signal <name> to <id> is staged on a unit
of work no service's run opened, so nobody sends it; next: stage it in a
service a surface, a step or an agent's tool runs`, nothing written. Each
holds the caller to the engine's one rule of who answers a wait,
`answerRefused(wait, caller, starter, admits?)`, the starter read from the
flow's row; `stageSignal`'s `admits`, the rule of the service that sends the
signal, is asked in place of the wait's answer for a control signal, `end` or
`retry`, alone (`signal` takes none; as generated, an agent type's `<name>Stop`
alone hands one, for `end`);
one admitted records the party the caller sends as (a step's flow,
`flow:<first>`, else the signed-in person, `user:<id>`; an agent's tool is
never admitted) as
the signal's `from`, none for a caller signed in nowhere; the starter it
compares is the row's `by`, the same party id. A reader asks the same
function of an instance's open wait (the follow's `resume`, named only to a
follower it admits).
Refused, they fail `NotAdmitted { id, flow, name, reason, next, kind }`,
nothing written, in the words of 5 to 9 below; a `retry` to a flow that is not
held fails `NotAdmitted` too, read from the row after the key (14 below).

`@psytogen/runtime`'s `admitSignal(signal, journal, own?)` is the run of the
journal's `signal` service in every generated project
(`Journal/services/signal.ts`, which hands it `MAX_SIGNAL_BYTES` and the
repository functions `holding` and `send`); each flow's
`<name>Signal` runs that service with its flow fixed. The map draws it as one
step, `call admitSignal · @psytogen/runtime`, the two repository functions
under it; who answers each wait is drawn on the flow, and what follows is the
same in every project. Every surface first decodes the input
(`SignalInput`, `{ id, name, payload, key? }`): an empty key is refused there
as any input its schema does not read (a typed call's `BAD_REQUEST`, a route's
400, an MCP tool's error); its runner then refuses an id, a key or a payload
holding U+0000 or an unpaired surrogate before the service runs, `invalid`, as
it refuses any service's input so ([the service layer](the-service-layer.md)).
A `MAX_SIGNAL_BYTES` that is no whole number of bytes of at least 0 (`NaN`, a
negative, a fraction) fails every signal as the server's fault, nothing
written, its log naming the fix. The admission then refuses, in this order,
nothing written, each in its words (`<reason>; next: <next>`) and of its
kind, which a
typed call answers `FORBIDDEN`, `BAD_REQUEST`, `NOT_FOUND` or `CONFLICT`, a
route 403, 400, 404 or 409, an MCP tool an error in the words:

1. an empty key, sent by a service with no decode, as the decode refuses it:
   `a signal's key is empty; next: send the signal with a key of one character
   or more, or with none`, `invalid`;
2. a payload nested too deeply to be written as JSON: `a signal's payload
   nests too deeply to be weighed as JSON; next: send a payload nested less
   deeply`, `invalid`;
3. a payload and key weighing more together, as the UTF-8 bytes of their JSON,
   than `MAX_SIGNAL_BYTES` (a test's own by `useSignalBytes`; none where it is
   `NONE`): `a signal's payload and key weigh <n> bytes as JSON together, and
   the most is <most>; next: keep what is larger in a record and send its id`,
   `invalid`;

then reads the flow holding the instance's thread (`holding`), stages the
signal through `send` (the engine's `stageSignal`) as the service's caller,
and answers `{ id }`, the flow it went to, or refuses the engine's failures,
in the engine's order:

4. a name the flow's waits do not list: `no wait "<name>" on <flow>; next:
   name a wait the flow lists in its waits`, `invalid`, the words the
   engine's `NoSuchWait` gives wherever it is shown;
5. an agent's tool, whoever it acts for: `a wait is answered by a person or a
   flow's step, never by an agent's tool; next: ask the person to answer it`,
   `forbidden`;
6. a wait answered `flow`: `<flow>'s wait "<name>" is answered by flow, a
   step's report; next: leave it to the step that reports; a signal never
   answers it`, `invalid`; the wait `message`: `<flow>'s wait "message" takes
   the messages sent to the flow's party; next: send it as a message to the
   flow's party, flow:<id> or agent:<id>`, `invalid`;
7. nobody signed in, the answer not `anyone`: `<flow>'s wait "<name>" is
   answered by <answer>, and nobody is signed in; next: sign in first`,
   `forbidden`;
8. under `starter`, another user: `<flow>'s wait "<name>" is answered by its
   starter, the user who started it; next: sign in as the user who started
   it`, `forbidden`;
9. `role:<role>`, the caller not holding it: `<flow>'s wait "<name>" is
   answered by role:<role>; next: sign in as a user holding the role <role>`,
   `forbidden`;

where the service hands its own rule (`own.admits`), these stand in place of 7
to 9: a wait other than `end` or `retry`, whoever calls, `<flow>'s wait
"<name>" is no control signal, so it is answered by <answer> whichever
service sends it; next: send it with no rule of the service's; a service
states its own only for end or retry`, `invalid`; a caller the rule does not
admit, `<flow>'s wait "<name>" is sent by a service whose rule does not admit
this caller; next: ask a caller the service's rule admits`, `forbidden`;

10. a payload the wait's schema does not read (a `retry`'s is never read):
    `<flow>'s wait "<name>" does not read the payload: <issues>; next: send a
    payload the wait's schema reads`, `invalid`;
11. a flow never started: `no flow <id>; next: signal a flow that was
    started`, `not found`;

then looks for the key: one the inbox records on this signal (its name,
payload and sender) answers `{ id }` as the first did, whatever the flow has
done since, and records nothing, before the flow's state is read; else it
refuses

12. a key the inbox records on another signal: `the key "<key>" names another
    signal on <id>; next: give each signal a key of its own`, `invalid`;
13. a flow that has ended, its thread's current segment: the thread's holder
    read again and the signal sent once to it where that is another flow, else
    `<id> has <completed|failed>: no wait of it will take a signal; next: signal
    a flow that has not ended`, `conflict`;
14. a `retry` to a flow that is not held, read from its row: `<id> is not
    held (<state>); next: send retry once the flow is held: a retry resumes a
    held flow`, `conflict`.

## The worker's failures, holds and timeouts

a stale write is a `step_conflicted` fact on the flow, the step run again at the
next sweep, the tenth of one step and each after it a failed run too;
a run whose stale write is recorded as a `step_conflicted` with no `run_failed`
is told `flow-conflicted { id, step }` in place of `flow-failed`, one stderr
line naming the flow and the step and never the entity written
(`flow <id> step <step> conflicted: its write was stale; the step runs again at
the next sweep`), the entity on the journal's `step_conflicted` alone; one
recorded with a `run_failed` is told and printed as a failed run, its error
naming the entity;
a failed run is a `run_failed` fact on the flow and, when it does not hold the
flow, one stderr line, the next after a growing delay (1, 2, 4, 8 s), an
answered wait notwithstanding, the fifth holding the flow (`flow_held`, read
`held` on `view`'s Instances) until a signal `retry` resumes it: one recorded on
its inbox after the hold, sent by a caller, the engine and the worker deciding
it by the one rule, read from the hold and the inbox alone (`resumeOf`, and the
row's `due`), never from the definition running it; a report is never a
`retry` (`reportTo` is refused `NotAdmitted`, `… is a control signal, sent by
a person or a service, never by a flow's report`), so every `retry` on an
inbox was admitted, a flow's step's as a person's; a caller's `retry` is
recorded only while the flow's `waits` list it and the flow is held
(`signal`), so a hold no caller's `retry` can resume (its
definition lists none, or lists it answered `flow`) stays held, nothing
launched, until a
definition listing `retry` answered otherwise is signalled, or `psytogen end`
ends it; and a run whose definition cannot honour a tool's call
(`DefinitionDiffers { step, tool, reason }`, `reason` `not offered` for a tool
the recorded listing no longer lists, `input refused` for a recorded input the
tool's schema now refuses or `no request` for an ask given no `request` whose
call is marked `approval: true`, by its tool or its recorded choice;
`flow_held { reason: "definition" }`), holding it at once, a run that holds its
flow one stderr line, its hold's alone, naming its reason and its error
(`held after 5 failed runs: <error>; signal retry to resume`,
`held: the
definition no longer honours a recorded choice (<step>: <tool>, <reason>)`, or
`no request`'s own, `held: ask <step> is given no request, …`), a
run's failure worded in
one line that cannot throw (a tagged error whose fields `JSON.stringify`
refuses, a circular one or a BigInt, as its tag and Node's `inspect` of them at
depth 2;
an untagged refusal, a service's
`{ reason, next }`, as `<reason>; next: <next>`, in its `step_attempted` and
`step_failed` too), a failure whose facts cannot be
appended recorded instead as `failureFacts` of the fixed error
`the run failed and its failure could not be recorded` (its `flow_held` at the
fifth), else as that `run_failed` alone, and when not even that can be written
counted in the worker's memory for its delay alone, `retryDelay` of the
failures recorded and counted, growing to its ceiling of 100 s, and never held,
`flow-unrecorded` told for each (`failed and its failure could not be recorded:
<error>; tried again in <n> s`), so the journal holds no state the worker does
not and every reader reads the flow as able to run; the count cleared when the
flow moves or its inbox grows and kept for the worker's
life alone, a payload's U+0000 or surrogate with no partner, which `jsonb`
refuses, written U+FFFD by both stores (`storableJson`), a step answering its
result as recorded, a new flow's body handed its input as its `flow_started`
records it, a failure's text (a step's `StepFailed` and `step_failed`,
a flow's `FlowFailed` and `flow_failed`) and a flow's result likewise, so the
live run, a resume and a replay read the same words, an entity id or a fact's
kind holding U+0000, which Postgres's `text` refuses, or a surrogate with no
partner, which Postgres would hold as U+FFFD and so as another id (`unstorable`,
the one statement of what the store cannot hold, exported), dying the append on
both stores before any write, `append: the entity id "<id as JSON>" holds
U+0000, which the store cannot hold; next: give an id without it`
(a surrogate named by its code point, as `U+D800`), a fork of
such an id or under such a tag dying alike before any copy, `fork: the entity
id "<id as JSON>" holds …` or `fork: the tag "<tag as JSON>" holds …; next:
give a tag without it`, a read of such an id or kind (`load`, a
subscription's, `highest`, `highestOfKind`, `noLaterThan`, `instance`,
`instances` naming one as its flow, starter or `before`, `waitingFor` naming
one as the person's id or role or its `before`, or `waitingCount` as the
person's id or role)
answering as for an entity never written, never Postgres's refusal nor another
id's journal, each in one function both stores are returned through (`guarded`),
so they answer such an id alike, and an answer with a `cost` whose
`step_completed` the store refuses failing `step "<name>" answered and its
record was not written; its cost (<model>, <input> input and <output> output
tokens) is recorded: <the store's reason>`, or `is not recorded` where the
store refused its `answer_lost` too
([a failed call's cost](asks-tools-and-cost.md#a-failed-calls-cost)). That fact
is the one a holder fenced out still writes, unfenced, and it moves no flow, one
ended, held or failing staying so, and fences out nobody: a run, or the record
of its failure, whose append finds nothing else above the head it knows takes
those facts in and appends again;
a run in process by a definition of another `version` than the `flow_started`
records, whichever `migrations` it states, writes nothing and fails
`VersionDiffers`, naming the ways on,
`<id> was started at version "<a>" of <flow>, and this is version "<b>"; next:
state migrations["<a>"] on version "<b>" and carry it on from the step it stands
at (psytogen migrate <flow id> --apply, migrate in code), run version "<a>" to
finish it, or end it (psytogen end <flow id> --reason <text>, endFlow in code)`;
a worker makes no such run: it runs the instances of the versions its flows
state, a name it is given at two versions each by its own definition, and
leaves one of another version as it stands, waiting, due or held, nothing
written on it, for a worker that runs that version, so a deploy of a new
version beside a worker of the old lets each instance end on the version it
started at; one it starts as it boots at an id standing at another version is
left and told alike (`flow-unrun`, below); `migrate` (above) takes one waiting,
due or held, a held one with no `retry`, and the signal that woke it is on
the inbox for the next segment;
a replay reads a journal ended from outside, a migrated one among them, as the
open journal its body wrote, the visible facts before that end, the
`flow_failed` or `flow_closed` giving a `reason` with or without a `by`
(`isOutsideEnd`), so it replays clean under its own body;
the worker's failure facts are appended fenced at the journal's highest `seq`
its read found, so none lands after an end: a fact landed since (an end from
outside, a holder after a lost lock) refuses them `StaleWrite`, and that run
records nothing more, its fallback and lone `run_failed` included, and is told
`flow-failed`; a lone `run_failed` is fenced at the head last read, and none is
tried with no read; a signal reads the visible journal for its end only after
a `rewound`;
a sweep that cannot read the journal is one stderr line when sweeps start
failing (`sweep-failed`) and one when a sweep reads again (`sweep-recovered`),
the running flows going on, and a store that will not open restarts the worker
after `SWEEP_INTERVAL`;
a flow a worker is given to start as it boots (`start`) is begun as `startFlow`
begins one, beside the sweep, in one of the worker's slots, and the sweep runs
it, so a failed run is only ever recorded on a journal that holds its start; a
start holds no other flow back while another slot is free; one the store has not
answered within `START_TIMEOUT`, 30 s (`runWorker`'s `startTimeout`), is told
`start-unanswered { id, waited }` once until it is answered, and kept in the
worker's `unanswered`, its id and since when, which `unansweredStarts()` of
`@psytogen/runtime` lists, which makes the project's `/health` `degraded` and
which its log names since when ([a project](project.md)); that try is
cut short, its statement cancelled and its transaction rolled back, or its
connection closed, 5 s later, where the database is silent, and its slot given
back; the start is made again after the delay below, each try cut alike, for the
worker's life; what was cut may still land, and one start is recorded however
many try, each fenced on an empty journal; it is answered once the store answers
a try, or once this worker runs the flow, begun before or by a try cut short,
and `start-answered` is told; a start the store then fails, or
that is refused, is told that alone, as below; only the starts a worker makes as
it boots have this time: one a request, a step, a close or a command makes waits
as its caller does;
a try silent as it waits for a connection of the pool, or at its transaction's
`BEGIN`, `COMMIT` or `ROLLBACK`, is ended alike, and a worker stopped meanwhile
waits for that end;
a write of a run (a step's, a wait's, the flow's end) the store has not answered
within that same time is told `write-unanswered { id, step?, waited }`, once,
and `write-answered` when it is, one stderr line each, `flow <id> step <step>:
the database has not answered its write for 30 s, and its slot is held
meanwhile; next: see what holds it, in pg_stat_activity`; it is ended at the
run's `stepTimeout`, never sooner than it is told (a step's own `timeout`
bounds its effect alone, and `NO_STEP_TIMEOUT` leaves the write without an end,
told), cut short as a start's try is, and the run fails as one whose
connection was lost: a `run_failed`, each read and write of it bounded by the
30 s, or `flow-unrecorded` where that is silent too, the flow's lock let go or
its connection closed as soon, and the slot given back;
what was cut may have landed, and the next run reads the journal, so the step
is run again only where its write did not;
a start the store fails is told
`flow-unrecorded` and made again after its delay (1, 2, 4 s, to 100 s), for the
worker's life and by the next worker given it, once however many make it; one
that fails otherwise (`BadFlowId`, `InputRefused`, facts at its id that are no
start of its flow, or a defect) is told `flow-failed` and made again by the next
worker alone; and one that finds its flow there says how it stands, of its
thread's current segment: `flow-held` for one held, `flow-failed` with `over:
true` for one that failed or was ended, which no worker begins again,
`flow-done` for one completed, and nothing for one open, which the sweep runs,
or one this worker ran itself since;
a read of the due rows, or a start as the worker
boots, that finds an instance the worker does not run, of a flow it runs at
another version or an outside party's delivery whose flow it does not run, tells
`flow-unrun { id, flow, version, runs }`, `runs` the versions of that flow it
runs, once a flow and version for its life, one stderr line naming what to do,
and its later reads pass the rows of that flow and version
([the store](the-store.md));
a step that lands with a model call's cost holding a count its provider did
not report (`missingIn`: a `clamped` count `null`, `NaN` or an infinity) is
told `count-missing { id, step, model, missing }` once the append lands, once a
call recorded, and the generated worker prints one stderr line,
`flow <id> step <step>: <model> gave no <input|output|input or output> token
count; it is recorded as 0, so the call's cost is understated` (the calls read
back by `missingCounts`, [asks, tools and cost](asks-tools-and-cost.md)), and
one a priced flow's rate gave no price for `call-unpriced { id, step, adapter,
model }`, alike;
a run whose body made a mistake, an unlisted wait (`UnlistedWait`), a wait of
`retry` (`ReservedWait`), a step name repeated in one pass (`RepeatedStep`), a
name that is none (`UnfixedName`), a wait or a guard not run by the body itself
(`WaitForked`), two waits open at once (`WaitsOverlap`) or a wait or a step left
behind (`LeftBehind`), is held at once,
`flow_held { reason: "body" }` beside its `run_failed`, and one whose step used
up its `attempts`, uncaught, `flow_held { reason: "step", step }`, the keys
`reason`, `step`, `failures`, `error`, `inbox` and `worker` in that order, and
one whose ask at an agent's party id found its budget spent, or a call it counts
unpriced (`Spent`),
`flow_held { reason: "budget", step }` alike ([asks, tools and
cost](asks-tools-and-cost.md)), the reasons asked `definition`,
`body`, `step`, `budget`, then `failures` at the fifth (`HOLD_REASONS`, each
kept with the hold's `step` on the instance's row, [the store](the-store.md)),
each one stderr line,
`held: <error>`, `runFlow` recording nothing for
either in process and failing with the error itself, never `flow_failed`, so
code that does not run into it and a `retry` resume the flow;
a step given `final: true` beside `attempts` (`true` or absent, any other value
dying as a bad `attempts` does, and dying without `attempts`) ends the flow on
its used-up attempts, `flow_failed`, as a refused guard and `ThreadPassed` do;
with or without it the step records `step_failed` and fails `StepFailed`, so a
body that catches it runs on and replays alike; its words, the hold's and its
run's `error` or the `flow_failed`'s, are `step "<step>" failed after <n>
attempts: <error>; next: correct what made it fail, then signal retry to give
the step its attempts afresh where a worker held the flow, or, where the step's
final: true ended it, bring it back at this step with psytogen migrate and its
id, or start the work again under another id`, the error in one line
and cut at 200 characters (whole in its `step_failed`), and an error
carrying its own `; next:`, a refusal's, giving that next in place of `correct
what made it fail`;
a replay takes a recorded `flow_failed` of either in its words, what they
advise after `; next: ` apart, or, as engines
before recorded it, as exactly the failure's tag and fields (`StepFailed {…}`,
`GuardRefused {…}`); an engine before diverges on one recorded now, and an
eval's history recorded before differs at that `flow_failed`;
the effect of any step given
`attempts` that fails `LastAttempt { error }`, a refusal trying again cannot
change, uses up its attempts at that one, `step_failed { attempts }` the ones
made and `error` its text, and fails `StepFailed` at once, as above (without
`attempts` it is the step's failure as any other is, its `run_failed` worded
by that `error` in one line, cut at 200 characters);
a step given no `attempts` whose failure the body catches and goes on from
records it, `step_failed { step, error, failure }` with no `attempts`, in the
append of the next fact the pass writes and before it: the next step's start or
answer, a wait's start, the flow's end; so a run cut before that fact runs the
step again as an unfinished one, and one cut after it, a resume or a replay is
handed the failure and runs nothing; `failure` is the error's JSON, an `Error`'s
`name`, `message` and `cause` among its fields, one JSON cannot write kept as an
`Error` of its words, and it is kept whole, as `error` is: a client's error that
holds a request's headers or its body is mapped to one of the step's own before
it leaves the step; the body is handed what `failure` reads back as in the run
it failed in too, so it takes one way in all of them: its `_tag` and fields are
there, one with a name and a message is an `Error`, and none is of the class it
was made of nor has its getters or methods, so branch on the tag
(`Effect.catchTag`), never by `instanceof`;
one the body does not catch reaches the run as it was, is not recorded, and the
step runs again at the next run; one recorded that the run ends of all the same,
as it is, as a defect, as another error's cause or in a list of failures (its
handler ran a step, `Effect.tapError`, or a step beside it wrote before the run
ended), is named by the `step` of a `run_failed`, the worker's or, in process,
`runFlow`'s own, or by the `step_conflicted` of a stale write, and answers no
more: the step runs again, and a replay of what ran on it, its handler's steps
among them, diverges; an error that says nothing of it is the body's own, and
the failure stands; a caught failure moves no flow, so failed runs are counted
past it; a step the body tries again by its name (`Effect.retry`) records each
failure it went on from; an eval's history recorded before this differs at that
`step_failed`;
a `retry` resuming a hold of reason `step` gives that step its attempts afresh:
its `step_failed` and `step_attempted` at or below the `seq` of the latest
`flow_resumed` whose hold names it no longer answer or count, in the run, the
sweep's attempt delay and a replay, no other step's recorded failure moved;
a `retry` resuming a hold of reason `budget` begins the flow's spend again from
its `seq`, read in the same scan;
an open journal held for its body or a step replays with no divergence;
an eval's run forward that ends held (a body's mistake, or a step out of
attempts without `final`) is a case that did not finish;
every step's effect is bounded, by the step's own `timeout` (a positive
duration, with or without `attempts`, or `NO_STEP_TIMEOUT` for none;
`"Infinity"` is the same), else by its run's `stepTimeout` (`runFlow`'s;
`runWorker` passes its own to each run), else by `STEP_TIMEOUT`, ten minutes
(the OpenAI and Anthropic client libraries' default for one request);
an `ask` or `askUntil` turn stating no `timeout` takes it as any step does (it
bounds the ask's one step, so the Google adapter's retries of a request the
provider refuses as retryable and their waits together, and one request alone
under `maxRetries: 0`), and a tool's run step and a guard's check take the
run's;
a person's file an ask sends is read in its step, through the run's `Files`
(`runFlow`'s `files`; `runWorker` passes its own to each run, none by
default), so the step's deadline bounds its reads with its call, and a file
not read, `FileUnread`, fails the run as any step's failure does, the fifth
holding the flow
([asks, tools and cost](asks-tools-and-cost.md#a-persons-files));
at the deadline, on Effect's `Clock`, the effect's fiber is interrupted without
waiting and the run dies `StepTimedOut`
(`step "<step>" of <flow> did not answer within <after> ms`), a failed run on
the ordinary path (`run_failed`, retried after its delay, the fifth holding the
flow for `failures`), never an attempt (under `attempts` each attempt's effect
is bounded);
an effect that answers before its first yield runs with no timer, and a step
answered from the journal and a replay run none; the deadline is never
recorded, so a journal reads and replays the same whatever it was;
a wait (`waitFor`, a guard's pause, a timer, which sleeps in the run when
shorter than the sweep interval) is no step and no `stepTimeout` ends it (a
wait's own deadline is its `within`);
a `stepTimeout` that is no positive duration dies before anything runs or is
read (`runFlow <id>: stepTimeout <value> is not a positive duration; next: give
one such as "30 minutes", or NO_STEP_TIMEOUT for none`, and `runWorker`'s the
same, opening `worker <worker>:`);
a run stopped from outside while a step runs (its worker stopping, its server
closing) waits for its effect to stop, the step bounded or not, an `ask`'s and
a timed step's among them, so an effect that cannot be interrupted holds the
stop until it ends; the Google adapter's `call` and `embed` abort their request
when interrupted;

Warning: removing the timeout (`NO_STEP_TIMEOUT`, for the project or for a
step) means a step that never returns holds one of the worker's slots until the
process restarts, with nothing recorded and nothing printed, and as many such
steps as the worker has slots freeze every flow on it; removed for the project,
it is removed for every `ask` that states no `timeout` of its own too; prefer a
longer duration, and remove it only for the one step that needs it.

what the worker runs is read from the rows alone ([the store](the-store.md)):
a sweep reads the store's clock once and one statement lists the instances of
the flows and versions the worker runs whose row is due by then, with those of
another version of one of those flows and every outside party's delivery due,
but the flows and versions it has told `flow-unrun` of (`dueFlows`, by
`instances_due`, oldest first by `started_at` and then id), and launches each it
runs and is not running; under its lock the row is read again, and one no longer
due at that clock (another worker ran or ended it meanwhile) is neither run nor
told; `runnable(store, id, at?)` is the same answer for one flow, its row due by
`at` or the store's clock; no sweep loads a journal or an inbox;
a flow whose failures the worker counts in memory waits out their delay on the
worker's clock while its row is due, the count dropped once its row is not;
a signal's wake runs its flow without waiting for the interval: the worker
listens for its life on the store's one listener (`PostgresStore.wakes`), the
wakes gathered for `WAKE_GATHER` (50 ms) so a burst is one pass, and the pass
reads the due rows again and launches those the wakes name: a flow whose inbox
a wake names, one whose journal a wake names at `seq` 1 (a new flow's first
fact), and one whose run there ended at a wait, so a signal that landed while
it ran is taken at once; while a flow the worker launched waits for a slot
(below), the wakes gathered are dropped unread, every launch waiting behind it,
and the next sweep launches what they name, so a flow a signal wakes then may
wait up to one interval longer than for a slot alone; the listener holding
again brings the next sweep forward to then;
one fiber decides, the sweeps and the passes in turn, so no flow is launched
twice;
the interval sweep is the backstop: a wake lost, a listener down or a store
without `wakes` costs at most one interval;
a worker runs at most its `concurrency` flows at once, a whole number from 1 to
the store's `maxConnections` less two, its default, one connection being the
listener's and one a run's statements', and a store of fewer than three
connections runs no worker, each refused before anything runs.

A worker is told to stop by its `stopping`, done with the time its steps have:
it takes up no flow, makes no start, and begins no step nor attempt of one. Each
step running ends and is recorded, with the steps within it, a failure the body
caught, and one beside another that is left; a flow whose last step that was
ends with it. A flow left at its next step, in the delay before a step's next
attempt, in a timer or waiting for a slot has nothing recorded of the stop: its
row is due as before, and another worker takes it at its next sweep, 2 s at most
after the lock is let go. A step not over in that time is interrupted, as a
worker's end interrupts it, and begun again from its top by another worker.
`runWorker` then answers the ids of the flows so cut, none when every step
ended, one whose step was recorded in that same moment among them, which is not
begun again. It waits for the store to answer a `COMMIT` it holds, which only
the end of the run's write cuts short (its `stepTimeout`, above), so a caller
that cannot wait ends the process, as a crash would. A worker stopped is not
started again: run another.

A worker process, `workerMain`, reads `DATABASE_URL`, held `Redacted`, and
`WORKER` through `environmentConfigProvider`, `@psytogen/flow`'s reading of the
process's environment as Effect's config (each lookup read then, a value
empty or of spaces none), and with either missing dies `a worker needs
DATABASE_URL and WORKER in its environment`.

A person's text in a flow. A flow marks its `input` and a wait's `payload` as a
`facts.ts` marks its facts, with `personal(…)`; one with no `person(…)` beside
it is the starter's in an input and the sender's in a payload. A step whose
result was made from somebody's message says whose it is in what it answers, `{
result, whose }`; a step running a service says it by `inStep(<service>, input,
roleOf, { whose: "starter" })`, which answers so. `"starter"` is the person who
started the flow, nobody where an agent, another flow or nobody did; several are
given as a list of their party ids, each of whose erasure takes it; any other is
named, `user:<id>`, as `userParty(input.by)` makes one of an id the input holds.
The person's party id is recorded on the `step_completed`, and a replay compares
none of it, so a flow says it without a migration; a result recorded before it
did stays nobody's. A result with no `whose` is nobody's personal data and is
never emptied. A step that fails, or is refused by the flow's `may`, has no
result and says nobody's, and neither does one whose commit a statement refused
or a conflict abandoned. An ask is given it, `whose`, and says it of its answer
and of what its tools ran, never of a refusal, which a reader knows by its
result; `runGranted` says it of whom the request was for. What `eraseStream`
then takes, and when, is [the store's](the-store.md): nothing of an open flow's
journal, so a body never acts on an emptied value.

An erased flow replays. The body is handed the emptied values, each read by its
schema, and a value of its own that differs from one an erasure emptied, its
result or its failure's words, is held against nothing: `replay` answers no
divergence, and `erased`, that fact's `seq`, with `words`, what the erasure did
([the store](the-store.md)). An emptied result, a step's or a child's, is `null`
in the journal, as is an input or a payload taken whole, and a replay hands over
in its place a value that no body can read: one that does stops there, `erased`,
and past there it is not compared. A body that dies of anything else is reported
as what it died of. Any other difference is a divergence as ever, a step of
another name among them, its line adding `the body was handed <kind> at <seq>,
erased <when>, the text of <person>, by <by>, and may have gone another way for
it`, since a body that branches on a person's text does.
