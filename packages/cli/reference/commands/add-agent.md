# `psytogen add agent`

## Usage

```text
  psytogen add agent [--access signed-in|role:<name>] [root]
                                   add the agents an admin records, once a
                                   project: the module Agent, its facts, its
                                   read model and two child tables, its
                                   procedures, and the commands
                                   agent.configure, agent.list and
                                   agent.rebuild

add agent:
  --access <a>          role:<name> (role:admin, the default; with none
                        given, the access the module's rule.ts names is
                        kept) or signed-in (any signed-in user, printed as
                        a warning on each run on it): who the module's
                        rule admits, which every one of its services asks;
                        a role's first use adds its name to roles.ts
                        (admin's new wrote)
  root                  as add module; default "."
  needs auth and the flow worker (add flow writes it)
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

```text
  needs auth (refused on a project written with --no-auth: an agent's
  configuration records the user who made it) and the flow worker (add flow
  writes it). Writes, creating what is absent and never overwriting, the
  module backend/src/modules/Agent/ as add module and add entity write one,
  its repository among them, and without samples.ts (its decide takes no
  create), with its own facts.ts (AgentConfigured, AgentRetired, entityId),
  decide.ts, state.ts and core.test.ts, the services services/configure.ts,
  services/retire.ts and services/list.ts, configuration.ts (stateOf,
  configurationOf), rule.ts (who may read and configure an agent, from
  --access),
  the services services/get.ts and services/follow.ts as add flow writes
  them, the read model readModels/agents.ts and their tests; the
  integrated tests Agent.agents.test.ts and Agent.agents.rebuild.test.ts; and
  the migration <stamp>_agents of the models Agents, AgentTools and
  AgentDelegates, inserted at // psytogen:models. Registers the module at the
  three anchors add module does; inserts configure, retire, list, get and
  follow at the module's router, each on protectedProcedure offering the
  service of its name, and their declarations at
  // psytogen:surfaces; the read model's declaration, its three tables at
  // psytogen:module-tables, its projection, derived table and rebuild entry;
  the module's service and command rebuild, as add read-model writes them;
  the command list offering the service list (agent.list, which psytogen
  view runs), as add surface --binding command --offers list writes one;
  the command configure offering the service configure (agent.configure,
  pnpm command agent.configure --as <user id> '<its input as JSON>'), which
  after an input it refuses prints that usage and each form of a caller,
  user:<id>, role:<name> or signed-in;
  and the agents bullet at the briefing's
  <!-- psytogen:runtime -->, once (see new --harness). Refused, writing
  nothing: a module Agent whose module.ts holds no single
  // psytogen:module-tables, or with no facts.ts (add module Agent's alone:
  add agent writes the module whole); configure, retire or list, their
  declarations or
  the read model's with no backend/src/modules/Agent/configuration.ts (with
  it, each piece present is the agents', left alone); a declaration naming
  another thing; an --access naming another than the one rule.ts names, or
  given where rule.ts is the project's own (naming the rule's); a read
  model agents another module declares; a model of the three held with no
  read model declared; a commands/list.ts the module's commands/index.ts
  does not list. A second run writes nothing. Prints as
  add module, then the db:generate and db:deploy line and, on the run that
  writes the module on a role, the line give a user the role <role> with
  pnpm command auth.provision role <email> <role>, run again with the id it
  shows (psytogen add provisioning writes it)
