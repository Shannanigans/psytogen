# `psytogen add agent-type`

## Usage

```text
  psytogen add agent-type <Module>.<name> [--model <name>] [root]
                                   add an agent type to a module: a flow
                                   that asks a model for the agent it is
                                   started for, its tools, its models, its
                                   start, send, follow and signal, and its
                                   tests

add agent-type:
  <Module>.<name>       as add flow; the module is not Agent
  --model <name>        a name for Google's default model, which an agent's
                        configuration may name as its model, inserted
                        beside "default" into the project's models while
                        they hold none such; none when absent
  root                  as add module; default "."
  needs add agent (the agents an agent type is started for)
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

`add agent-type <Module>.<name> [--model <name>] [root]` adds an agent type to a
module `add module` wrote, with the entity `add entity` gives it or with none,
once `add agent` ran: an agent's behaviour is code, a flow the map draws as an
agent type, and which agents exist is data. It does `add flow`'s work under the
agent type's shape (`addFlowOf`). What an agent type is and how it behaves at
run time: [a project's agent types](../topics/project-agent-types.md).

It writes, creating what is absent and never overwriting, in the module:

- `flows/<name>.ts`, one call of `@psytogen/runtime`'s `agentType`, stating what
  the project owns (its tools, models and rates, caps, `turns`, `actsFor`, who
  answers each wait, its `migrations`, empty, and the agents and pages it reads,
  its approvals and its memory); the loop is the package's, taken by version.
  Its `definition(deps, limits)` takes by default the limits `{ ...FLOWS[NAME],
  MAX_ASK_FILE_BYTES }`.
- `flows/<name>.tools.ts`: `TOOLS`, ending at `// psytogen:tools`, holding
  `delegate`, imported from `../../Agent/delegate.ts`, and `navigate`, from
  `../../../providers/pages/navigate.ts`; `RULES`, empty, at
  `// psytogen:rules`; `ESCALATION`, empty; and its imports at
  `// psytogen:imports`. No tool of its module: a service of any module, the
  module's `get` among them, is offered to its agents by [add
  surface](add-surface.md) `--binding agent --flow <Module>.<name>`, one line at
  `// psytogen:tools`.
- With an entity, its unit test `flows/<name>.test.ts`. It states that a start
  about a record is refused, in the words of the module's rule and with nothing
  recorded, to a person its `mayRead` does not admit to that record, before and
  after the record exists; that an agent type given no caps runs under the
  journal's entry for it; that a request is answered by those its rule names
  alone and a decline is told to the model; that what waits is read a page at a
  time, never by one its rule does not name nor through an agent's tool; and
  that one agent serving two people lists each their own. It builds its record
  from the module's `samples.ts` (the create command and the facts it leaves,
  each for the owner given), as `add flow`'s tests of the entity read do, so a
  create that takes more fields does not break it once `sampleCreate` gives
  them. A module holding no `samples.ts` is given one as `add entity` writes it,
  listed as written; one present is left alone, listed nowhere. The tests of the
  module's `get` offered to the agent type are [add surface](add-surface.md)'s.
- `<name>.start.test.ts`: the start takes its input and reads the agent's cut,
  making an id of its own at each start, an id the caller names none of its:
  another person's conversation is neither followed nor sent to, by a page or an
  agent's tool; the send's `message` is the starter's alone, the signal takes no
  `message`, and its `reply` no caller's; the run and the resume are an admin's;
  the list is the caller's own conversations alone, and Auth's inbox the
  caller's own; the follow sends the conversation as events (the person's
  message, the agent's words, each tool by its name and whether it ran, the end)
  and none of what its steps recorded (the agent's configuration and
  instructions, the model, a cost, a worker, a person's id, a tool's input or
  output), and a navigation to the path a completed call of `navigate` answered,
  after that call's `tool` event, read through the journal's `watchFlow` and the
  follow procedure alike, to a follower the module's rule admits (`mayFollow` in
  `rule.ts`, asked by the case). What every flow's start, follow and signal do
  is tested once in Journal's `procedures.test.ts`, what a follow sends in
  `@psytogen/runtime`'s own tests.
- `backend/test/integrated/<Module>.<name>.starts.test.ts`, on a database of its
  own on Postgres: a user's starts in a day are capped, and so are their
  messages to the agent at its party id; and an agent listing `role:admin` alone
  answers its holder at a message and ends the conversation `refused` at the
  next once the role, asked as the user table holds it, is taken away.
