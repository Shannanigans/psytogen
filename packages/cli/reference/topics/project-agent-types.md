# A project's agent types

A generated project's agent types; its briefing keeps a short bullet and
points here.

- Agent types: an agent's behaviour is code, written by
  `psytogen add agent-type <Module>.<name> [--model <name>]` into
  `backend/src/modules/<Module>/flows/<name>.ts`: one call of
  `@psytogen/runtime`'s `agentType`, stating what the project owns (its tools,
  its models and rates, its caps, `turns`, the model calls one message may take,
  who answers each wait, and the agents and pages it reads); the loop is the
  package's, taken by version: one flow looping on the messages sent to its
  party until `end`, asking a model for the agent it was started for,
  `priced(offer(flow(NAME, body, { version, input, waits, may }), tools), {
  rates, budget: BUDGET })`, its version and `AgentTypeInput` the package's. The
  call is refused when it is made, naming the fix, for a `turns`
  that is no whole number of at least 1, for a `delegate` among its tools
  not marked `approval: true`, and for a `TURNS`, a `BUDGET`, a
  `SUMMARY_BUDGET` or an `OUTPUT_TOKENS` outside the engine's own rule, so
  none waits for the ask that would have met it. The loop's rules are tested
  in the package; the project's tests hold what its call states: its tools
  with the starter's and the agent's access, its caps and its start.
  For whom its agents act is the call's `actsFor`, written `"sender"`, the
  one place it is stated, which the map draws on the agent type's card (`acts
  for`) and `psytogen diff` shows changed. `"sender"`: each tool's call runs
  for the conversation's starter, the person whose messages alone it takes;
  the caller names the agent beside them, whose own half of the
  call's allowance is the tools its configuration grants (the
  conversation's `cut`), and no rule reads its role. `"itself"`: each
  tool's call runs for the agent alone, `{ agent: { id, acts: "itself",
  role } }`, no person, whoever's message it answers, under the role its
  configuration holds (the agents' `configure`: an admin's grant, or the
  giver's own role), read when
  the tool runs, as a person's is; a rule admits it by `anyone`, by
  `hasRole` of that role and by `agents`, never by `signedIn`, `isOwner`,
  `isStarter` or `isListed`, which name persons. The project chooses
  either: Psytogen forbids neither, and an agent acting for itself may carry
  what one person told it into its answer to another. A message a tool
  sends is from the agent, `agent:<id>`, whomever it acts for; a flow it
  begins runs for whom it acts for, `by` the starter's party or
  `agent:<id>`; a delegate is a conversation of the same agent type, acting for
  the same starter, or for itself under its own configuration's role. A
  write names both through the conversation: the tool's step lists the
  entities it wrote, and `flow_started` its `by`, its `input.agent` and its
  version, which says which value it runs under (below). Its steps
  (`talk`, `configure`, a page's) run for the starter whatever it states.
  Its `<name>Start` offers the service `services/<name>Start.ts`, which takes
  `{ agent, from? }`, makes the conversation's id, a random UUID, never the
  caller's, answered as `{ id }`, records `{ id, agent }` whole as
  `flow_started.input`, and gives the agent's configured tools and `access` as
  its `cut` (`agentTypeCut`; the agents' service `talk`, which refuses a caller
  the agent's `callers` do not hold, reads the tools), in the service's one
  commit (`talk` takes `{ id }`, reads the agent through Agent's repository's
  `load` and is offered by no surface; refusing `FORBIDDEN`, in `TALK_REFUSED`'s
  words, `the agent <id> does not answer you`, next `ask an admin to add you, or
  a role you hold, to the agent's callers`, an address matched exactly, a caller
  with no session holding none); the start drops a starter or a cut the client
  sends, `from` is the journal's `startedFrom`, and an id already started is
  refused, writing nothing; an agent type needs no entity, and in a module with
  one a `from` naming an entity is the record the conversation is about, the
  start asking the module's `mayRead` of it first and refusing in `rule.ts`'s
  `REFUSED` words, nothing recorded, whether or not it exists;
  its `<name>Send` offers `services/<name>Send.ts`, which takes `{ id, payload
  }`, the payload a `message`, and stages it to the conversation's party,
  `flow:<Module>.<name>:<id>`, for its starter alone (`mayMessage`,
  `rule(isStarter)` in the module's `rule.ts`), since another's message the loop
  passes over yet counts toward `TURNS`; it refuses an id no start takes
  (`BAD_REQUEST`), and every other caller `FORBIDDEN` in the same words whether
  or not the conversation is there. As `<name>Signal` refuses a signal, it
  refuses, before anything is staged, a message weighing more than
  `MAX_SIGNAL_BYTES` (`weightProblem`, `invalid`) and, the caller the starter,
  one to a conversation that has ended (`endOf`, `ENDED_REFUSED`, `conflict`).
  Its payload is `AgentTypeMessage`, which takes `files`; last before it stages,
  `filesProblem` refuses one naming any in a project that keeps none, in the
  words `a message sent here is its text alone, never files` (`invalid`), and
  where `add files` ran, `Files.held` refuses a file that is not the caller's
  own, the agents' `send` alike ([asks, tools and
  cost](asks-tools-and-cost.md#a-persons-files)). The chat page sends `message`
  by it and every other wait by `<name>Signal`, which takes no `message`;
  Who it answers is asked once, as the flow's `may`: the agents' `talk` for
  the starter on the agent's current record, which the engine asks inside
  every step of the conversation before the step runs live, never for one the
  journal answers. A starter its `callers` no longer hold, or an agent retired
  or never configured, is refused at the next step, whichever it is (the
  first, `configure`; a message's page or ask; an ask or a tool's run run
  again after a failed run or an admin's `retry` of the held conversation; a
  granted call's run; the delegation's; the `summary`): the step
  records the refusal as its answer and the conversation ends
  `{ ended: "refused" }`, no model asked, no tool run, no delegate started,
  nothing priced, reported or closed into a next segment. The role `talk`
  read is recorded on the step's record where it differs from the last
  recorded, and an agent type's eval is asked as the role recorded nearest its
  cut. Its first step, `configure`, reads the configuration once, names
  `Agent:<id>` in its `reads` and keeps it for the conversation's life, asking
  the agent's standing (`standingOf`) with the project's models: one naming a
  model the models do not hold fails the flow, naming it, but for a
  delegate's task (below).
  A model taken out of the project's while a conversation names it: the
  conversation keeps the name it was configured with, so its next ask fails, and
  the fifth failed run holds it, `ask turn-2-1: the rule chose fast, which is
  not among its models (default)`. A `retry` alone fails the same way, though
  the agent has since been configured with another. Two ways on:
  - keep the name in `names.ts` and `models.ts`, bound to another model, and
    resume what is held (`psytogen resume <Module>.<name>`): each conversation
    goes on where it stood, the message that failed answered;
  - or configure the agent with a model the project holds, then have the
    conversation, held or waiting, read its configuration again:

    ```text
    pnpm psytogen migrate Order.triage:<id> --before configure --apply
    ```

    It goes on under the same id, as its thread's next segment, on the new
    model, and carries nothing: its messages before are not read again, the one
    that failed among them, which its sender sends again, and the agent knows
    of them only what its `memory` kept.

  Each ask is given the persona and responsibilities as its instructions and
  routed to the configured model, the reason recorded `configured by
  Agent:<id> at seq <n>`, by its name in the project's models,
  `backend/src/providers/models/models.ts`, which every agent type and corpus
  imports (`on(google, DEFAULT_MODEL)` under `default`,
  and under each name an agent type's `--model` inserted; a test binds a
  scripted model under `TEST_MODEL`; a name may fall back to others in order,
  `fallback(…)`, [asks, tools and cost](asks-tools-and-cost.md),
  *A model's fallback*); the names stand apart in `names.ts`, which
  the agents' `configure` checks a configuration against from the first agent
  type on. A name is bound by `on(<adapter>, "<model id>")`, the adapter one of
  the port `ports/model.ts`: `google` and `xai` (`DEFAULT_XAI_MODEL`,
  `grok-4.3`, is xAI's default), or the project's own ([add
  adapter](../commands/add-adapter.md)). Each names its key, an env export, and
  `keyed`, in `keys.ts`, holds every one to one rule, read at each call: where
  the key is set, its provider answers; where it is not, only under
  `NODE_ENV=development`, which the server's `pnpm dev` sets, the development
  model (`@psytogen/model`'s `developmentModel()`: deterministic, no network
  call, usage 0, every answer opening `[development model: not a real model,
  it calls no tool and costs nothing]` and repeating the person's last
  message) and the corpus's development embedder, said once a process on
  stderr for each key (`models: GOOGLE_GENERATIVE_AI_API_KEY is not set, so
  under NODE_ENV=development …`); under any other `NODE_ENV`, unset,
  `production` (`pnpm start`), `test` (Vitest's) or another word, or a key of
  spaces, the call throws `GOOGLE_GENERATIVE_AI_API_KEY is not set. Set it in
  .env …`,
  naming with it every other unset value that has a development value, never
  an answer of the development ones; a key outside visible
  ASCII is refused at the start, `models: GOOGLE_GENERATIVE_AI_API_KEY is
  refused: …`, and a call fails before any request. A key is asked for only
  while a name, or the embedder, is bound to its adapter, so one bound to no
  name of Google's needs no Google key, and `psytogen plan` lists the keys the
  bound adapters lack and no other.
  The server asks the rule at its start (`announceModels()`, after
  `loadEnv()`, so a key in `.env` counts) and so refuses to start; a command,
  a test or an eval meets a missing key at its first call of a model or the
  embedder. `backend/src/providers/models/models.test.ts`
  holds each case. A conversation run on the development model records
  `answered: "development"` on each ask's cost, at 0 credits; an eval's history
  holding such an answer is refused by `realHistory`, naming each step, so an
  eval is never compared with, or accepted from, the development model's
  words.
  A bound model's `id` is the answering one's, so an ask that is not routed
  records `development` as its model when the development model answers.
  The models' own bindings are held to `@psytogen/flow`'s model contract
  ([asks, tools and cost](asks-tools-and-cost.md)) by
  `pnpm --filter ./backend test:live`, the back end's script
  `vitest run --config ../vitest.live.config.ts`, written with the models:
  `backend/test/live/models.test.ts` runs `modelContract` on each name of
  `MODELS`, one test a name, so a fallback's models, each a name there, are
  run too; `Models.model.<adapter>.test.ts` runs an adapter through its port's
  contract, on the cheap model it names, where it is bound; and, with a corpus,
  `backend/test/live/Models.embedding.test.ts`
  runs `embeddingContract` on the project's `EMBEDDER`
  ([its retrieval](project-retrieval.md)); each test is a line naming the
  model and its verdict (a model that falls back, `default, which falls back
  to steady, passes the model contract`), a failure listing the contract's
  failed cases. The root's `vitest.live.config.ts` sets `NODE_ENV=test`,
  reads `.env` and asks `announceModels()` before it collects a file, so with
  no key it writes `GOOGLE_GENERATIVE_AI_API_KEY is not set. Set it in .env
  (.env.example names it).` and exits 1, calling nothing.
  It calls the provider, so no gate runs it: run it when a binding changes.
  Each MCP server's tool a gateway calls is held there too, by
  `backend/test/live/<Module>.<service>.test.ts`, its server's listing against
  the service's description and input
  ([add gateway](../commands/add-gateway.md)).
  An adapter's model with no `stream` is called, and its whole text given at
  once.
  A `message` sent from a page carries it, `{ text, from: { page, entity? } }`
  (an agent type's chat page sends its path's pattern, `urls.<name>(":id")`,
  alone, its `:id` the conversation's own id): the step `page-<turn>` tells the
  model, in a `user` message before the
  person's own, where they are and which of its tools that page declares (the
  package's `PAGE`: the page by its path's pattern, the record by the entity
  the page reads, the id quoted as JSON; the call's `words` may replace it),
  and records what
  it told, so a resume and a replay show the same words. The page's
  tools are the declared page's, read on the server from
  `backend/src/providers/pages/declared.ts` (`deps.pages`, every page the
  project declares by its path's pattern, its client's url of its name in
  `urls.ts`), cut by the agent's configured tools; a page no declaration
  names is said to be none, with no tool; nothing the client sends beside the
  page is read. A message naming no page is told nothing more. The
  instructions and the tools an ask is
  given are the same whatever the page. A close hands each told message on
  with the message it was told before, marked `told`, and counts only the
  conversation's own messages against `RECENT`, so a conversation from pages
  hands on as many of them as one from none.
  A call of one of the agent type's tools that the page of the turn's message
  does not declare is refused before it runs, in the ask's own step
  (`askUntil`'s `refuse`): recorded `tool_refused { name, reason, next }` with
  `OFF_PAGE`'s words, the package's, which the call's `words` may replace (the
  tool does not belong on that page, named where the project declares it; the
  pages that declare the tool, or that none does; tell the person, and ask them
  to go there), and the next ask is shown them; nothing of the tool runs and
  nobody is asked to approve a refused `delegate`. The tools offered are the
  same on every page, the agent's cut. A page no declaration names declares no
  tool, and a tool no page declares is refused on every page; a message naming
  no page, and a delegate's task, are refused nothing: the cut alone bounds
  them. The page is the one the client sent with the message, so the rule
  keeps the agent to where an honest client says the person is; it is no
  security boundary. A client that names another page reaches that page's
  tools, a page its person may not open among them (the server holds no
  page's access), and one that names no page reaches every tool of the
  cut, one no page declares among them; never a tool outside the cut, and
  each tool still reads only what its rule admits the starter to. A tool
  is kept from a person by leaving it out of the agent's configured tools,
  or by its own rule; never by the pages that declare it.
  Its tools are `<name>.tools.ts`'s `TOOLS`, none of its module's as written:
  a service, of the module or any other, the module's `get` among them, is
  offered by one line at `// psytogen:tools` (`psytogen add surface
  <Module>.<name> --binding agent --flow <Module>.<agent type>`), the
  tool named as its service (a flow's signal service among them, which an
  agent's tool calls refused, forbidden: a wait is answered by a person or a
  flow's step), the line `agentTool(<svc>, roleOf, { approval: true })`
  (unmarked for the module's `get` as `add flow` writes it, a read, run at
  once), run for the person who started the conversation, their role read
  by Auth's `roleOf` when it runs, one the service's rule does not admit
  answered unavailable with the service's reason, nothing read; and
  `delegate`, marked `approval: true`, the agents' tool
  (`backend/src/modules/Agent/delegate.ts`, one file however many agent types
  offer it). A call of a marked tool, or of a tool
  refused because the agent may not make it, is asked for with the tool `access`
  alone (`AGENT_TYPE_ACCESS`, in every start's cut by `agentTypeCut`; a start
  whose cut leaves it out fails at its first step, naming `agentTypeCut`): `{
  name, input, why, notify? }`, `why` the agent's own words, shown to whoever
  answers as such, and `notify` whom to notify among those who may make it:
  a person as `user:<id>`, each holder of a role the rule names as
  `role:<name>` (read by Auth's `holdersOf`), or all of them as `all`, at most
  50 people, the agent told how many were notified, never who; a marked tool
  chosen directly is refused in words saying to call `access` with its name and
  input (`REQUESTS.direct`). Its run step opens a request whose rule, who may
  answer, is the agent type's `approvers` as `user:<id>` and `role:<name>`
  addresses, and answers `tool_requested`, the conversation going on; with
  nobody named nobody is notified, and the agent is told whether the person it
  acts for may answer, by their id, so it can name them. An `access` for a call
  still open names more people to notify on the same request; one naming nobody
  new, or a person or role the rule does not admit (each one's role read by the
  agent type's `roleOf`), is refused, the words naming whom it may name. A tool
  the tools file's `ESCALATION` names, `{ <tool>: [<rung>, …] }`, each rung
  `role:<name>` or `user:<id>` (`agentType` refusing a path for a tool it does
  not offer, or of no rung), notifies its path instead: `access` naming
  `notify` is refused; the request opens notifying its first rung, and
  `access` again for the open call with `escalate: true`, its `why` saying
  why, notifies the next, one rung at a time, moved by the agent alone and
  never by time; an `escalate` after another `access` for the same call in
  one reply of the model is refused (`REQUESTS.once`), so a request moves
  one rung a reply. The open and each move notify the first rung, in order,
  holding someone the rule admits who is not yet notified, passing over a rung
  of no one, so no rung is told while one before it holds someone untold, and
  someone who later joins a rung passed over is told at the next move; what
  is reached is read from the people the request's `request_notified` facts
  name, as the engine folds them, nothing else stored. A move past the last
  rung is refused, and so is `escalate` for a tool with no path; a path naming
  a rung that is neither a person nor a role the rule admits refuses every
  `access` for its tool in words. The map draws each offer's path,
  `escalation`, and `diff` shows a rung move. The map draws the bound once,
  on the agent type's `request` wait,
  `notifies` (the engine's `MOST_REQUEST_PEOPLE`, restated by the mapper and
  held to it by the run time's test), and `diff` shows it move; the page draws
  who may answer each tool on its card on the map, in Agents' Offered and in an
  agent type's Offers on Flows ([view](../commands/view.md)). The agent type's
  `approvers` are `approversFrom(RULES, ROLES)`: the tools file's `RULES` names,
  by its tool's name, the rule its service asks (the module's `get` its
  `mayRead`; each service `add surface --binding agent` offers the one rule of a
  module's `rule.ts` it asks, a role service's `holds<Role>`),
  and a call of it is answered by each role of `roles.ts` whose holder that
  rule admits both with no record and with another's. A rule admitting a
  record's owner, starter or listed caller admits the person the agent acts
  for too, asked as the owner of a record of theirs, since a request names no
  record: `mayRead` gives `[user:<id>, role:admin]`. The tool's own rule,
  asked again under the granter when the granted call runs, with the real
  record, refuses one who does not own it, nothing read. A rule admitting
  neither a role nor that person so (a role and the record together, or a rule
  that throws or answers other than `true`) refuses the request
  (`UNASKABLE`), nobody asked; a tool `RULES` does not name, or whose rule
  admits a signed-in person holding no role, is answered by the person the
  agent acts for alone; an agent acting for itself is answered by the roles
  alone, and with none asks nobody (`REQUESTS.nobody`).
  The map draws who may answer on the agent type, its `approvers`, for each tool
  it offers but `access`, in the same words: from what the offered service
  admits ([access](access.md)) where `RULES` names the tool, else `the person it
  acts for` (`no one` for an agent acting for itself); `owner`, `starter` or
  `listed callers` that person, each `role:<r>` its holders, joined `or`;
  `anyone` or `signed-in` that person alone; none `no one`; a rule not read
  `custom rule`, who may answer not read (`approversWords`, held to
  `approversFrom` over every word of a rule by the run time's test). `psytogen
  diff` shows it move with the service's access; `check` names a `RULES` key
  the agent type does not offer, and a service it offers whose rule admits a
  role that `RULES` does not name, `rule-unmatched`, and a path of a tool it
  does not offer or of no rung, and each rung of a path that a request for its
  tool cannot notify by who may answer it, or that is neither `user:<id>` nor
  `role:<name>`, `rung-unreachable`
  ([declarations](declarations.md)).
  The loop waits `message`, `end` or `request`, an always-on agent `renew` too
  (below), which the map draws on every agent type; a `request` wake reads that
  request's own facts, a grant running the call once under the granter
  (`request-<turn>/run`), a decline noted with its reason
  (`NOTES.declined`), a withdrawal as one with none, anything else
  nothing; each wake takes one of `TURNS`; each turn tells the model what is
  open (`REQUESTS.open`), and a call equal to one still open or granted for
  the same person that names nobody new is refused at its call
  (`REQUESTS.again`). A request is answered by
  Auth's `answer`, over `Journal/inbox.ts`'s `answer`, by anyone its rule names,
  by id or by their session's role: refused alike where it is not there or names
  neither them nor their role, and where the agent type's `approvers`, asked
  again, no longer name them; else
  `answerRequest`. Who may answer is the rule the request copied when it
  opened; whether the granted call runs is the tool's own rule at its run,
  under the granter's role then. What waits for a person is Auth's
  `waiting`: every request whose rule names their id or their session's
  role, notified or not, newest first by the cursor `next`, with its call,
  the agent's words, for whom, the flow that asked, since when and whether
  it notified them, and the count, read by the engine's `waitingFor` and
  `waitingCount` under the session's id and role alone, an agent's tool
  refused, a cursor naming a request whose rule names neither answering no
  page; the inbox holds the notification, with what came of it (the engine's
  `REQUEST_SAID` of the state `requestOf` folds, who answered or withdrew it
  and their reason) to a person it notified whom its rule names now.
  The four are services of Auth, each asking `mayReadInbox` and refusing
  `FORBIDDEN` otherwise, each offered by a procedure of its name, and no input
  names a party. `inbox` answers the
  caller's own, its newest 50 messages newest last, each `{ seq, name, from,
  payload }`, a request's notification `{ request }` among them, with
  `outcome { said, by, reason }`, and one an erasure took text from with
  `erased`, `erased <when>`, said in its place by the panel, `This message was
  erased on <day>.`, the day in the reader's locale, and `readUpTo` and
  `unread`, the record of an erasure not counted;
  `markRead({ upTo })` moves the caller's mark, a number past the newest
  `BAD_REQUEST`; `waiting({ before? })`, a query, answers 20 a page after the
  request `before` names, each `{ request, flow, call, for, why, since,
  notified }`, with `next`, the last row's request where more wait, else null,
  and `count { count, more }` to 1000 (`waitingCount`), `FORBIDDEN` to a
  caller acting through an agent's tool; and `answer({ request, granted,
  reason? })` refuses `NOT_FOUND` alike where the request is not there or
  names neither them nor their role, `FORBIDDEN` where the agent type's
  approvers no longer name them or an agent's tool asks, `BAD_REQUEST` a
  reason weighing more than `MAX_SIGNAL_BYTES`, and `CONFLICT` once answered.
  `delegate` granted starts a child of the agent type for a delegate the
  configuration names whose `callers` hold the starter (`talk`, run for
  them in the step `delegate-<turn>`; else nothing starts and the model is
  told the delegate is unavailable), with the tools `talk` answered as its
  cut and the task in its input, `task`, which alone makes it a delegate; whom
  its end is told is the engine's `flow_started.parent`. A delegate the
  configuration does not name, or the agent itself, is refused at its call,
  nobody asked (`NOTES.unnamed`). A start records no caps, so the worker runs
  a delegate with the module's `deps` and under the project's entry. A
  delegate's own task, asked in the step `task`, asks for a held call the same
  way and waits for the answer within `REPLY_WITHIN`; it hands no task on (a
  `delegate` refused at its call, `REQUESTS.further`), and it ends `{ agent,
  text }` with the last answer's text, else `{ agent }`, reporting nothing
  itself. A delegate naming a
  model the models do not
  hold fails at its first step, the step's failure naming why, its model not
  asked; one retired after its child started, or no longer answering the
  starter, is refused by its `may` and ends `refused`. The parent's wait
  `reply` takes that child's end alone (`from`), however the child ends, within
  `REPLY_WITHIN`: the engine tells a parent each end of its child, the model
  told the delegate's text (`NOTES.answered`), or that it ended without an
  answer (`NOTES.unanswered`), `NOTES.late` at `REPLY_WITHIN`, and an end that
  comes later is taken by no delegation.
  A conversation starts at most `DELEGATIONS` delegates over all its segments,
  a close handing the count on: a delegation chosen past them is refused at
  its call, nobody asked, the model reading why in the same ask; one granted
  past them is refused in the step `refuse-<turn>`, and the conversation goes
  on.
  And `navigate`, the pages' tool (`backend/src/providers/pages/navigate.ts`,
  one file however many agent types offer it), offered once a configuration
  names it: it takes a declared page's name as the model was told it and, for a
  page whose path holds `:id`, the record's id, and answers `{ page, id?,
  path }`, the page's path, its client's url of its name, with `:id` filled by
  the id as one encoded segment (`destinationOf`), handed the pages by the loop
  (`Destinations`), never by an import of `declaredPages`;
  it refuses, `unavailable`, in `NOT_A_DESTINATION`'s words, the project's to
  change, a name no
  declaration holds (never repeated, the declared pages named), a path that is
  not the application's own (from its root, never `//` or `/\`, holding no tab
  or line break) or holds a query, a fragment, a parameter but `:id`, or `:id`
  twice, and an id missing, unwanted,
  empty, `.` or `..`. It is held to the page rule as every tool is. The asks
  of a person's turn are handed the declared pages; a delegate's task is
  handed none, and `navigate` there answers that no person follows it
  (`nobody`, next `inWords`). It
  moves nothing itself: the journal's follow, the agent type offering the tool
  (`navigationOf`: the path of a completed call, where it is the application's
  own),
  sends a navigation after the events of the fact that records its answer,
  which the chat the person sent from follows, once; a flow not offered the
  tool sends none.
  It grants nothing: who may open the page is its route's guard, and what it
  shows is read under each read's rule.
  A conversation's follow refuses at once an id no start made, in the words
  it refuses another's conversation in, and sends its starter, and an admin
  alike, the person's
  messages, the agent's words, each tool it called by name and whether it ran
  (never its input or output), the open wait (a guard's pause with its words)
  and the end; never the agent's configuration, instructions or model, which
  `agent.get` keeps to admins. A delegate's child is started `by` the
  parent's starter, so the same person follows it. `<name>List` answers the
  caller's own conversations, each once at its current segment, newest first,
  another user's never.
  `DELEGATIONS` at 0 refuses every delegation. The agent type's `definition`
  takes its caps as its second argument, the project's entry unless another is
  given: the agent type's unit test states the caps it
  runs under, so no value written in the entry fails a generated test but one
  the engine refuses.
  After `TURNS` messages it closes into its next segment (`continueAs`), keeping
  the configuration and handing on a summary and the last `RECENT` messages,
  the next one's input `{ id, agent, configuration, summary?, recent, segment,
  delegations, turned? }`, `turned` the turns since the last summary
  where the agent closed early, below, which count towards `TURNS`.
  The summary is asked of the agent's own model in the step `summary`, before
  the close: shown the segment as its next ask would be (the configuration's
  instructions, the summary the segment began with among them, then its
  messages), then
  `SUMMARY.ask`, given `maxOutputTokens: OUTPUT_TOKENS` and no tools, routed and
  priced as an ask is, its text recorded as an ask's answer,
  `model_answered`, with its `cost`, and never sent to the conversation's
  follower: its step is sent `completed` alone, its pieces not at all, so the
  chat page shows no summary (the definition's own `unsaid` names the step, so
  a definition the project wraps keeps it). The next segment is started with it,
  `flow_started.input.summary`, and every ask of that segment is given it after
  the persona and responsibilities (`SUMMARY.shown`), ahead of the messages
  handed on; its own close summarises its messages together with that summary,
  so the fourth segment begins from the summary the third's close made, from
  the third's messages and the summary the third began with, and nothing of the
  first or the second is read again: what the first said reaches the fourth
  only as far as each summary in turn kept it.
  The conversation's summaries spend at most `SUMMARY_BUDGET`, apart from each
  segment's `BUDGET`: the summary's ask is priced against a budget of its own
  (`ask`'s `budget`, the segment's not asked), each close handing on what the
  summaries have spent (`continueAs`'s `handing`), so a segment that has
  spent its budget still closes with a summary. Once they have spent it, the
  step records the ask refused for its budget, `ask_refused { reason:
  "budget" }`, no model asked, and the conversation ends
  `{ ended: "budget" }`, every message kept in its journal (an agent at its
  party id is held instead, below); a model with no
  rate ends it `{ ended: "unpriced" }`. An answer with no text, a call of a
  tool or an empty text, is no summary: its cost is recorded as any ask's,
  and the next segment is started with the summary its segment began with.
  A model's failure fails the run, as every ask's does: the worker runs it
  again after its delay and holds the conversation at the fifth failed run,
  `flow_held { reason: "failures" }`, every message kept, and a `retry`, once
  the cause is fixed, asks again. A project wanting another loop, one that
  closes with the last messages alone, say, writes its own flow in the
  `flow(…)` form, which the map reads as it reads every `add flow`'s.
  After `SEGMENTS` segments it ends `{ ended: "length" }` instead of closing,
  making no summary.
  The loop states its version, raised whenever its steps change (a test in
  the package fails until it is): a conversation or an agent started at an
  older version is left as it stands, its messages waiting on its inbox, one
  stderr line naming both versions once it is due, until it is carried over or
  `psytogen end <flow id> --reason <text>` ends it. To carry it over, the
  engineer writes a migration into the agent type's call (`flows/<name>.ts`)
  by `psytogen add migration <Module>.<name> --from <version>`, the version
  the line names (`6`, or `6-itself` acting for itself)
  ([add migration](../commands/add-migration.md)), and runs
  `psytogen migrate <flow id> --apply` ([migrate](../commands/migrate.md)), the
  agent held or waiting, no `retry` first: the turns it answered are carried,
  read by the new loop and not asked again, each kept once in a memory the new
  call adds. A loop whose steps have other names takes a `transform`, whose
  `passed` and `open` are then empty and whose `input` holds in their place a
  `summary` and `recent`, or `heard`, by party, for an agent at its party id
  acting for the sender.
  Its version names for
  whom its agents act too, the loop's alone acting for the sender and
  `<version>-itself` acting for itself, so a conversation started under one
  value is held under the other, never run for another party; and whether it
  has `memory`, `-memory` after the rest (`11-memory`, `11-itself-memory`), so
  a conversation started with memory is held without it, and the reverse.
  Its switches are no part of it: a turn's step `memory-<turn>` records
  `recall`, `earlier`, `trail` and `notes` as they stood, a recorded turn
  replays as it was taken, and the next turn takes them as they stand; the
  tools `recall` and `note` they offer are no part of it either, a turn that
  called them replaying with them no longer offered.
  One loop, and whether its agent is always on is where its flow is started,
  which the start records, never an option of the call: one agent type may be
  started both ways side by side. Started at the agent's party id,
  `agent:<id>`, it is that agent: it takes any party's message, sent as to any
  party (`stageMessage(agent:<id>, "message", { text })`), who may send being
  the rule of the service that sends; neither `MESSAGE_WITHIN` nor `SEGMENTS`
  applies, its life being the agent's; a text answer is a message
  `message { text }` to the sender, staged in the step `reply-<turn>`, when
  the sender is a person or an outside party (a flow's or an agent's message
  is answered in its memory alone, so two agents never answer each other for
  ever); a held call is a request for the party whose message the turn
  answers, as in a conversation, and a request still open when a segment
  closes is carried to the next; and its `may` asks the
  agent's standing alone. Acting for itself it has one memory, every message
  entering it as `{"from":"<party id>","text":"…"}` (`SENDER.said`), `from`
  the party the engine recorded; acting for the sender a memory a sender,
  each sender's messages their own context, its tools run for that sender
  (`Acting.sender`), a message from no party passed over. Started at any
  other id it is a conversation, one sender, its starter: another's message
  is passed over, `passed-<turn>`, and counts toward `TURNS`, and one whose
  sender is unrecorded, as in a conversation recorded before a taken message
  named its sender, is its starter's. In both an
  unreadable message is passed over. Compaction is the segment close, its
  summary and its last `RECENT` messages, a memory a sender handing on each
  sender's last `RECENT` and no summary. A start at an
  id where a flow is starts nothing, so an agent once ended stays ended, the
  agents' `send` refusing a message to it then (one staged by hand is taken by
  nothing); its first step fails at another agent's party id. Its inbox is
  read by its waits alone.
  What it remembers is the call's `memory`, `{ recall, earlier, trail, notes,
  dayOf, keep, summarise, note, search, meaning }` (`add agent-type` writes
  `recall: 3, earlier: 12, trail: 20, notes: false` and the module `Memory`'s
  five, `meaning` the sixth where memory searches by meaning), the five the
  project's reads and writes of one day of an agent's memory
  with one party, an entity a day (days in UTC), and its search across days.
  An agent has two memories of a party: of their own conversations with it, the
  entity `Memory:<id>/<party>/<day>`, and of what they said to it where it is
  always on, `Memory:agent:<id>/<party>/<day>`, chosen by the flow a message is
  answered in (`memoryAt`). It recalls both as one, below, but for a day's
  summary, one for each; a period reaches the first alone ([a project's GDPR
  support](project-gdpr.md#data-kept-no-longer-than-stated)).
  `recall` is memory across conversations, on by default; off, `false`,
  nothing crosses from one conversation to another and an agent sees only the
  conversation in hand, its trail included. On, it is the days before today
  whose summaries a message is shown, and with them today's words with that
  party from its other conversations, the last `earlier` messages, oldest first,
  one line saying when earlier ones were left out; the conversation in hand is
  the thread of the segment the message is answered in, its first segment and
  every `<id>#<n>` after it, whose words are never repeated: a segment's words
  handed on are never shown again as today's. `trail` is its own switch: the
  last `trail` of today's tool calls for that party, from every conversation
  of the day where `recall` is on, from the conversation in hand alone, told
  by the same rule, where it is off.
  For a message from a person or an outside party, never a delegate's task, the
  step `memory-<turn>` reads that sender's own days alone and records the
  switches as they stood (the version, above).
  Each of those days holding words and no summary is summarised once, when first
  read after it ends, or once for each of the two memories where both hold words
  of it, one more ask: `day-<turn>-<k>`, an ask of the agent's own model given
  the persona and that one day's words of that one party alone, routed and
  priced as every ask against `BUDGET` and never sent to the follower, kept by
  `summarised-<turn>-<k>`. The turn's asks are given one `user` message before
  the person's, the days' summaries, today's words and today's calls (`MEMORY`'s
  words, which `words.memory` may replace), kept in no segment's messages, so
  senders sharing a segment never see another's memory. After the ask
  `kept-<turn>` keeps the person's text and the agent's answer where `recall` is
  on, and each call's tool, input and outcome (`ran`, `unavailable`, `refused`
  or `requested`) where `trail` is on, never what a tool answered: a detail
  needed again is read again under its rule as it stands; a call a person grants
  is kept the same way when it runs, `kept-<turn>` at that wake, for the party
  it was asked for. The trail is shown, never enforced. A secret a person typed
  is their words, kept in their own days until a person's erasure, or, in the
  memory of their own conversations, a period on `Memory`. Each step
  made from a person's message says whose it is (`whose`): the asks of their
  turn or their task and what its tools ran, a day's summary, what is recalled
  of them, what they have asked for, and a request's answer and its run; a
  conversation's summary is its starter's, an always-on agent's shared one
  nobody's (`[]`), and a refusal says nobody.
  What a person typed is marked, so an erasure takes it once the conversation is
  over: a message's `text` with its sender, a start's `task`, `summary` and
  `recent` with its starter. An always-on agent's next segment says whose words
  it carries, `whose` on its start: acting for the sender, the parties in its
  `heard`, which an erasure of any person among them takes whole once that
  segment is closed; acting for itself, `[]`, nobody's, so no erasure takes its
  `summary` and `recent`. A refusal or an unavailable tool is the text of the
  person whose turn it was.

  An always-on agent is never over, so it goes on without a person instead. It
  takes one message more between two turns, `renew { without }`, which
  `endPersonStreams` ([the store](the-store.md)) sends and no caller may, and
  closes at once into its next segment. Acting for the sender, it hands on the
  messages of every other party, of the `TURNS` that wrote last where there are
  more. Acting for itself, it has one memory of everybody and keeps it: it hands
  on its `summary` as it stands and every message in hand, theirs among them,
  and asks no model. The person's own messages go from its closed segments and
  its inbox; what they told it may remain in its memory, which is the agent's
  own, until a later summary drops it ([a project's
  agents](project-agents.md)). A message the person sent
  before is answered first; one they send after is a new person's. A reply one
  agent sends another names no person and stays.
  What is
  kept and shown is bounded in characters, counted as code points: a call's
  input whose JSON is longer than 500 is kept as its first 500 and `…`; a
  message is shown, and given to its day's summary, at most 1,000, a day's
  summary asked of its last 100 messages in that memory; a summary is kept at
  most 2,000. A
  switch is `false` or a whole number from 1 to its most, `recall` 30 days and
  `trail` 50 calls, `earlier` a whole number from 1 to 50 (`MEMORY_MOST`),
  else the call throws naming the fix; both `false`, nothing is kept or shown
  and `memory-<turn>` records `null`. With no `memory` nothing is remembered.
  Where `recall` is on the agent is offered the tool `recall`: it searches
  that sender's own memory with this agent alone, the party the engine
  recorded (`Acting.sender`), never one its input names, the words said and
  the notes kept on the days `from` to `to` (`YYYY-MM-DD`, UTC; by default the
  31 days to today, at most 31 a search, `RECALL`), with a `query` those
  matching its words, best first, else newest first, `k` from 1 to 10 a page
  (5 by default), each text cut at 1,000 characters and never a tool's call or
  answer. A page with more after it answers a `cursor`, bound to the agent,
  the party, the days and the query: one of another search, another party's
  among them, or one whose place is no day and whole number, is refused,
  nothing read. Each bound is refused in words at the tool's door. It is the
  module's `search`, reading the table `memory` by `party`, `agent` and `day`,
  its index, and Postgres's full text search (`english`, `websearch_to_tsquery`,
  the words a bound parameter), and the answer says the search was by words
  alone. Where the project has its embedder (`add corpus`) the module `Memory`
  holds `meaning.ts`, and each agent type's `memory` written with `//
  psytogen:memory` is given `meaning`, whichever of `add corpus` and `add
  agent-type` ran second: what `kept-<turn>` keeps of the words said, one
  embedding call of that one party's texts, and each note, are embedded when
  kept, each text as shown, its first 1,000 characters, and appended as
  `MemoryIndexed` in the same step, the cost the step's
  (`spend`, or the tool's `answered`), never a call's input or a tool's answer;
  an embedder that fails, or takes more than `MEMORY_EMBED_WITHIN` (10
  seconds), keeps them with no vector, never failing the turn. So does one
  whose answer the tables cannot hold, its cost still the step's: vectors of
  a size other than the one `meaning_chunk.embedding` states (`meaning`'s
  `dims`, read from the table by `@psytogen/runtime`'s `dimsOf`), a count
  unlike its texts', or a value no finite number at half precision
  (`@psytogen/runtime`'s `unheldOf`, the corpus's check too);
  `kept-<turn>` records, and the note answers, `Kept, to be found by its words
  alone: <why>.`, a size's why naming both sizes (`MEMORY.unheld.why`, the
  runtime's `unheldWords` with `memory's index`). The read
  model `meaningIndex`, kept inline, holds `meaning_index`, a row a day under
  its agent and party, indexed by party, and `meaning_chunk`, an item a row,
  its text and its `embedding`, `halfvec(DIMS)` or null, deleted with its
  day's row, its DDL hand-written as a corpus's chunk table but with no
  text-search column and no vector index, its rows read by their day's id; a
  day's model unlike its last clears its older vectors. `recall` with a query
  then embeds the query, bounded the same, and searches two ways, each its 40
  best: by its words, `search` over the table `memory`, so words kept before
  the embedder are found as those kept after; and by meaning alone,
  `meaning`'s `nearest`: `nearestIn` given no text and the window's days of
  that sender with this agent alone, their rows ranked by meaning exactly,
  each chunk answered as the items of its day in `memory` holding its text,
  read by that day's id, party and agent. The two are fused as a corpus's
  halves are, by day and item, ties newest first as by words, and it says so.
  Its pages go on through those 80 at most: where 40 items match its words
  more may, never reached by its cursor, and the answer says so, the agent
  told to search fewer days to find them. Its cursor is bound to how it
  searched, a cursor by words never
  read as one by meaning; with no vector it searches by words alone and says
  so, with the why where the tables could not hold the query's, and a cursor
  by meaning is then refused, the agent told to search again.
  What was kept before the project had its embedder has no row in the index:
  found by its words, never by meaning; nothing re-indexes it.
  A turn reads a day by folding its entity (`dayOf`); a search across days
  reads a table: never the one for the other's purpose.
  `notes` is off by default, `false`: a note is the agent's own words, and they
  may hold what a tool answered, which nothing else of memory keeps. An
  engineer turns it on with a whole number from 1 to 20, the most notes shown
  a turn, and `recall` on, a note being memory across conversations (`recall:
  false` with notes is refused at start). On, the agent is offered the tool
  `note`, `{ text }` of at most 500 characters, kept as `NoteKept` on today's
  day of that sender, at most 50 a day for one party (`NOTES_A_DAY`), run
  without asking anyone: it writes the agent's own memory of the person it
  acts for, as every turn's `MemoryKept` does, never the project's records.
  Each turn is told, after the trail, the last `notes` notes of today and the
  `recall` days before, oldest first, and `recall` finds older ones. In a
  delegated task, and for a sender that is no person or outside party, both
  tools are answered unavailable, nothing read or kept; neither is refused off
  a page, and an `access` naming either is refused, since no one grants them.
  A project's tool named `access`, or `recall` or `note` where memory offers
  it, is refused at start, naming the way out: another name, or the switch
  off. `agentTypeCut` adds `recall` and `note` to a start's cut beside
  `access`.
  `add agent-type` writes both starts. An agent is made always on by running it:
  `<name>Run({ agent })` (`<module>.<name>Run`) starts the agent type once at
  `agent:<agent>` for a caller the module's `mayRun` admits (an admin), another
  refused `FORBIDDEN`, an
  agent not usable refused `BAD_REQUEST` before anything is written, a second
  run `CONFLICT`, one after the agent there has ended saying so and that an
  agent under another id is run instead; its `by` is recorded and its cut is
  the agent's tools and `access`, and once running it depends on no person's
  standing. `<name>Start` starts a conversation instead, for a caller the
  agent's callers hold.
  `<name>Stop({ agent })` sends the flow at the agent's id the agent type's
  `end`, handing `admitSignal` `mayRun` as its own rule, which the engine asks
  in place of the `end`'s answer: any admin stops the agent, whoever ran it,
  another caller refused `FORBIDDEN` in the same words whether or not anything
  runs there, an admin `NOT_FOUND` where no `<name>` runs there; it reads the
  agent's holder (`agentHolding`) again when a close handed the thread on. A
  conversation's `end` stays its starter's: `<name>Signal` hands no rule.
  An agent at its party id is held, never ended, when its segment's asks
  have spent `BUDGET` or its summaries `SUMMARY_BUDGET`: the ask records
  nothing and the worker holds it, `flow_held { reason: "budget", step }`
  (`turn-<n>-<k>`, or `summary`), and alike when a call that budget counts was
  recorded with no price ([a price that is not
  known](asks-tools-and-cost.md#a-price-that-is-not-known)), every message kept
  and the agents' `send` still taking messages to its inbox. `<name>Resume({
  agent })` sends it `retry` as the stop sends `end`, handing `mayRun`: any
  admin resumes it, another caller refused `FORBIDDEN` in the engine's words, an
  admin `NOT_FOUND` where no `<name>` runs there and `CONFLICT` where it runs
  unheld; the resume begins its spend again, so the held ask calls the model
  before it can hold again. A `retry` sent
  with no rule of its service's (`<name>Signal`, the journal's `signal`) is
  admitted by the wait's answer, `role:admin` as `add agent-type` writes it, so
  an admin alone resumes the agent, whichever service sends it. From a shell,
  `psytogen resume <Module>.<name>` resumes every held instance of the agent
  type, agents and conversations, under the rule of whoever holds the database
  ([resume](../commands/resume.md)).
  `<name>Start` takes no id: the one it makes never reads as an agent's
  party id. The agents' `send({ id, payload })` is the send to an agent:
  the agent's callers asked by `talk` (`listed callers` on the map), another
  refused `FORBIDDEN`, a payload
  over `MAX_SIGNAL_BYTES` refused as a signal is, and a send where no flow runs
  at its id, or it has ended, refused `CONFLICT`, each in its own words, the
  second naming an agent run under another id as the way on; the answer is
  `reply-<turn>`, a message from `agent:<id>` in the sender's inbox. The
  sender reads it through Auth's `inbox` (their own inbox, where every
  message to them lands: its newest 50 messages, newest last, who sent each,
  `readUpTo` and `unread`) and marks it read through `markRead({ upTo })`,
  each `signed-in` (`mayReadInbox`) and naming no party; the agent type's chat
  page shows both, answers a request through `answer` and writes to the agent
  through `send`. The map draws each on
  the agent type's card: where it runs, who starts it and sends it messages at
  each place, its inbox there, who stops, resumes and signals it, and its reply.
  A timer is a flow of the project's that waits and sends, nothing generated:
  `add flow Ops.nudge --start-only`, its body `yield* wait("rest", "1
  day")`, then `yield* step("nudge", inStep(nudge, input))`, `nudge` a service
  of the module staging `` stageMessage(`agent:${input.agent}`, "message", {
  text: "What happened today?" }) ``, whose own rule says who may start the
  timer; the agents' `send` is no timer's, its rule asking for a listed
  person, and the agent answers a flow's message in its memory alone. Each
  signed-in sender's messages to an agent at its party id are counted a day
  under the agent type's `MOST_A_DAY` ([its limits](project-limits.md)).
  The agent type is priced by `RATES` in the project's models, each name's rate
  as the adapter it is bound to gives it ([add
  adapter](../commands/add-adapter.md): Google's and xAI's give their published
  ones; a model with no rate is refused as the project loads), each call's
  credits recorded on its step.
  Every ask is given `maxOutputTokens: OUTPUT_TOKENS`, the most tokens one
  reply may hold; what a provider counts toward it is its own rule.
  A turn's ask and the summary's send the files of their messages within
  `MAX_ASK_FILE_BYTES`, the project's one bound for every agent type, the
  newest first, each file past it named by its kind and size and never read
  ([asks, tools and cost](asks-tools-and-cost.md#a-persons-files)).
  A segment's asks spend `BUDGET` credits, one credit one US dollar, and the
  call that crosses it: the next ask is refused and the conversation ends
  `{ ended: "budget" }`, or `{ ended: "unpriced" }` for a name with no price, or
  where a call the budget counts was recorded with none.
  A summary's call is counted in its segment's spend too, after the segment's
  last ask, and against `SUMMARY_BUDGET`, not `BUDGET`.
  A conversation left `MESSAGE_WITHIN` without a message ends
  `{ ended: "idle" }`. Each word an end names is one of the package's
  `AgentTypeEnding`, which the chat page's `ENDINGS` says in a sentence, one a
  word, so a word the package adds or drops fails the client's typecheck
  there. The agent type's `MOST_A_DAY` is counted where the server's store
  writes its start, whatever offers it: a user's start past it in a day is
  refused `TOO_MANY_REQUESTS`, which
  `backend/test/integrated/<Module>.<name>.starts.test.ts` proves on Postgres.
  Each cap, its default, where it is set and what turning it off costs:
  `pnpm psytogen project-limits --help`.
  What one account can spend in a day under the defaults:
  `pnpm psytogen project-limits --help`.
  `psytogen add eval <Module>.<name>` writes an agent type's eval.
  `psytogen add page <name> --path </p/:id> --streams <Module>.<name>` writes
  a chat page that reads the agents that answer the person (the agents'
  `available`, below), starts the agent type's conversation with the one they
  talk with and moves to its url at the id the start made, and shows what waits
  for their answer, their inbox and, where that agent runs at its party id, a
  box writing to it.
  Which agents a person may talk with is the agents' `available({ before?,
  limit? })`, on `protectedProcedure`: the usable agents whose `callers` hold
  them, as `talk` admits them (`mayTalk` of `callersOf`, read by `listAgents`
  with that rule, every page full), by id, `next` the last one's key, a
  cursor naming an agent that does not answer them, or none, answering no
  page, each
  `{ id, running }`, `running` where `agentRun` (`Journal/registry.ts`: `none`,
  `running` or `ended`, which the agents' `send` and `<name>Run` read too)
  answers `running`; never an agent that does not answer them, so no agent and
  agents answering others answer alike, nor anything else of an agent;
  refused to an agent's tool; where it answers none on its first page to a
  signed-in person, its gateway `unanswered` (`Agent/gateways/unanswered.ts`,
  reaching the server's log, drawn so on the map) writes one stderr line,
  `agents: no agent answers user:<id> (…)`, naming them, their role and what
  lets them talk with one, the engineer's and never the page's, once a person
  while the server runs (it remembers 1,000 people, then forgets them all), so
  a reload writes no second line.
