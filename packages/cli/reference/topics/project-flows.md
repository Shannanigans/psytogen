# A project's flows

A generated project's flows; the briefing keeps a short bullet and points
here.

- Flows: each in `backend/src/modules/<Module>/flows/`, written by
  `psytogen add flow <Module>.<name>`, on `@psytogen/flow` and `effect` in
  `backend/package.json`.
  Code there is under the lint door, `flows/biome.json`: no `Date`,
  `Math.random`, `fetch`, `process`, `performance`, `crypto`, `setTimeout` or
  Node module;
  it reaches outside only through a `step`.
  The body runs again from its top on every resume, a step the journal holds
  answering from it and running nothing, so whatever the body does outside a
  `step` it does again on each resume: a call there that reaches outside (an
  effect that requires nothing, as one of the module's `deps` does, which
  type-checks outside a step as it does inside one; Effect's `Clock`, `Random`
  or `sleep`, which the lint door does not deny) is repeated, a mail sent once
  more for every wait the flow passes;
  a replay (`replay`) runs such a call again too and compares nothing of it,
  since a call outside a step leaves no fact: it parts from the journal only
  where the call's answer changes which step comes next or the flow's result,
  and an eval's run forward runs the call again the same way, so no tool finds
  a call repeated: every call that reaches outside, or whose answer can differ
  from one run to the next, goes inside a `step`.
  A step's result is stored as JSON and the body is answered the stored value,
  on the run that recorded it and on every resume, while its TypeScript type
  stays what the effect returned: a `Date` comes back its ISO string, a `Map`
  or a `Set` `{}`, a field holding `undefined` is gone, and a `BigInt` fails
  the run (`Do not know how to serialize a BigInt`);
  a step answers plain JSON (strings, numbers, booleans, `null`, arrays and
  plain objects), a time as a string or a number the body reads back, so a
  database row holding a `Date` is mapped before the step answers it.
  A deadline is the wait's own, `waitFor(name, { within })` or
  `guard(name, check, { within })`, never Effect's `race`, `timeout` or `sleep`
  around it.
  Given options, a `waitFor` answers how it ended: `{ took, payload, from }` on
  a signal, `took` its name, `payload` what the sender gave and `from` the
  sender's party id (none for a message no party sent), or
  `{ timedOut: true }` at the deadline; given none, the payload alone.
  A wait states its payload's schema where the flow lists it,
  `{ answer, payload: Schema.Struct({ … }) }`; one stating none takes `null`
  or no payload, a guard's states `GuardVerdict`, and `retry` never states
  one. The body's `waitFor` is the one `flow` hands it beside its input,
  `(input, { waitFor }) =>`, typing each payload by its wait's schema, so a
  field the schema lacks, or a name the flow does not list, does not compile;
  the signal service refuses a payload the schema does not read, `invalid`,
  naming the wait and the schema's issues, nothing recorded. With `reply`
  listed as `{ answer: "starter", payload: Reply }`, `Reply` being
  `Schema.Struct({ reply: Schema.String })`:

  ```ts
  const answer = yield* waitFor("reply", { within: "2 days" });
  if ("timedOut" in answer) return { status: "stale" as const };
  return { status: "replied" as const, reply: answer.payload.reply };
  ```

  Each flow's unit test runs on the memory store under `pnpm test:unit`;
  its kill test, `backend/test/integrated/<Module>.<name>.kill.test.ts`, under
  `pnpm test:integrated`.
  Journal's `procedures.test.ts` tests the start, the follow and the signal
  once, on a flow the file states itself, so it passes whatever the project's
  flows become. A flow's
  `<name>.start.test.ts` holds the one case that the project's own router
  reaches the flow, and a module's `entity.test.ts` that its `get` and
  `follow` read its own entity, the owner and another signed-in user each
  answered or refused as the module's `rule.ts` says, a fact that no longer
  parses the server's error; each is the project's to restate when it changes
  a start's input or a procedure's builder, and each asks the module's rules
  what it answers (`mayFollow` and `mayRead` in `rule.ts`), so a rule changed
  there fails neither. A flow's own test holds that a run for a
  person records them on the entity's first fact, as the samples' create for
  them, and the first flow's `services/<name>Start.test.ts` that its start
  writes the record and begins the flow for its caller in one commit, refusing
  an id whose record or flow another holds.
  The kill test ends both its workers when it ends and waits at most thirty
  seconds for the second to stop; a flow that waits for a person lists that
  wait's signal in the test's `SIGNALS` (a name and a payload, sent as the
  starter `ada` once the second worker runs, each when the flow's open wait is
  the one it answers, a guard's pause among them:
  `["approve", { pass: true }]`), and until it does the test fails at that
  bound with `the second worker did not stop within 30000 ms:
  <Module>.<name> still waits; next: list each signal a person sends it in
  SIGNALS`; an agent type's and a corpus's ingestion's kill tests are written
  the same way.
  A flow's own test, `flows/<name>.test.ts`, states what the generated body
  records and answers, and is rewritten with the body. For a body given a wait
  for a person, a case runs the flow to the wait (the run fails `Waiting`,
  naming the wait), sends the signal with `@psytogen/flow`'s `signal`,
  `signal(store, <the flow>, <its id>, "approve", <payload>)` sent as a
  caller the wait admits (`provideCaller(<caller>)`), and runs it
  again before it expects the flow's end; for a body given a second step, it
  expects that step's facts; for a body whose `version` changes, the case of
  a migration fails, since it states the version it waits under and the one
  it crosses to, and is restated with the two. The kill test lists that
  wait's signal in its `SIGNALS`, as above. An eval of the flow: the recorded
  answer answers the wait while the run forward has not left the recording,
  and after, its scripted person by name,
  `scriptedPerson({ <wait>: <payload> })` in
  `backend/src/modules/<Module>/evals/<flow>/<flow>.eval.ts`, where the failure
  `scriptedPerson: no answer for the wait <name>` points; a run forward that
  then differs from a committed result is accepted with
  `psytogen eval <Module>.<flow> --accept`. What the test does not hold: the
  engine's own rules (a version recorded and refused, the fence against a
  stale write, another module's entity of the same bare id, a fact that no
  longer parses), which hold for every flow and are tested in `@psytogen/flow`.
  What a flow and its tools are handed is the module's `deps.ts`: each
  dependency a field of `Deps`, the server's value in `deps` and a test's in
  `testDeps`, built from values at import, never from the store (a step takes it
  from `FlowContext`, a service from `JournalStore`, the flow's own in a step or
  an agent's tool), so a flow reading a field fails to compile until both give
  it.

- Reactions: a flow `psytogen add flow <Module>.<name> --on <kind>` wrote lists
  `on`, the kinds of fact that start it, and nothing else starts it: the
  worker's feeder starts it once a fact, after the fact's commit, at
  `<flow>:<entity>@<seq>`, its input `{ entityId, seq, kind }`, the fact's place
  and never its payload ([the store](the-store.md), *A reaction*). It acts only
  on facts committed after the worker first runs it, a renamed one a new
  reaction; facts already stored are acted on by a one-off script outside
  `backend/src` handing them to its `take` (the same section). Its one step
  runs `services/<name>Take.ts`, the placeholder the module's logic replaces,
  which reads what it needs from the fact's place; its steps run for no person,
  so a service they run admits a caller not signed in. Two facts start two flows
  in no order. A held one is resumed by `retry` from the shell, the command
  `journal.signal` given the flow's name and the id `<entity>@<seq>`, or ended
  by `psytogen end`. Its test, `flows/<name>.test.ts`, hands it a fact twice
  through `reactionsOf` and runs the one flow it started.

- The flow worker: `backend/src/wiring/worker/`, a host beside the server and
  the command runner, runs on the journal's module `Journal` every flow a module
  registers in its `registration.ts` (`psytogen add flow` adds each at
  `// psytogen:flows`, given its `deps`; a flow it also names in `standing`
  the worker begins itself, once however many start, for nobody and given `{}`,
  trying again while the database refuses it, a line on stderr each time, or
  has not answered in 30 s, a line then and one once it answers, and
  saying there at each boot that one is held, failed or was ended, that its
  work waits, and, of one that failed or was ended, the command that begins it
  again, [`psytogen migrate <id> --apply --by
  user:<id>`](../commands/migrate.md#a-standing-flow-begun-again);
  a name no flow has is a line of `psytogen check`), the modules listed
  once in the project's one list,
  `backend/src/wiring/worker/registrations.ts` (the add that first gives a
  module facts, a flow or a read model adds its two lines;
  `openStore` hands the store the facts, read models and flows they list, whose
  marks say whose text a stream holds ([the store](the-store.md)); the
  journal imports no module, so a module leaves the worker by its lines there),
  in the server's own process, which hands it whether it has sessions, with auth
  Auth's `callerStatement`, its close and never the server
  itself (`StoreHost`, `mountStore` before it listens, `openStore`, and
  `@psytogen/runtime`'s `mountWorker` once a flow is added), the store opened
  before the server listens and stopped when it closes, on
  `DATABASE_URL`, its name on each step `WORKER` (`server-<pid>` unless
  set, the export `add flow` writes), once it has verified the database is
  the shape `@psytogen/flow`
  requires (else the server closes: the schema bullet);
  a test that injects starts none.
  Each flow's `<name>Start` procedure offers the service that begins it for
  the entity's bare id, `id`, the entity's facts stored under
  `<Entity>:<id>`, at the flow's id `<Module>.<name>:<id>`, the service staging
  the start with the journal's `begin` in its one commit, so the start lands
  with whatever else it writes, by the caller: the module's first flow is
  started through its own start, the record and its flow written
  together, an id whose record is made or whose flow is begun refused
  (`conflict`, `<Module> <id> is taken`, next `create it under another id`),
  whoever holds it, its caller too; a later flow through its own
  `services/<name>Start.ts`, which begins it on a record the module's
  `mayStart` lets its caller start (with auth its owner), answering
  `{ id, started }`, and refuses a caller `mayStart` does not admit
  (`forbidden`, in `START_REFUSED`'s words, `<Module> <id> is not one you
  created`, next `start it on one you created`, an admin too), the same words
  whether or not the record is there, and a caller it admits to any an id no
  record is created under (`not found`, `<Module> <id> is not created`, next
  `create it first`), nothing written, never beginning the
  record's first flow;
  the service's call of `begin` is held to the flow's `Input`
  (`begin<Input>(FLOW, { id }, caller.user?.id)`), so a field added to
  `Input` fails the typecheck in the start's service until its input takes it
  and hands it on; each start asks the engine's `startIdProblem` of its id
  before it stages anything, and `begin` dies on an id it refuses;
  a start of an id already started writes nothing and answers
  `started: false` (`create` refuses it, `conflict`); two starts of one id at
  one moment land one, and the other, run again (the engine's `staleRefused`),
  is answered as one that comes after, `started: false`;
  a flow no registration lists is refused, and is one line of `psytogen check`,
  `flow-unlisted` ([declarations](declarations.md)).

- When a flow fails: a failed run is a `run_failed { worker, error }` fact on
  the flow's journal (Instances reads it `failing`) and one stderr line,
  `flow <id> failed: <error>`;
  the next run waits 1 s, 2 s, 4 s, 8 s (`retryDelay`), and the fifth failed run
  holds the flow, `flow_held` (Instances reads it `held`, needing a person;
  one stderr line in place of that run's `failed` line,
  `flow <id> held after 5 failed runs: <error>; signal retry to resume`) until
  a signal `retry`, listed in the flow's `waits`, resumes it.
  With auth, `add flow`, `add agent-type` and `add corpus` list `retry` answered
  `role:admin`, since a hold waits for an operator and sign-up is open: a user
  holding the role `admin` resumes a hold through `<name>Signal`, which refuses
  the flow's starter and every other signed-in user `FORBIDDEN`, an agent's
  tool whoever it acts for, and a `retry` to a flow that is not held
  `CONFLICT`;
  `pnpm command auth.provision role <email> admin`, run again with the id of
  the account it shows, gives the role to a user who has signed up, the
  session they hold admitted from then; from the shell, a command offering the
  flow's `<name>Signal` (`psytogen add surface <Module>.<command> --binding
  command --offers <name>Signal`) sends it as them, `pnpm command
  <key>.<command> --as <their id> '<signal>'`.
  Without auth `retry` is answered `anyone`, every caller.
  A project changes the answer in the flow's `flow(…)` call.
  A step whose write is stale (a fact landed on the entity since the step read
  it) records `step_conflicted` and runs again at the next sweep, no failed
  run: one stderr line naming the flow and the step and never the entity,
  `flow <id> step <step> conflicted: its write was stale; the step runs again
  at the next sweep`;
  the tenth on one step, and each after it, is a failed run too, so the flow is
  held at its fourteenth.
  A child `started` at an id another entity holds fails `TakenId`, a failed run
  at once.
  A step that does not answer within its deadline fails its run, the same
  delays and the hold at the fifth; the deadline is the step's own `timeout`,
  else the project's `STEP_TIMEOUT` (`backend/src/modules/Journal/limits.ts`,
  which `backend/src/wiring/worker/worker.ts` hands `@psytogen/runtime`, which
  passes it to `runWorker`; `NONE` there removes it); a wait is
  no step and is never timed out.
  Warning: removing it means a step that never returns holds one of the
  worker's slots until the server restarts, and as many such steps as the
  worker has slots (eight by default) freeze every flow, a model call that
  states no `timeout` among them; give the one step that needs longer its own
  `timeout` instead.
  A run by code of another `version` than the one its `flow_started` records
  (the flow's `flow(…)` declares it, `"1"` as `add flow` writes it, a string
  in place, which the map reads and `psytogen diff` prints raised in one line;
  change it with any change to the body that a waiting run would not replay)
  fails `VersionDiffers`, writing nothing, and no worker makes one: a server
  runs the instances of the versions its flows state and leaves one of another
  version as it stands, one stderr line a version once one is due, `flow <id>
  was started at version "<a>" of <flow>, and this worker runs version "<b>"…`.
  So a new version is deployed beside a server still running the old one, which
  is stopped once its instances have ended, or an instance is migrated:
  `psytogen add migration <Module>.<flow> --from <old>` writes the new version's
  entry for the old one in `migrations`, its function and its test ([add
  migration](../commands/add-migration.md); [a project's
  upgrade](project-upgrade.md) takes it step by step), and `psytogen migrate
  <flow id>`, or `<Module>.<flow>` for each open instance of an older version,
  says what will happen and, given `--apply`, closes the instance into its next
  segment at the new version, from the step it stands at
  ([migrate](../commands/migrate.md)); no worker calls it, and what a signal or
  a deadline woke before then runs once it is migrated; a signal is then sent
  to the next segment's id;
  the new body runs no step whose answer is carried. A migration that leaves
  one out runs it again, and so does a second flow on the entity: the generated
  first step records nothing more when the
  entity already holds its first fact and its owner is the flow's starter (for
  any other starter the step is refused `TAKEN` and the flow fails,
  `flow_failed`), as each stage of a corpus's ingestion
  does for a document already past it
  ([the flow at run time](the-flow-at-run-time.md)); an agent type takes
  its `migrations` in its call the same way ([its agent
  types](project-agent-types.md)); `psytogen end <id> --reason <why>` ends an
  instance, waiting or held, for good. Held at once is a run whose code cannot
  honour a
  tool's call (the tool no longer offered, its recorded input refused by the
  tool's schema, or a call marked `approval: true` whose ask is given no
  `request`), `flow_held { reason: "definition" }`, one stderr line naming the
  step, the tool and the reason, until code that honours it runs and a `retry`
  resumes it.
  So is a run whose body made a mistake (a `waitFor` or `guard` of a name not
  listed, a wait of `retry`, a step repeated in one pass, a step's name that is
  not letters alone, two waits open at once, a wait or a guard under Effect's
  own timeout, race or fork, a step interrupted while it ran with the body going
  on: [the flow at run time](the-flow-at-run-time.md)),
  `flow_held { reason: "body" }`, and one whose step used up its
  `attempts`, `flow_held { reason: "step", step }`, each one stderr line,
  `flow <id> held: <error>`, until code that does not run into it runs and a
  `retry` resumes it, the step's attempts afresh;
  a step given `final: true` ends the flow instead, `flow_failed`, its refusal
  the domain's answer (`add flow`'s create says so), and one stderr line,
  `flow <id> failed: <its flow_failed's error>`.
  The server refuses to start with a flow listing no `retry`, or listing it
  answered `flow`.
  A failed run whose `run_failed` cannot be written is counted by the worker in
  memory for its delay alone, run again after a longer delay each time up to
  the ceiling of 100 s and never held
  (`flow <id> failed and its failure could not be recorded: <error>; tried
  again in <n> s`); the journal records no hold, so every reader reads the flow
  as able to run, and a restart of the server clears the count, as another
  signal the flow lists does.
  A sweep that cannot read the journal, the running flows going on, and a store
  that will not open, or any other failure or defect of the worker, which starts
  again after `SWEEP_INTERVAL` while the server keeps serving, are each told in
  the log as `health: the worker: since <when>: <why>`, and once more when it is
  well again ([a project](project.md), its health).

- Following a flow: each flow's `<name>Follow` subscription, beside its
  `<name>Start` and with its access (none for a flow `add flow --start-only`
  wrote), offers the module's service
  `services/<name>Follow.ts`, which asks the module's `mayFollow` of its caller
  and the flow's starter, then reads the flow through the journal's `watchFlow`
  (`backend/src/modules/Journal/follow.ts`), a segment at a time, each with its
  starter (`@psytogen/runtime`'s `followSegments`), and yields the events shaped
  from the instance's facts as they land and, from this server's worker, each
  piece of a model's output as it arrives,
  ending after `flow_completed`, `flow_failed` or `flow_closed` (a
  conversation a `continueAs` closes is followed on into its next segment) or
  when the caller leaves, and cut at `FOLLOW_TIME`, when the page opens it again
  and it goes on after the last event the page had, its input's `lastEventId`
  ([a project's limits](project-limits.md), *What a follow holds*). A follow
  sends every segment of the thread it began on, in order, those of each flow
  that held it before the flow it was handed to among them, each read as its own
  flow's: a segment closed before the follow began, or before it reached
  the holder after it, is read whole from its journal once and sent as a
  follower there from its start was sent it, but for the states its facts
  passed through on the way, its last alone sent. Each segment, read whole or
  followed as it lands, is sent only where the module's `mayFollow` admits the
  follower to the starter that segment's row records, the one rule the follow
  service asks, so a segment recording a starter the rule does
  not admit the follower to is sent nothing, whatever the rule admits of the
  others; a follow begun at a segment's own id is sent nothing before it. A flow
  that hands its thread on and works on itself is not followed past that: a
  follow open on it sends nothing of the flow it handed to until it has ended,
  and one begun later ends with that flow, whatever the first does after. A
  segment's id is `segmentsOf`'s, `@psytogen/flow`'s.
  The events are `FollowEvent`'s, an Effect Schema of `@psytogen/runtime`, each
  naming its flow and each but a piece its fact's `seq`: `started`; `step`
  (`running`, `completed`, `failed`, or `refused`, where the flow's `may`
  refused it, or its budget or a model without a price the ask); `message`, the
  `text` a person answered a wait with, where the flow's registered `waits` name
  that wait's answer other than `flow` or the wait is `message`, the messages
  sent to the flow's party (a delegate's report is never a person's), one an
  erasure took text from with `erased`, `erased <when>`, beside what is left of
  it, and a step whose answer was emptied the same, neither saying whose the
  text was or who erased it; `said`, an agent's
  words (never an agent type's summary, whose step is sent its state alone);
  `progress`, a piece of them; `tool`, a tool's name and whether it ran;
  `state`, the flow's state as the engine reads it (`flowStateOf` of
  `@psytogen/flow`, the engine's lifecycle read for a follower, in its row's
  words, `InstanceState`), sent when it differs from the last, at the `seq` of
  the last fact read: `open`, `running`, `retrying`, `waiting` with its wait's
  name, kind (`signal`, `guard` or `timer`), a guard's reason and the `seq` its
  wait opened at, so a second pause of one name is sent though it reads as the
  first, `failing` (a run failed and the flow will be tried again: its wait
  while one is still open, its name, kind, reason and `seq` as `waiting`'s, the
  chat's form answering it, and no error, worker or count of failures, sent to
  the starter as to an admin), `held` with the signal that resumes it where the
  engine's rule lets the follower send it, else none, `completed` with the
  `ended` word of the result it completed with, `failed`, `ended`, from outside,
  or `closed`, a state that is an end carrying it as `end` (`endedAs` of
  `@psytogen/flow`), so a follower names no state an end; and
  `navigation`, sent for a flow offered the tool `navigate`, an agent type's. No
  event is shaped from a fact's
  kind to say what state the flow is in: the state is read once for each
  batch of facts the journal delivers, so a follow of a long history reads it
  a few times, and each fact landing after, once.
  A follow never sends a fact: no agent's configuration, instructions, cut or
  model, no cost, worker, person's id, tool input or output, error or hold
  reason reaches a follower, and an admin is sent the same events as the
  starter; the full journal is read from the database by `psytogen trace`
  and `psytogen history`. `@psytogen/runtime`'s own test
  holds every event shaped from a fact of every kind to `FollowEvent` with no
  field more.
  It sends them only to a caller the module's rule admits, `mayFollow` in its
  `rule.ts` (with auth, by default the flow's starter, `flow_started.by`, or a
  user holding the role `admin`, `ADMIN` in
  `backend/src/providers/procedures/roles.ts`; without, every caller), asked by
  the follow service of its caller whatever surface offers it, before anything
  is sent, of a flow not yet started at once, as one with no starter, and
  again when its first fact lands for a caller admitted then, who alone waits
  for it; a caller it does not admit is refused `FORBIDDEN` with the module's
  words
  (`FOLLOW_REFUSED`); a stream service is offered by a subscription alone;
  a follower on another server is sent no piece of progress.
  A flow whose registered definition offers the tool `navigate` (an agent
  type's) also yields, after the events of a fact recording a completed call of
  `navigate`, a navigation, read by the pages' module's `navigationOf`,
  `{ type: "navigation", flow, seq, path }`, the path the tool answered and
  that fact's `seq`, to the caller the rule admitted and to no other; a flow
  not offered the tool sends none, whatever its steps record.

- Reading an entity: each module with a flow has `get`, a query taking `{ id }`
  and answering `{ state, seq }`, the entity's state folded from its facts and
  the `seq` of its last fact, and `follow`, a subscription taking
  `{ id, after, lastEventId? }` and yielding `{ seq, kind }`
  for each fact of the module's own
  kinds on the entity after `after` until the caller leaves, each offering
  the module's service of its name (`services/get.ts`, `services/follow.ts`,
  over the module's repository's `load` and `watch`), each with its flows'
  access;
  a page passes its `get`'s `seq` as `after` and reads again on each event.
  Each takes the entity's bare id and reads the facts its module's `entityId`
  stores it under, so a flow's inbox or another module's entity of the same
  bare id is never read or sent.
  Each answers only a caller the module's read rule admits, `mayRead` in its
  `rule.ts`, which every service of the module asks, one rule for every
  surface (with auth, by default the record's owner, the user its first fact
  records as `by`, or one holding the role `ADMIN`; the owner is whoever
  called the service that created it: with auth the first flow's start, called
  in the request, writes the record for its caller and begins its flow in the
  same commit, so the record is theirs when the call answers; a flow's starter
  when a flow's step did, so the person who started a flow through its own
  `<flow>Start` on an id with no record is refused its entity until the flow's
  first step that writes lands, and a conversation with an agent named after
  it makes nobody its owner; without, every caller), asked before
  anything is read, a caller it does not admit refused `FORBIDDEN` in the
  words of the rule's `REFUSED`, the same whether or not the entity exists,
  nothing read or sent; the map draws the builder's access, never this rule.
  A fact of the module's own kinds that its `facts.ts` no longer parses fails
  `get` and every read model's fold, naming its `seq` and kind
  (`FactUnreadable`); in a flow it is the server's error, never the service's
  refusal: the run fails naming them, is retried, and the fifth failure holds
  the flow until a `retry`, so a fixed `facts.ts` and a `retry` carry it on;
  another kind is passed over.

- Entity ids: an entity's facts are stored under `<Entity>:<id>`, the entity's
  name as its module's `entities.ts` declares it (in a generated project, the
  module's name), then `:`, then the bare id the client sends.
  The id is formed in one place, `entityId` in the module's `facts.ts`
  (`Agent`'s too), and every generated read and write of the entity goes
  through it, so a module's code reaches no other module's entity, and two
  modules' entities of one bare id keep two histories.
  The bare id is what the client, a page's path and every procedure's input
  hold (`<name>Start`, `<name>Follow`, `<name>Signal`, `<name>List`, `get`,
  `follow`), what a
  flow's recorded input, a fact's payload `id`, the state's `id` and a
  refusal name, and what a read model hands a client
  from its `state`;
  the stored id is what the facts table's `entity_id`, a step's recorded
  writes and its `reads` (so an eval's history), a stored read model's row key
  and every column relating to an entity, and an error naming a fact hold.
  Nothing parses a stored id back.
  A bare id may be any string its procedure's input accepts, a `:` among them:
  `Order:a:b` is `Order`'s entity `a:b`.
  A flow's id is unchanged, `<Module>.<name>:<id>` with the bare id, so the
  start, the follow, the signal and the read rule find the flow by it.

- Fact versions: a fact is never rewritten.
  It is recorded at its kind's version in the module's `facts.ts` (`versions`,
  naming every kind of its `Fact`: a kind added without its version fails the
  typecheck), in the facts table's `version` column beside the payload, never in
  it: the flow's step gives `versions` on each write it records.
  A write that gives `versions` names every kind it records, else the append
  dies naming the kind, nothing written;
  one that gives none records each fact at 1, as the engine's own facts are.
  A fact of another module's kind is written with that module's `versions`, and
  a test's append gives `versions` as the flow's step does.
  A changed shape bumps its kind's version and adds one upcaster to `upcast`,
  `"<Kind>@<from>"`, reading a fact recorded at `from` as one at `from + 1`;
  `readFact(fact, Fact, { versions, upcast })` reads each fact from its version
  to the current one, in `get`, a flow's step and every read model.
  A version with no upcaster, or above the module's, fails the read
  `FactUnreadable`, naming its `seq`, kind and version.
  The repository's `append` stages its facts with the module's `Fact` as the
  write's `schema`: each is read by it as the store will hold it, at its
  version, before the commit, and one it does not read dies the commit,
  `<run> records a <Kind> on <entity id> that its module's facts do not read:
  <issues>; next: …`, nothing of it landing, so no fact lands that a fold
  cannot read back; a write that gives no `schema` is not read before it lands.
  The module's `facts.test.ts` reads every `*.history.json` under `backend/src`
  and `backend/test` through it, an eval's among them: a shape changed without
  its version, or a version without its upcaster, fails `pnpm test:unit`.
  `psytogen check` reads `versions` and `upcast` there as object literals,
  whatever its reader: a kind's version with no upcaster on the way to it is
  `upcaster-missing` (exit 1), and each older version no committed
  `*.history.json` records is counted under `fact versions unrecorded`, a
  warning.
  `psytogen versions` (the database from `--database`, else `DATABASE_URL` in
  the shell, else the root `.env`, as the server reads it) counts the journal's
  facts of each kind at each version, `unreadable` where the chain cannot read
  one (exit 1): run it after a deploy and before retiring an upcaster.
  An eval's history recorded at an older version is replayed through the
  upcasters, a missing one failing its case `FactUnreadable`.
  The column's default is 1.

- Where a flow is started from: an agent type's, the answer's and the bench's
  `<name>Start` take an optional `from`, `{ page, entity? }`, recorded on the
  flow's first fact beside its input, never in it, each part at most its bound
  in the journal's `limits.ts` (`FROM_PAGE`, `FROM_ENTITY`: the start's service
  decodes it through `backend/src/modules/Journal/from.ts`'s `startedFrom`,
  counted in code points, each bound stated in the input's JSON Schema, and
  refuses one past its bound `BAD_REQUEST`, nothing written;
  [limits](project-limits.md)); anything else the caller puts beside them, a
  list of tools among it, is dropped by the decode and never recorded, since a
  page's tools are read on the server from its declaration; a plain flow's
  start takes no `from`, a chat page's dropped by the decode;
  the flow's body reads it as `FlowContext`'s `from`, and `fromLine(from)` is
  one line for a prompt naming the page and the entity.
  The engine lists, for an instance whose first fact records
  `from.tools`, only the offered tools those name, then `describe`, fixed for
  the instance; no generated start records any.
  A start's service may narrow them on the server by giving `begin` a `cut`,
  `begin(flow, input, by, { cut })`, recorded as `flow_started.cut` and never
  taken from the client: an `ask` then offers only the tools the cut names too
  (`[]`, none).
  A start of a flow whose entry in the journal's `FLOWS`
  (`backend/src/modules/Journal/limits.ts`) states `MOST_A_DAY` is counted
  where the server's store writes it (`@psytogen/runtime`'s `capped`, which the
  worker sets as the server's store; the day's count is `capStarts`), whatever
  offers it, the flow's start or any other request's
  service, and whether or not a request marked the run: the flows of that name
  its user started from outside a flow in the last day are counted in
  `instances` by the database's clock (an id ending `#1` counted, a later
  segment and a flow a step started left out), and
  at `MOST_A_DAY` the start is refused `TOO_MANY_REQUESTS`, nothing written; a
  start of an id already started writes nothing, so no cap counts it, and is
  answered `started: false`; a start with no user, or on a
  store with no database (a test's memory store), is counted by no day.
  An agent type's entry states one as generated, and so does each of a corpus's
  three flows'; `add flow` writes no entry for a plain flow, which one written
  by hand gives a day's cap
  ([limits](project-limits.md)). What the worker's steps and a command
  write goes through stores of their own and is never counted.
  The count, the append and the count again are one transaction under a lock
  of that user's starts of that flow (a transaction-level advisory lock,
  `STARTS_LOCK` and the hash of the flow's name and the user's id), so the
  starts one user sends at once are counted one after another and never pass
  the cap, whatever the pool's width; another user's starts, and the same
  user's of another flow, do not wait; a start holds one of the pool's
  connections while it waits for the lock. Only the count decides: a later
  segment or a child written through the same store, which the count leaves
  out, is never refused for a user at the cap. The cap holds at Postgres's
  default isolation, read committed: where a database's default is
  `repeatable read`, starts sent at once pass it, and where it is
  `serializable` they are answered an error. A start is two
  counts, a lock and the append; a start of a flow with no `MOST_A_DAY`
  (a plain flow's, or a cap written `NONE`) takes no lock and counts nothing.

- A caller who is not signed in: a start or a signal with no user (every one
  of a project without auth) is counted by the address its request came from,
  where the server's store writes it, whatever surface offered it: past
  `ADDRESS_STARTS` starts or `ADDRESS_SIGNALS` signals in one `ADDRESS_WINDOW`
  it is refused (`TooManyRequests`, which a typed call answers
  `TOO_MANY_REQUESTS`, a route 429), nothing written, told the seconds left,
  the cap's line in the server's log (`@psytogen/runtime`'s count). The address
  is the run's caller's: a request's caller (`trpc`, `http`, `mcp`, `page`)
  requires one and no other caller has one, so a step's, an agent's tool's or a
  command's start or signal is never counted.
  `backend/src/providers/offers/offers.ts`'s `callingOf` makes a request's
  caller: a typed call, a flow's start and its signal among
  them, from the call's `ctx.ip`, which `createContext` reads from
  `request.ip` through `@psytogen/flow`'s `ipOf`
  (`backend/src/providers/procedures/trpc.ts`), a route and the MCP endpoint
  from the request the same way; a request whose connection closed before its
  address was read is refused. `ipOf` gives the engine's `Address`, which a
  caller takes and text does not. The count is in the server's memory alone;
  what it holds and what it cannot, behind a proxy among it:
  [limits](project-limits.md). A test that sends
  calls with no session through a capped store states its own caps
  (`useAddressCaps`, `@psytogen/runtime`'s), as the server's `address.test.ts`
  does, and gives its caller an address through `ipOf`
  (`backend/test/callers.ts`'s `TEST_ADDRESS`, `ipOf({ ip: "192.0.2.1" })`).

- Listing a person's flows: with auth, each flow's `<name>List`, a query
  beside its `<name>Start` and with its access (none for a flow
  `add flow --start-only` wrote), offers the module's service
  `services/<name>List.ts`, taking `{ before?, limit? }` and answering
  `{ items, next? }`: the flows of `<Module>.<name>` the caller started that
  a follow of their id sends them, each
  `{ id, state, segmentStartedAt, last? }`, a conversation once at its current
  segment, newest first by when that segment started (a conversation that
  continued rises to the top), `last` its last words, `{ from: "person" |
  "agent", text, erased? }`, the last a follow sends of its current segment,
  else of the
  segment before when that one names the same starter (a segment just begun
  holds none), never a summary, a tool or a piece, at most two journals read an
  item (`lastSaidIn` of `@psytogen/runtime`, over `conversationOf`, the chat
  page's fold), absent where the flow said nothing; `next` the `before` of the
  page after, given when the rows read fill the page, so a page may hold fewer
  items than `limit` and still name one. It
  reads the rows through the journal's `startsBy`
  (`Journal/registry.ts`, over the store's `instances`, which the index
  `instances_by` serves), handing it its caller, whose party id it reads,
  never an input's, so a caller lists their own alone, and the module's
  `mayFollow`: a list answers nothing its follow refuses, so of the rows it
  answers only a thread begun at the flow's id on an entity,
  `<Module>.<name>:<id>`, the id a follow takes, whose recorded starter
  `mayFollow` admits the caller to, as the follow asks of each segment. An
  agent run at its party id, `agent:<id>`, is no item of its runner's list:
  its words are to every sender, and a follow of that id sends nothing; the
  store's `instances` reads no such row, so no `next` names one and naming it
  as `before` answers none; a project that narrows who may follow below who
  may list narrows the list.
  Before anything is read it asks the
  module's `mayList` (`rule.ts`, `rule(signedIn)`), so a caller not signed in
  is refused `UNAUTHORIZED` by the query and `LIST_REFUSED` by the service on
  a surface that lets them through, and the map draws the service admitting
  both rules' words, `starter or role:admin` as written.

- Answering a flow's wait: each flow's `<name>Signal`, a mutation beside its
  `<name>Start` (none for a flow `add flow --start-only` wrote, whose waits
  the command `journal.signal` answers from the shell, `pnpm command
  journal.signal '{"flow":…,"id":…,"name":…,"payload":…}'`), offers the
  module's service `<name>Signal`
  (`services/<name>Signal.ts`), which runs the journal's service `signal`
  (`backend/src/modules/Journal/services/signal.ts`) for the flow, its
  repository functions `holding` and `send` in `Journal/registry.ts`;
  it takes
  `{ id, name, payload, key? }` and stages the signal `name` on the inbox of the
  flow `<Module>.<name>:<id>`, or of the flow now holding its thread
  (`holderOf`), in the run's one commit, answering `{ id }`, the flow it went
  to; any surface may offer the service as it offers any, and a service may
  run it beside writes of its own, the signal landing with them or not at all;
  each `waitFor(name)` takes the next signal of its name the flow has not
  taken, even one sent before the wait opened, so one flow looping on one
  listed name is a conversation;
  a `guard(name, …)`'s pause and a `waitFor(name, { fresh: true })` take only a
  signal recorded after they opened, so a second click on an earlier pause
  answers neither: a wait for a person's approval is one of the two, never a
  plain `waitFor`;
  the worker resumes it.
  A `waitFor(name, { or, within })` takes too the next signal of each listed
  `or` name, answering `{ took, payload, from }`, or `{ timedOut: true }` at
  its deadline.
  A signal no wait takes stays in the inbox, refused.
  A conversation that closes (`continueAs`) keeps one inbox for all its
  segments, so its next segment takes what it has not taken.
  Sent again with its `key` (a caller's retry), a signal is recorded once and
  answered `{ id }` as the first was, the key found on its `message_received`,
  in any segment of the thread; two sent at once under one key are
  one signal, each answered (an offer runs a commit that went stale on a flow's
  inbox again, the engine's `staleRefused`);
  the key on another signal is refused `invalid`, naming it; a key, an id or a
  payload holding U+0000 or an unpaired surrogate, which the journal cannot
  store, is refused `invalid` before the service runs, as every service's input
  is, and an empty key before anything is read.
  A flow that has completed or failed takes no signal (`conflict`, naming its
  end).
  A signal whose payload and key weigh more than `MAX_SIGNAL_BYTES` together
  (as the UTF-8 bytes of their JSON; set in
  `backend/src/modules/Journal/limits.ts`) is refused `invalid`, 400 on a typed
  call, naming both numbers, before anything is read, and so is a payload
  nested too deeply to be written as JSON; where it is `NONE` there no signal
  is refused for its weight, and the server's limit on a request's body,
  1 MiB, bounds one. A test sets a bound of its own with `@psytogen/runtime`'s
  `useSignalBytes`.
  A `retry` to a flow that is not held is refused `conflict`, nothing
  recorded, since no run would take it; one sent again with its `key` after
  the flow resumed is refused `conflict` too, the first having been taken.
  What a flow sends another (a child's report, a child's end)
  and what a test sends through the engine are not bounded; how many signals
  a caller sends is not bounded here.

- Who may answer a wait: a flow lists each wait a signal may answer, a
  `waitFor(name)` or a `guard(name, …)`, in
  `flow(NAME, body, { waits: { <name>: { answer, payload } } })` (a timer is
  never listed);
  a `waitFor` or `guard` of a name not listed holds the flow (`flow_held`,
  naming it).
  The waits' rule is the journal's `signal` service's, asked of the caller
  every offer builds, so it holds on whatever surface offers a flow's signal:
  it refuses a name the flow does not list (`invalid`) and a caller the answer
  does not admit (`forbidden`, 403 on a typed call): `starter`, the user who
  started the flow, its `flow_started.by`, the party id `user:<id>`
  `<name>Start`'s service records (`partyOf`);
  `role:<name>`;
  `signed-in`, any signed-in caller (nobody signed in is refused `forbidden`
  too; a route or an MCP tool offering the signal refuses a caller with no
  session at its own gate, 401, before the service runs);
  `anyone`, every caller, one with no session among them;
  `flow`, no caller: a child flow's `reportTo(definition, parent, name,
  payload)` answers it, or a parent's to a child its step started, or, for a
  wait given `from`, that child's end, which the engine tells its
  parent; the service refuses it to every caller (`invalid`).
  An agent's tool is refused whatever the answer, before anything is read
  (`forbidden`, `a wait is answered by a person or a flow's step, never by an
  agent's tool`), so a signal service offered as an agent's tool never answers
  the conversation's starter's waits.
  A server without auth refuses to start with a flow listing a wait answered
  otherwise than `anyone` or `flow`.
  The body reads its starter as `FlowContext`'s `by`.
  Who may start a flow is its start's builder and the service it offers: every
  start is a service's, offered as any service is (`serve`, its refusal
  answered by its kind with the `Refusal`), the service staging the flow's
  start with `begin` and the server's store counting it where it is written; a
  plain flow's start admits as the module's `rule.ts` says (`create`'s
  `mayCreate`, its id first come, first served, or the later flow's service's
  `mayStart`), and a check of the project's own is written in the rule or the
  service, where every surface offering it holds it.

- Waits on the map: the map reads a flow's waits from its `flow(…)` call, and
  its module's `flows.ts` declares the flow alone,
  `defineFlow({ name, module })`.
  `psytogen check` reports a `waitFor(name)` or `guard(name, …)` in the flow's
  body whose name its `flow(…)` does not list (`wait-unlisted`, at the flow's
  file) or that opens the reserved `retry`, listed or not (`wait-reserved`, at
  the flow's file: a signal `retry` resumes a held flow), and, in a project
  without sessions (no builder, hook or guard the map reads as needing one), a
  wait answered otherwise than `anyone` or `flow` (`wait-unanswerable`, at the
  module's `flows.ts`);
  the map lists each flow's waits in its cell, each with its payload's schema as
  written, read, or unchecked where it could
  not read them.
  It reads the rest of a flow from its code too: its asks (`askUntil`),
  the tools its `offer` gives (one marked `approval: true` drawn `(approval)`),
  the flows it starts and the models its `routed` names;
  a flow that asks a model is drawn as an agent type.

- Stages: a flow that serves one entity decides its next stage from the entity's
  own facts: a step runs a service of the module (`inStep`, as the generated
  first step runs `make`), which reads the entity's state through the
  module's repository (`load`, folded by `apply` from `initial`) and the next
  stage from `State` by a typed rule, a predicate the module exports beside
  `decide`.
  Each `step` is named by the stage it carries out, so the journal and
  Instances read the stages by name;
  a stage that is a person's is a listed wait;
  the stage's facts are recorded through `decide`, staged by the repository's
  `append` fenced at the last `seq` read and recorded with the step's own fact.
  The rules are code, so a changed rule is a new `version`, and a run started
  under the old rules keeps them (another version's code never runs it);
  a flow that wants the latest rules at each decision reads them in a step, as
  its own choice.