- The services `services/<name>Start.ts`, `<name>Send.ts`, `<name>Run.ts`,
  `<name>Stop.ts`, `<name>Resume.ts`, `<name>Signal.ts`, `<name>Follow.ts` and
  `<name>List.ts`, each offered on `protectedProcedure` by the module's router
  under its name, the follow a subscription, the list a query and the rest
  mutations; with an entity, the module's `get` and `follow` with their
  services; the module's registration and the composition's lines, as `add flow`
  writes them; in `rule.ts`, `mayMessage` (`rule(isStarter)`), `mayRun`
  (`rule(hasRole(ADMIN))`) and, as `add flow` writes it, `mayFollow`.
- In `deps.ts`, at its anchors, each once and found by its key: `models` (the
  field of `Deps`, `MODELS` in `deps`, and in `testDeps`
  `withTestModel(scriptedModel([]))`, so a test giving no model dies at its
  first ask, never reaching Google) and `pages` (`declaredPages`, and in
  `testDeps` an empty map, which `add corpus` does not write).

Outside the module, each while absent:

- The agents' `Agent/delegate.ts`; `Agent/services/talk.ts`, which answers an
  agent's tools to a caller its callers hold and is offered by no surface, and
  its test `Agent/talk.test.ts`; `Agent/services/send.ts` and `available.ts`,
  each offered by the agents' router, with the integrated test
  `backend/test/integrated/Agent.available.test.ts`; and the gateway
  `Agent/gateways/unanswered.ts`. They are one file each, however many agent
  types use them.
- Auth's `services/inbox.ts`, `markRead.ts`, `waiting.ts` and `answer.ts`, over
  `Journal/inbox.ts`, each offered by Auth's router, and the rule they ask,
  `mayReadInbox` (`rule(signedIn)`), in `Auth/rule.ts`.
- The module `Models` in the layer `providers`, `backend/src/providers/models/`:
  `names.ts`, the names a configuration may give, which imports nothing so that
  a service may read it; `models.ts`, each name's model, and `RATES`, each
  name's rate as its adapter gives it; `ports/model.ts`, the port each provider
  answers, with the directories `adapters/model/google/` and `xai/`; `keys.ts`,
  the one rule of a provider's key; `rates.ts`, a bound model's rate, which its
  adapter gives;
  `models.test.ts` and `module.ts`. With it, the live tests
  `backend/test/live/models.test.ts` and
  `Models.model.<adapter>.test.ts`, one an adapter, the root's
  `vitest.live.config.ts` and the back end's script `test:live`. Every agent
  type and corpus imports this one provider, and whichever of `add agent-type`
  and [add corpus](add-corpus.md) runs first writes it. It is registered at
  `backend/psytogen.ts`'s `// psytogen:modulePaths`; the keys' exports,
  `GOOGLE_GENERATIVE_AI_API_KEY` and `XAI_API_KEY`, go in at `env.ts`'s `//
  psytogen:config` (each `Config.option(Config.Redacted("<NAME>"))`), and
  `announceModels()` with its import at the server's `index.ts`'s `//
  psytogen:start-imports` and `// psytogen:start`.
- The module `Pages`, `backend/src/providers/pages/`, as `add flow` writes it
  for every flow: `module.ts`, a `pages.ts` declaring no page and a `urls.ts`
  naming no client, the three [add client](add-client.md) writes too, with
  `declared.ts` and `navigate.ts` with its test; its path at
  `// psytogen:modulePaths`. Any of the commands may run first and the files end
  the same.

Into files already there, each once:

- `--model <name>` inserts the name in the provider's two lists, at
  `// psytogen:model-names` and `// psytogen:model-adapters`, Google's
  `DEFAULT_MODEL` under it (`"<name>",` and `<name>: on(google,
  DEFAULT_MODEL),`), each found by its key and left alone where the list holds
  it. A second agent type's is inserted beside the first's. With no `--model`,
  nothing is inserted.
- The agents' `Agent/services/configure.ts` is given `MODEL_NAMES` at its
  `// psytogen:configure-imports` and `// psytogen:configure-models`: from the
  first agent type on, `configure` refuses a model the names lack ([a project's
  agents](../topics/project-agents.md)). `add corpus`, which runs no agent,
  inserts neither.
- `Journal/limits.ts` is given the agent type's entry of `FLOWS`, its caps,
  under `"<Module>.<name>"` at `// psytogen:limits:flows`, with the agent type's
  file: an entry there is left as written, and an agent type whose file is
  already on disk is given none. The first agent type also brings
  `MAX_ASK_FILE_BYTES` (10 MiB, the most bytes of files one call of any agent
  type sends) at `// psytogen:limits`, which every agent type's file reads. Each
  cap, its default and what turning it off costs: `pnpm psytogen project-limits
  --help`.