```

`add agent [--access signed-in|role:<name>] [root]` adds, once a project with
auth and the flow worker (which agents exist and how each is configured are
data an admin records, never code), the module `Agent`
(`backend/src/modules/Agent/`, as `add module Agent` and `add entity Agent`
write a module, its
repository among them, and without `samples.ts` (its `decide` takes no
`create`) or `rule.ts` (its own, below), registered at its three
anchors, with its own `facts.ts`, `AgentConfigured { id,
persona, model, tools, delegates?, responsibilities?, callers?, by }` and
`AgentRetired { by }`, both named in `versions`, `decide.ts`, `state.ts`
(the fold, and `standingOf`, the one answer to whether an agent may be used:
`unconfigured`, `usable`, `retired`, or `unmodelled` where an agent type, or
`configure` once the project holds one, gives its models' names and the
configuration names none of them) and `core.test.ts`), an
agent's facts stored under `Agent:<id>` (`entityId` in its `facts.ts`, as
every module's are):
its services `configure`, `retire` and `list` (`services/`), each asking the
module's rule of its caller before anything is read, `admits` in its
`rule.ts`, written from `--access` (a caller holding the role it names, or,
under `signed-in`, any signed-in caller, whoever configured the agent), a
caller it does not admit refused in the words of its `REFUSED` (`the agents
are for a person holding the role <role>`, next `ask an admin for the role`;
under `signed-in`, `the agents are for a signed-in person`, next `sign in,
then call it again`), the same words whether or not the agent exists, its kind
`forbidden`; `configure` and `retire` take an `id` of at most 64 characters of
letters, digits, `_`, `.` and `-` (`AgentId` in `decide.ts`), `configure` at
most 64 `tools`, 64 `delegates` and 64 `callers`, each non-empty, an input
that does not
decode answered as every surface answers one (`BAD_REQUEST`, 400, exit 2),
each bound the project's own to change; `configure` and `retire`
record their fact through the repository's `append`, `by` the caller's user id
and never a field of the input, fenced at the `seq` of the `load` the service
made, a write another landed first in between answered `STALE` (`conflict`:
`CONFLICT`, 409, exit 1); `configure` reads each delegate it names through
`load` before `decide`, which refuses a retired agent, a tool, delegate or
caller named twice, a configuration naming no caller (`agent <id> would answer
no one: name its callers`), a caller holding a space or an empty part (`the
caller " role:staff" holds a space or an empty part`; each kept as written, no
form checked against a list), a delegate that is not usable (`the
delegate <id> is unconfigured`, `… is retired`) and, once the first
`add agent-type` has given `configure`'s `PROJECT` the project's model names, a
model they lack (`agent <id> would be unmodelled: the model "<model>" is not
among the project's models (<names>)`) or a delegate `unmodelled` by them;
until then any model is recorded; `invalid` (`BAD_REQUEST`,
400, exit 2), its words `decide`'s; `retire` refuses an agent that is not
there `not found` (`agent <id> is unconfigured`, next `retire an agent that
is configured`: `NOT_FOUND`, 404, exit 1), only to a caller the rule admits,
and one already retired `invalid`; each answers `{ id, seq }`, the `seq` of
the fact it staged; `list` answers every agent, by id, a page at a time in
the form `Journal/page.ts` holds (`{ before?, limit? }` answered
`{ items, next? }`, every page full, its `next` read from the rows), each
item `{ id, standing, model, role, tools, delegates, callers, by, seq }`,
`standing` the word `standingOf(state)` gives it, never its persona or
responsibilities (`get` reads one agent whole), read from `agents`' rows
by `listAgents`, a repository function of the read model
(`readModels/agents.ts`), so a store with no database, a test's memory
store, refuses the read in words, never answering an empty page; a tool name
no agent type offers is recorded as given, an `ask` offering only the tools
both the agent type and the configuration name;
and `get` and `follow` as `add flow` writes them (taking the agent's id,
as `configure` does), each offering the module's service of its name
(`services/get.ts`, `services/follow.ts`, from the flow set), which asks the
module's rule, `mayRead` in its `rule.ts` (`admits` itself), and reads
through the module's repository (`add entity`'s `load`, and `watch`, which
`add agent` writes with `ownerOf` while absent, as `add flow` does, and `Held`
and `next`, its read model's row and fold, as `add read-model` does); the five
procedures on `protectedProcedure`, the session's builder alone, whatever
`--access` names (a caller with no session `UNAUTHORIZED`), each offering the
service of its name, so a signed-in caller the rule does not admit is refused
by the service, in its words, on the typed call as on any other offer: a
route, an MCP tool, a command (`add surface Agent.<name> --binding … --offers
configure`; `add agent` writes the commands `agent.list`, which `psytogen
view` runs, and `agent.configure`, below) and an
agent's tool each
answer the same caller the same words, and the map draws each at its own
gate, the five `signed-in`, never narrower than they answer; `--access` writes
the rule (default `role:admin`); with no `--access` and `configuration.ts`
there, the access `rule.ts`'s `admits` line names (`rule(signedIn)` for
`signed-in`, `rule(hasRole(<ROLE>))` and the name `roles.ts` binds to
`"<role>"` for `role:<role>`), so a module written on `signed-in` or another
role keeps it; the rule's words are `@psytogen/flow`'s
([access](../topics/access.md), *A rule, in its words*): `admits`, its
`mayRead` the same rule, `REFUSED` naming the role through its name in
`roles.ts`, and who may talk with an agent, `mayTalk = rule(isListed)` and
`TALK_REFUSED`, which the agents' service `talk` asks;
`--access signed-in` keeps the open form and prints
`any signed-in user may configure and retire agents: --access signed-in` on
every run on it, named or kept: every signed-in caller then reads every
agent's whole configuration, its persona and instructions among them, through
`list` and `get`, the access the project chose;
a role's first use adds its name, `export const <ROLE> = "<role>";`, at
`backend/src/providers/procedures/roles.ts`'s `// psytogen:roles` and listed
in `ROLES` at `// psytogen:role-list` while absent
(`new` having written `ADMIN`), tested in `admin.test.ts` and
`entity.test.ts`, which find the role the rule admits by asking `admits` of a
person holding each role of `roles.ts`'s `ROLES` (none under `signed-in`), so a
project that moves the agents to another role changes that one line, with the
module's facts gate, and one that renames a role renames it in `roles.ts`
alone; `admin.test.ts` runs
`configure`, `retire` and `list` through the router and through `runService`
for a caller of every source, and `entity.test.ts` runs `get` and `follow`
through `runService` too, for a caller with no user, a signed-in caller holding
no role and one holding the rule's role, each answered or refused `REFUSED` as
the module's rule answers, nothing read for a caller it refuses;
`backend/test/integrated/Agent.agents.test.ts` runs `list` on Postgres for a
caller the rule admits and one it does not;
the read model `agents`, kept inline, as
`add read-model Agent.agents --from Agent --kept inline` writes a stored kind,
its tables `agents` (`persona`, `model`, `by`, `retired`), `agent_tools` and
`agent_delegates`, child tables replaced in `save` and cleared by their cascade,
the module's `tables` the three, its three models at `// psytogen:models` and
their migration `<stamp>_agents`, `agents.by` and `agent_delegates.delegate_id`
plain columns with no foreign key, each under a `/// relation:` note,
so the map draws both dotted;
`configuration.ts` (`configurationOf(store, id)`, the state folded by the
repository's exported `fold`, the module's one fold of a fact, on the store it
is handed, `undefined` for an id with no facts, an Effect on the store it is
given, importing nothing of `Journal`, so an agent type's flow may import it);
the agent's `callers`, the addresses an admin records with `configure` (a
recorded address no caller holds admits no one, and a configuration recording
none answers no one), from a shell `pnpm command agent.configure --as <user
id> '{"id":"<id>","persona":"<text>","model":"<model>","tools":[],
"callers":["signed-in"]}'`, each caller `user:<id>`, `role:<name>` or
`signed-in` (the command `agent.configure`, `commands/configure.ts`, offering
`configure` as every other surface does, so the rule decides who may: an
input it refuses, exit 2, is followed by that usage on stderr), which the
agents' service `talk`, written by `add agent-type`, asks wherever a message
enters the agent ([add agent-type](add-agent-type.md));
and the agents bullet at the briefing's `<!-- psytogen:runtime -->`, once;
refused, writing nothing, without auth (naming `--no-auth`), without the flow
worker (naming `add flow`), for an `--access` other than `signed-in` or
`role:<name>`, a module `Agent` whose `module.ts` holds no single
`// psytogen:module-tables` or whose `facts.ts` lacks the two kinds,
`configure`, `retire` or `list`, their declarations or the read model's with no
`configuration.ts` (with it, each piece present is the agents', left alone), a
declaration naming another thing, a read model `agents` another module declares
(read model names are one namespace on the map), a model of the three held with
no read model declared, or a model of another name mapping one of the three
tables, and,
with `configuration.ts` and
`rule.ts` there, an `--access` naming another than the one `rule.ts`'s
`admits` line names, or given where `rule.ts` holds no such line, `add agent
is refused, nothing written: backend/src/modules/Agent/rule.ts admits the
agents as <access>, and
--access <given> names another; the file is the project's and is never
rewritten: change its admits by hand, or run add agent without --access` (`by a
rule of its own` for `as <access>` where it holds no such line), so a module's
access is never moved in silence; the five moved to another builder by hand
are the project's own and left alone;
the run that writes the module on a role prints after its `db:deploy` line
`give a user the role <name> with pnpm command auth.provision role <email>
<name>, run again with the id it shows (psytogen add provisioning writes it):
the agents' procedures answer the role <name> alone`, `<name>` the role, and
no later run prints it;
a second run writes nothing.

See also: [the add commands](../topics/the-add-commands.md),
[access](../topics/access.md), [exit codes](../topics/exit-codes.md).
