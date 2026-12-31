# A project's agents

A generated project's agents; its briefing keeps a short bullet and points
here.

- Agents: which agents exist and how each is configured are data an admin
  records, never code: the module `Agent` (`backend/src/modules/Agent/`),
  written once by `psytogen add agent [--access signed-in|role:<name>]`.
  An agent's facts are stored under `Agent:<id>` (`entityId` in its
  `facts.ts`, as every module's are), its facts `AgentConfigured {
  id, persona, model, tools, delegates?, responsibilities?, role?, callers?,
  by }` and
  `AgentRetired { by }`, recorded by the module's services `configure` and
  `retire` (`by` the caller's user id, never the input's; each write fenced at
  the `seq` its service read, a write another landed first in between
  `conflict`, `STALE`; `invalid` for a retired agent, a tool or delegate named
  twice, a delegate not usable, or, once the project holds an agent type, a
  model its models do not name, checked in `decide` from the delegates' facts
  read first; retiring an agent that is not there `not found`), read by
  `list` (every agent with its standing, never its persona, a page at a
  time by id, from the read model's table; the command `agent.list` too),
  `get` and `follow`
  (taking the agent's id, as `configure` does),
  each a service offered on `protectedProcedure` and asking the module's rule
  of its caller first, so any surface that offers one answers alike: the
  access `add agent` was given, by default the role `admin`, which an admin's
  `auth.setRole` or `pnpm command auth.provision role <email> admin <id>`
  gives, a caller it does not admit refused in its words whether or not the
  agent exists (`--access signed-in` admits any signed-in user, who then reads
  every agent's whole configuration, its persona and instructions among them).
  The read model `agents`, kept inline, holds a row per agent in `agents`
  (`persona`, `model`, `by`, `retired`) and its tools and delegates in the child
  tables `agent_tools` and `agent_delegates`, replaced on each configuration;
  `by` and `delegate_id` are plain columns with no foreign key, each with its
  `/// relation:` note, so a user deleted or a delegate retired leaves the rows
  as the facts state them.
  An agent is in one of four states, each named by `standingOf(state,
  models?)` in `state.ts`, the one answer to whether it may be used:
  `unconfigured` (no configuration recorded), `usable`, `retired` (it takes
  no configuration again), and `unmodelled`, its configuration naming a
  model not among those an agent type runs it on, asked by whoever runs the
  agent and by `configure` once the project holds an agent type. `decide`,
  `retire`, `list`, `configurationOf`, `talk` and an agent type's step
  `configure` each ask it and work out none of their own; a refusal or a failure
  names the state (`agent <id> is <state>`, `the delegate <id> is <state>`), but
  for `talk`'s refusal and a
  delegation's note (`NOTES.unknown`), whose words are one for every state,
  so that a caller is not told an agent exists.
  The first `psytogen add agent-type` gives `configure`'s `PROJECT` the
  project's model names (`MODEL_NAMES`,
  `backend/src/providers/models/names.ts`); from then on a configuration that
  would leave the agent `unmodelled` is refused (`agent <id> would be
  unmodelled: the model "<model>" is not among the project's models (<names>)`),
  and so is a delegate the names leave `unmodelled`. Before any agent type, any
  model is recorded. An agent type (a flow that asks a model) offers only the
  tools its agent's configuration names: `psytogen add agent-type
  <Module>.<name>` writes it, its `<name>Start` offering the service
  `services/<name>Start.ts`, which takes the agent's id, makes the
  conversation's and gives `begin` the agent's tools as its `cut`,
  answered by the agents' service `talk`, `yield* talk.run({ id: agent })`,
  recorded as `flow_started.cut`.
  `role`, none unless given, is the role its tools act under when its agent type
  acts for itself (`actsFor: "itself"`, [a project's agent
  types](project-agent-types.md)), a grant read when each tool runs, one
  `roles.ts` lists (another refused `invalid`, as provisioning refuses it): an
  admin grants any of them, anyone else the agents' rule admits only the role
  they hold (another refused `forbidden`, nothing recorded), so nobody raises an
  agent above themselves; `configure` is the one place a role is granted and the
  agent's state the one place it is held, which the agent type reads at each
  call (`roleOfAgent`, through the module's `stateOf`), so a grant that ends or
  changes with time is the project's change to those two; an agent type acting
  for the sender never reads it.
  An always-on agent that acts for itself has one memory of everybody who writes
  to it, its summary and its recent messages. That memory is the agent's own, as
  a participant's notes of a group conversation are theirs. What a person told
  it may remain there after their erasure, and in what it answers others, for as
  long as its summary keeps it, and may be forgotten as the summary is
  condensed. The messages they typed are erased from its journal and its inbox,
  but not the copies that memory took, those its closed segments began with
  among them. The project tells people so before they write to one. Where a
  person's words must go, give its agent type `actsFor: "sender"`, which keeps
  each person's messages apart, so an erasure takes them, and under which its
  tools run with the access of whoever writes; or end the agent with [psytogen
  end](../commands/end.md), after which nothing reads that memory again, though
  no erasure takes its text from the ended journal.
  From a shell, `pnpm command agent.configure --as <user id> '<its input as
  JSON>'` configures one, `add agent`'s command offering `configure`, so the
  rule decides who may, as on every surface: an input it refuses, exit 2, is
  followed by its usage, `{"id":"<id>","persona":"<text>","model":"<model>",
  "tools":[],"callers":["signed-in"]}` and each caller's form, `user:<id>`,
  `role:<name>` or `signed-in`.
  An agent answers only who it records: `callers`, one address at least,
  required by `configure` with no default and kept as written, one holding a
  space or an empty part refused and no form checked against a list; a
  caller holds `user:<id>`, `signed-in` and `role:<name>` (the rule's word
  `isListed`); `talk` asks `mayTalk`, `rule(isListed)` in the module's
  `rule.ts`, of the agent's callers while it is usable (`callersOf`),
  wherever a message enters the
  agent, an agent type's start, every step of a conversation before it runs (its
  flow's `may`) and each delegation to it (each for the starter), and
  refuses a
  caller holding none of them, and any caller of a retired agent or one with
  no facts, in `TALK_REFUSED`'s words, `forbidden`, a refused start
  recording nothing; an address no caller holds admits no one. A running
  conversation keeps the configuration it started with, but not who it
  answers: a starter taken off the list, or the agent retired, ends it at
  their next message, at the answer to a request or at an ask run again
  after a failed run, `{ ended: "refused" }`, no call that request holds
  run and no model asked for that ask, and an agent retired before the
  conversation's first step, or before its close's summary, ends it there,
  the same.
  An agent type's step reads the configuration on its `FlowContext`'s store
  (`configurationOf(store, id)`, or `stateOf` for its `seq` too) and names
  the agent's stored id, `Agent:<id>`, in its answer's `reads`, so an eval's
  history holds it.
  Who sees which agents: the agents' `available`, which `add agent-type` writes,
  answers a signed-in person the agents that answer them alone, by id and
  whether each runs at its party id, nothing else of an agent, a chat page's
  only read of the agents ([a project's agent types](project-agent-types.md)).
  The configuration reaches no follower of a conversation, its starter or an
  admin: the follow sends the conversation's events, never what a step
  recorded; a delegate's id reaches the person when the agent asks to delegate
  to it, in the words of the request they answer.