- `backend/package.json` is given `@psytogen/model`, while it lists none, at the
  version of Psytogen the project holds.
- `.env.example` is given `GOOGLE_GENERATIVE_AI_API_KEY` and `XAI_API_KEY` at
  its end, commented, beneath comment lines: what each is, and that unset while
  a model is bound to it the development model and embedder answer under
  `NODE_ENV=development`, as `pnpm dev` sets it, and any other process
  refuses. Each is written while no line there assigns it,
  commented or not (`^\s*#?\s*<NAME>=`), in the file's own line ending, the file
  then counted as written. With no `.env.example`, nothing is created and the
  lines are printed to add by hand.
- The briefing is given the flows bullet, as `add flow` writes it, then the
  agent types and models bullets, once.

With the project's first agent type it writes the module `Memory`
(`backend/src/modules/Memory/`), once, found by its key on every later run: a
day of one agent with one party an entity, `Memory:<agent>/<party>/<day>`,
`<agent>` being `agent:<id>` for what is said to it where it is always on, its
facts `MemoryKept`, `DaySummarised` and `NoteKept`, `memory.ts` the call's
`dayOf`, `keep`, `summarise`, `note` and `search`, and the read model `memory`,
kept inline as `add read-model Memory.memory --from Memory --kept inline` writes
one, its table `memory` naming each row's `agent`, `party` and `day`, indexed by
party, so a person's rows are found by party; its model and migration while the
schema holds no `model Memory`, its service and command `rebuild` an admin's,
and its tests. It offers no procedure: nothing outside the agent type reads a
memory.

Where the project holds its embedder (`add corpus`), the command, as `add
corpus` does where `Memory` is there, also writes memory searched by meaning,
the same whichever ran second: the fact `MemoryIndexed`'s read model
`meaningIndex` (`readModels/meaningIndex.ts`, its tables `meaning_index` and
`meaning_chunk` in the module, their models, the index's migration and the chunk
table's hand-written one a second later, external to Prisma's migrations in
`prisma.config.ts`), `meaning.ts`, the integrated test
`backend/test/integrated/Memory.meaning.test.ts` on pgvector, and `meaning,` in
each agent type's `memory` at its `// psytogen:memory`, its import at
`// psytogen:imports`; a project with no embedder has none of it, nothing added
to its compose, its recall by words.

What memory keeps and shows: `pnpm psytogen project-agent-types --help`.

A `get` or `follow` the router holds that is not `add flow`'s is kept as found,
as `add flow` keeps it: no `entity.test.ts` written while absent, and its
`kept:` line, naming `add agent-type`, printed before any line for
`.env.example`. A second run writes nothing.

Refused, writing nothing, exit 2:

- a bad module or agent type name, or a project with no `backend/psytogen.ts`;
- the module `Agent`, a project with no `add agent`, or a `--model` off its
  pattern;
- a module with an entity holding no `repository.ts` or `rule.ts` (`add entity`
  and `add module` write them), naming the files absent;
- a module whose `decide` takes no `create`, a corpus's (`the agent type
  "<Module>.<name>" is refused, nothing written: its tests make the module's
  records by the create its samples send, which <decide.ts> does not take`);
- a `flows/<name>.ts` `add agent-type` did not write;
- a module `Memory` holding no `memory.ts`, or the key `memory`, the read model
  `memory`, the model `Memory` or the table `memory` being another's;
- a `Journal/limits.ts` holding no single `// psytogen:limits:flows`, an agents'
  `configure.ts` without its two anchors, or a `--model` to insert into a
  `names.ts` or `models.ts` whose lists do not each hold their anchor once;
- each of `add flow`'s refusals.

It prints as `add flow` does. With an entity whose `get` its tools file does not
import, it prints a line "offer <Module>'s records to its agents: psytogen add
surface <Module>.get --binding agent --flow <Module>.<name>", before the
install's. Next: `psytogen add eval <Module>.<name>` writes its eval, and
`psytogen add page <name> --path </p/:id> --streams <Module>.<name>` its chat
page.

See also: [a project's agent types](../topics/project-agent-types.md), [its
agents](../topics/project-agents.md), [its limits](../topics/project-limits.md),
[the flow at run time](../topics/the-flow-at-run-time.md), [the add
commands](../topics/the-add-commands.md), [asks, tools and
cost](../topics/asks-tools-and-cost.md), [exit codes](../topics/exit-codes.md).
