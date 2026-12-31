# `psytogen add surface`

## Usage

```text
  psytogen add surface <Module>.<name> --binding <binding> [options] [root]
                                   add a procedure, a route, an MCP tool, an
                                   agent's tool or a command offering a
                                   service, declared, and, but for an
                                   agent's tool, its test

add surface:
  <Module>.<name>       the module, as add module took it, and the surface
  --binding <binding>   trpc | http | mcp | agent | command
  --offers <service>    the module's service it offers; default the service of
                        its name, written while absent
  --kind <kind>         trpc: query | mutation | subscription; default query,
                        required to offer a service already there
  --method <method>     http, required: get | post | put | patch | delete
  --path <path>         http: the route's path; default /<key>/<name>
  --access <access>     trpc, http: anyone | signed-in | role:<r>; default
                        signed-in, anyone without auth; mcp: role:<r>
  --flow <Module>.<agent type>
                        agent, required: the agent type, of any module, whose
                        agents may be offered it
  root                  as add module; default "."
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

```text
add surface:
  <Module>.<name>       the module, as add module took it, and the surface's
                        name: a lower-case letter, then letters and digits, at
                        most 32 before pnpm install, any length after it; not
                        then, call or apply; a command's at most 32 always,
                        not index
  --binding <binding>   trpc | http | mcp | agent | command
  --offers <service>    the service of the module the surface offers, which
                        must be there (add service); default a service of the
                        surface's name, written while absent; on agent, the
                        surface's own name
  --kind <kind>         trpc only: query | mutation | subscription; default
                        query for the service the command writes, required
                        to offer one already there (mutation where it writes:
                        a GET reaches a query and a subscription); a
                        subscription offers a service answering a stream
                        (serveStream)
  --method <method>     http only, required: get | post | put | patch | delete,
                        in any case; the route is written upper-cased
  --path <path>         http only: the route's path, starting "/", no quote,
                        backtick, backslash, whitespace or "${"; default
                        /<key>/<name>, the key the module's router key
  --access <access>     trpc and http: anyone | signed-in | role:<role>;
                        default signed-in, or anyone in a project written with
                        --no-auth, which takes no other. mcp: role:<role>
                        alone (the tool's access is its endpoint's). A role is
                        asked in the service's rule, never at the gate: the
                        surface is the session's, and the service it writes
                        asks the role in the module's rule.ts, so every
                        surface that later offers it answers no wider; with
                        --offers, or on a service already there that does not
                        ask it, refused. A role is a lower-case letter, then
                        letters and digits, at most 16, and needs auth. Not on
                        agent (the person who started the conversation) nor
                        on command (the user --as names)
  --flow <Module>.<agent type>
                        agent only, required: the agent type whose agents may be
                        offered the service, its module and its name as add
                        agent type took them, the agent type of any module; a
                        name with no module refused
  root                  as add module; default "."
  The service: with no --offers, backend/src/modules/<Module>/services/
  <name>.ts as add service writes it (a route's taking no field and
  answering { ok: true }), while absent. trpc: <name>: <builder>.input(
  <svc>.input).<kind>(serve(<svc>)) at // psytogen:procedures in the module's
  router.ts, with its builder at // psytogen:builder-imports, serve from
  the offers' offers.ts and the service (as <key><Name>) at
  // psytogen:imports; its test in router.test.ts. http: the route in the
  module's routes.ts, its handler handle(<svc>), guarded by requireSession,
  registered in backend/src/wiring/server/app.ts; its test in
  routes.test.ts. Each: the declaration in surfaces.ts, its name and module
  alone (the map reads what it offers, its binding, shape, access, writes
  and reads from the code); a role adds its name to roles.ts and its rule,
  holds<Role>, to the module's rule.ts, each while absent, the service's
  test beside the service. A test asks the builder's or the hooks'
  refusals, a role's the service's, and the placeholder's answer where the
  service is the
  placeholder the command writes; none where it admits every caller and the
  service is another. With auth, a hooked route of a method other than get
  gains a test row: its session's cookie sent from an untrusted origin
  answers 401.
  mcp: the tool tool({ name: "<key>_<name>", service: <svc>,
  approval: true }) (no approval for a module's get as add flow writes
  it, a read) at // psytogen:tools in backend/src/wiring/mcp/tools.ts,
  declared as
  <key>_<name>Tool by the module Mcp in backend/src/wiring/mcp/surfaces.ts;
  on first use the module Mcp, layer wiring (module.ts, surfaces.ts
  declaring POST /mcp, tools.ts and mcp.ts, mounted in
  backend/src/wiring/server/app.ts), its path at // psytogen:modulePaths in
  backend/psytogen.ts, its unit test mcp.test.ts beside it, and with auth
  backend/test/integrated/mcp.test.ts and Auth's key services and their
  commands; on every tool, Mcp's bullet at the briefing's
  <!-- psytogen:runtime -->. agent: agentTool(<svc>, roleOf,
  { approval: true }) (unmarked for that get), at // psytogen:tools in the
  agent type's flows/<agent type>.tools.ts and the service, from its module's
  services/, and
  agentTool and roleOf where the file imports neither, at
  its // psytogen:imports; no declaration; a service asking a role as add
  service --access role:<r> writes it, its test
  flows/<agent type>.<svc>.test.ts beside the agent type, and a module's
  get as add flow writes it, that test and
  backend/test/integrated/<Module>.<agent type>.<svc>.test.ts. command:
  backend/src/modules/<Module>/commands/<name>.ts,
  run: (io) => perform(io, <svc>, (input, calling, store) =>
  runService(<svc>, input, calling, store)), its test <name>.test.ts (an
  input that is not one JSON argument exits 2, nothing run), its entry in
  the module's registry commands/index.ts; with the first command the
  modules Command (backend/src/providers/command/) and CommandRunner
  (backend/src/wiring/command-runner/), each path at // psytogen:modulePaths,
  the commands bullet, and the root package.json's command script, node
  backend/src/wiring/command-runner/main.ts, while it holds none (one held
  in another text printed to add by hand); pnpm command <key>.<name>
  '<input as JSON>' runs it. With auth and no
  backend/src/modules/Auth/sessions.ts, a tool and a module's first route
  are refused, nothing written, exit 2, and on trpc, http or mcp so is a
  project holding no backend/src/providers/offers/offers.ts, the offers new
  writes, and on command so is one with no root package.json, or one not
  JSON. A surface already declared writes
  nothing on the same binding; on another it is refused, except an mcp tool
  of a procedure's or a route's name. A route not yet declared is refused
  when a module's surfaces.ts declares its method and path (a parameter's
  name set aside, /a/:id being /a/:x), or a path ending /* it lies under,
  or it is the server's own (GET /health, /trpc, and /mcp once Mcp is
  written); the first tool, which writes Mcp, while a module declares
  POST /mcp. Refused and printed as add module. For mcp, while
  backend/package.json lists no @modelcontextprotocol/server, it is written
  there at 2.3.1, then "run pnpm install, to install the MCP provider's
  dependency written into backend/package.json:
  @modelcontextprotocol/server@2.3.1"
```

`add surface <Module>.<name> --binding trpc|http|mcp|agent|command [--offers
<service>] [--kind query|mutation|subscription] [--method <m>] [--path </p>]
[--access anyone|signed-in|role:<name>] [--flow <Module>.<agent type>] [root]`
adds a surface
of a module offering one of its services
([the service layer](../topics/the-service-layer.md)): a tRPC procedure, an
HTTP route, an MCP tool, an agent's tool or a command, each one line that
makes the service callable there and no logic of its own. Auth, which `new`
writes with auth, takes every binding as any module does: its `router.ts`,
composed under `auth`, holds `auth.me`. The service is the one
`--offers` names, which must be there (`backend/src/modules/<Module>/services/
<offers>.ts`; refused, writing nothing, exit 2, `--offers <name> names no
service of <Module>: no <file> (add it with psytogen add service
<Module>.<name>)`), or, with none named, a service of the surface's own name,
written as `add service` writes it while absent (a route's taking an input of
no field and answering `{ ok: true }`, the route's parameters, query and body
decoded by it and any other key dropped; a subscription's a stream); a service
of that name already there is offered as it is. A procedure not yet written
that offers a service already there, named by `--offers` or by the surface's
own name, takes `--kind`, since the command does not read whether the service
writes: refused without it, writing nothing, exit 2, `--binding trpc offering
<Module>.<service>, a service already there (<file>), needs --kind: mutation
where it writes, query or subscription where it only reads; a GET reaches a
query and a subscription, and a link on another site sends the session's cookie
with a GET`; `query` is the default only for the service the command writes,
which reads. A query, a subscription or a `GET` route offering a service that
writes is `write-by-get` in `check`
([declarations](../topics/declarations.md)). Each file imports the service
under the module's key and its name (`orderList`), so a file offering two
modules' services of one name holds each once. A procedure is
`<name>: <builder>.input(<svc>.input).<kind>(serve(<svc>))` (`serveStream` for a
subscription), its input the service's one schema; a route's handler is
`handle(<svc>)`, decoding the route's parameters, query and body by the
service's schema (400 naming what failed when they do not decode); `serve`,
`serveStream` and `handle` are the offers', in
`backend/src/providers/offers/offers.ts`, which `new` writes: each builds the
caller from the request's session and answers the service's refusal by its
kind, `FORBIDDEN` or 403 for one naming none, with its reason and what to do
next ([the service layer](../topics/the-service-layer.md); a project holding no
such file is refused on `trpc`, `http` and `mcp`, writing nothing, exit 2,
`add surface is refused, nothing written: backend/src/providers/offers/offers.ts
is absent, the offers every surface runs its service through, as psytogen new
writes it`). A service whose answer is a stream is offered by a
subscription alone: `serve` and `handle` take a service by the engine's
`Whole`, as the MCP
tools file's `tool()` does, so a query, a mutation, a route or a tool offering
one fails the project's typecheck, naming `a stream is offered by a
subscription (serveStream) alone`. The declaration in
`surfaces.ts` holds the surface's `name` and `module` alone: what
it offers, its binding, shape, access, `writes` and `reads` are read from the
code, the last two from the service's chain
([declarations](../topics/declarations.md));
`--access` chooses the builder or hook written, default `signed-in`, `anyone`
only under `--no-auth`; a role is asked in the service's rule, never at a
surface's gate: with `role:<role>` the procedure is `protectedProcedure` and
the route's hook `requireSession`, the session's, and the service written
asks the role in the module's rule before anything else, as `add service …
--access role:<role>` writes it ([add service](add-service.md)), so an MCP
tool or an agent's tool that later offers the service answers no wider; with
`--offers`, `--access role:<role>` is refused, exit 2, `--access role:<role>
with --offers is refused: a role is asked in the service's rule, never at a
surface's gate; give the service <name> the role in its module's rule.ts (as
psytogen add service <Module>.<name> --access role:<role> writes one), then
offer it with --access signed-in` (`then offer it` alone with `--binding mcp`);
naming no service, where its own is already
there and asks no `holds<Role>`, it is refused the same way, exit 2, nothing
written, `--access role:<role> on <Module>.<name>, a service already there that
asks no holds<Role> (<its path>), is refused: …`. A role adds its name,
`export const <ROLE> = "<role>";`, at `// psytogen:roles` and listed in
`ROLES` at `// psytogen:role-list` in
`backend/src/providers/procedures/roles.ts`, and its rule, `holds<Role> =
rule(hasRole(<ROLE>))` with `HOLDS_<ROLE>_REFUSED`, at the module's `rule.ts`'s
`// psytogen:rules`, each while absent, and the service's test beside it.
For a procedure, its test in `router.test.ts`, for a route, its test in
`routes.test.ts` (through Fastify's `inject`, with a fake `getSession` under
auth, read through the server's session reader: a hooked route of a method
other than `GET` gains a row sending the passing session's cookie from
`http://evil.example`, answered 401, where the project has
`backend/src/modules/Auth/sessions.ts`): each caller the builder or hooks
refuse, refused (a role's 403 or `FORBIDDEN` the service's refusal), and,
where the service is the placeholder the command writes
(written by it, or there already in the very text it writes), the caller they
admit answered the placeholder's answer; with `--offers`, or over a service of
another text (`add service`'s placeholder under a route, whose own takes no
input), the refusals alone, and no test at all where the surface admits every
caller;
`--method` is taken in any case and written upper-cased, the help naming it in
lower case;
`--path` starts with `/` and holds no quote, backtick, backslash, whitespace or
`${` (it is written into a double-quoted string, where the project's lint
reports a template's placeholder);
a name already declared on the same binding writes nothing, and on another
binding is refused, except an MCP tool of a procedure's or a route's name (a
tool declared as `<key>_<name>Tool` in `Mcp`'s `surfaces.ts`, trpc and http as
`<name>Surface` in the module's);
a route not yet declared whose method and path a module's `surfaces.ts` already
declares, under any name and in any module, is refused, writing nothing, exit 2,
`the route <METHOD> <path> is refused: <Module> already declares it in <its
surfaces.ts>`: two routes are one when their methods are equal and their paths
equal segment by segment, a segment starting `:` equal to any other so starting
(`/a/:id` is `/a/:x` to the server), or when a declared path ends `/*` and the
asked path starts with its text before the `*` (Auth's `/api/auth/*`); and so is
one of the server's own, `the route <METHOD> <path> is refused: the server's own
<GET /health | /trpc | /mcp> is in <backend/src/wiring/server/app.ts |
backend/src/wiring/mcp/mcp.ts>` (`GET /health`; any method on `/trpc` or under
`/trpc/`; any method on `/mcp` once `backend/src/wiring/mcp/mcp.ts` exists),
since the server stops at start on a route registered twice (`check` reports one
written by hand as `route-registered-twice`,
[declarations](../topics/declarations.md));
the first tool, which writes the MCP server and its `POST /mcp`, is refused
while a module's `surfaces.ts` declares `POST /mcp` (its path as above), writing
nothing, exit 2, `the tool <key>_<name> is refused: it writes the MCP provider,
whose route is POST /mcp, and <Module> already declares it in <its
surfaces.ts>; move that route, then add the tool`;
a client's pages, served from its web provider's not-found handler, refuse
nothing, and a route written by hand with no declaration is not looked for;
a role adds its name to `roles.ts` and its rule to the module's `rule.ts`.

`--binding mcp` adds the tool `tool({ name: "<key>_<name>", service: <svc>,
approval: true })` offering the service, its import at `tools.ts`'s
`// psytogen:imports`; the MCP server lists it by its name with the service's
description and its input's schema and runs the service for the request's
caller, so the tool's access is the endpoint's, and lists MCP's annotations
from the tool's approval ([a project's MCP
provider](../topics/project-mcp.md)); `approval: true`, as `--binding agent`
writes it, the typecheck demanding a mark on a tool whose service writes or
sends, but for a module's `get` as `add flow` writes it, a read, whose line
has no `approval`; with `--access role:<role>` and no
`--offers`, the service written asks the role in the module's rule, so the
tool answers only such a person and is drawn `signed-in admits role:<role>`;
the tool's line names its service and its approval alone. `--access` on
`mcp` takes `role:<role>` alone (`signed-in` and
`anyone` are refused: a tool's access is its endpoint's) and needs auth;
each tool is declared as `<key>_<name>Tool`, `module: "Mcp"`, in
`backend/src/wiring/mcp/surfaces.ts`, the module that serves it declaring it
(the module whose service it offers declares none);
on first use it writes the MCP server, the module `Mcp` in
`backend/src/wiring/mcp/`, layer `wiring` (`module.ts`; `surfaces.ts`,
declaring `POST /mcp`; `tools.ts`; `mcp.ts`, mounted in `app.ts`), its path at
`// psytogen:modulePaths` in `backend/psytogen.ts` and nothing in its `settings`
(the map reads the tools from `tools.ts`, the file `mcp.ts` imports them from:
[readers](../topics/readers.md)),
and writes its package,
`@modelcontextprotocol/server` at 2.3.1, into `backend/package.json` while it
lists none, then prints `run pnpm install, …`;
every MCP tool adds the provider's bullet at the briefing's
`<!-- psytogen:runtime -->`, once: short, with auth saying the endpoint needs a
session and how a client that is not a browser sends it, its detail in
[a project's MCP provider](../topics/project-mcp.md).

`--binding agent --flow <Module>.<agent type>` offers the service to the agents
of the agent type, of its own module or any other:
`agentTool(<svc>, roleOf, { approval: true }),` at `// psytogen:tools` in the
agent type's `flows/<agent type>.tools.ts`, for any service but a module's
`get` as `add flow` writes it, a read, offered `agentTool(<svc>, roleOf),` and
run at once for the person the agent acts for, and the service's
import, from its module's `services/` (`../services/<name>.ts` in the agent
type's own module, `../../<Module>/services/<name>.ts` in another), with
`agentTool` and Auth's `roleOf` where the file imports neither, at its
`// psytogen:imports`
(refused, writing nothing, exit 2, where no such agent type is written, `--flow
<Module>.<agent type> names no agent type: no <its tools file> (add it with
psytogen add agent-type <Module>.<agent type>)`, or the project holds no
`backend/src/modules/Auth/repository.ts`; a `--flow` with no module, `--flow
triage`, is refused naming the form); the tool's name is the service's, so
the surface's name is the service's (`--offers` naming another is refused),
and a service named as a tool the agent type already offers, another module's
`get` once one is offered, `delegate` or `navigate`, is refused naming where
(`the tool <name> is refused: the agent type <Module>.<agent type> already
offers a tool of that name (<where>)`), an agent type refusing two tools of one
name when it loads; it
runs through the service layer for the person who started the conversation,
their role read by Auth's `roleOf` when it runs, on the flow's own store, so
the service's own rule decides for each person the one agent serves, its
refusal the tool's answer that it is unavailable; an agent offers it once its
configuration names it. `approval: true` makes each call a request to the
agent type's approvers, run once granted (the engineer may change either
line's mark by hand; a `get` asking the module's `mayRead` whose text is not
the one `add flow` writes is offered marked, here or by `--binding mcp`, the
add printing one line saying so and where to remove the mark); a service
asking one rule of a
module's `rule.ts`, taken by name and called or handed a call, by its file or by
a relative `.ts` file it calls, through a namespace or a re-export too, another
service's own rule aside (a role service's `holds<Role>`, a flow's `get` or
`follow` its `mayRead`, Auth's `setRole` its `maySetRole`, a corpus's
`search` its `mayRead`), is named in the agent type's `RULES` by that rule,
`<name>: <Module>Rules.<rule>,` at `// psytogen:rules`, that `rule.ts` imported
whole while absent, so a request for it is answered by whom the rule admits; one
asking two or more, whose file defines two services, or reaching a `rule.ts`
whole, is named by none, the add printing one line on each run until `RULES`
names it, `RULES in <its tools file> names no rule for <name>: its service
asks <Module>Rules.<a> and <Module>Rules.<b>` (or `<its file> defines more
than one service`, or `its service reaches <that rule.ts> whole, not a rule
of it by name`) `; write <name>: <the one rule a request for it is answered
by>, at its // psytogen:rules`; one asking none is named by none, answered by
the person the agent acts for. Nothing is declared: the map reads an
agent type's offers from its code and draws each under the agent type as
`<Module>.<name>`, the module importing the service's; an offer naming no
service is `offer-unknown` in `check`
([declarations](../topics/declarations.md)). A service that asks a role as
`add service <Module>.<name> --access role:<role>` writes it, as written, is
given a test beside the agent type, `flows/<agent type>.<svc>.test.ts`: the
agent type's agent, on the memory store, its users `memoryUsers`, asking for the
call with `access` for a person holding no role; the request's rule the role; a
person holding it granting through Auth's `answer`, the call run once under
them; and the person the agent acts for, holding none, refused as for a request
that is not there (`UNANSWERABLE`), nothing written. A module's `get` as
`add flow` writes it, the agent type's module's or another's, is given two:
`flows/<agent type>.<svc>.test.ts`, on the memory store, each call run at once
for the person the agent acts for, read where `mayRead` admits them, refused
and nothing loaded where it does not, a delegate's for its parent's starter,
and `RULES` naming it by `mayRead`; and
`backend/test/integrated/<Module>.<agent type>.<svc>.test.ts`, on a database
of its own, each call run with the role the `user` table holds when it runs,
and one agent serving the record's owner and another person answering each by
their own rule, nothing of the record handed to the model where it refuses. A
service of any other text, none. The same
service offered by an agent's tool already there writes nothing.

With auth the provider's route carries the route hook `requireSession`,
`app.route({ method: "POST", url: "/mcp", onRequest: [requireSession], … })`,
read `signed-in` by the map: without a session it answers 401 and lists no
tool, and a signed-in caller is listed every tool; a tool's service refuses at
the call whom its rule refuses, its answer marked an error with the reason and
what to do next. The input is decoded once,
by the service's schema, the MCP library handing the service the decoded value.
The callers' session is the one the server's session reader answers
([access](../topics/access.md)), so a token's caller meets the rules a
browser's session meets. The first tool also writes the server's unit test
`backend/src/wiring/mcp/mcp.test.ts`, one text with auth or without (a fake
reader and services of the test's own: every tool of `tools.ts` listed
with its service's description and the annotations its approval gives, a
tool answering for the session's user, a tool's service run as a request from
the request's address, which the journal's store counts, a refusal answered an
error, a date sent as a string decoded once and answered, a service
failing on the server answered as `answered` gives a 500 and one stderr line,
a call past one of the journal's caps answered an error in the cap's words),
with auth
its integrated test
`backend/test/integrated/mcp.test.ts` (the server's own better-auth on a
database of its own: the session cookie's value, whole or before its `.`, sent
as `Authorization: Bearer <token>` with no cookie, and no header, each
answering 401 and naming no tool, the cookie from the base URL's origin listing
every tool; no answer to sign-up or to a sign-in carrying `Sec-Fetch-Site`, the
session cookie or neither carrying `set-auth-token`; an Auth-issued key listing
every tool; a user's keys listed a page at a time). It leaves
`backend/src/modules/Auth/auth.ts` alone. With auth the
first tool also writes Auth's key services `issueKey`, `listKeys` and
`revokeKey` under `backend/src/modules/Auth/services/` and plans
`auth.issueKey`, `auth.listKeys` and `auth.revokeKey` offering them, as
`add provisioning` writes `setRole` and plans `auth.setRole`; a second tool
writes nothing more for them. A client
that is not a browser sends `Authorization: Bearer <key>`, a key from
`pnpm command auth.issueKey --as <user id>
'{"user":"<user id>","name":"<key name>"}'`; a session token sent so is no
session ([a project's auth](../topics/project-auth.md)).

With auth, a project with no `backend/src/modules/Auth/sessions.ts` refuses
every tool and a module's first route (the add that would write its
`routes.test.ts`), nothing written, exit 2, `add surface is refused, nothing
written: backend/src/modules/Auth/sessions.ts is absent, and what it writes
reads it`: what they write would not typecheck there.

A command (`--binding command`) is
`backend/src/modules/<Module>/commands/<name>.ts` (`<name>` at most 32
characters, not `index`), one exported `command`,
`{ name: "<key>.<name>", run }`, its run
`(io) => perform(io, <svc>, (input, calling, store) => runService(<svc>, input,
calling, store))`, the service imported under its alias (`<key><Name>`):
`perform`, the engine's (`@psytogen/flow`), decodes the command's one argument,
JSON, by the service's schema and hands `runService` the decoded input, the
command's own caller, `{ source: "command", user }`, `user` the one `--as`
named with their role, or none, nobody signed in, so the service's rule decides
what a command may do, and the store the runner opened; it writes the answer as
one line of JSON, no line for a service that answers nothing, and exits 0, a
refusal as `<service>: <reason>; next: <next>`
on stderr with its kind's code (1 for `forbidden`, a refusal naming none, `not
found` and `conflict`; 2 for `invalid`; 75 for `unavailable`), and an input
that is not one JSON argument, or does not decode, one line, exit 2, the
service not run. Its test, `<name>.test.ts`, asks that an argument that is not
JSON, and two arguments, exit 2 and run nothing. Its import and entry go at
`// psytogen:command-imports` and `// psytogen:command-entries` in the module's
registry `commands/index.ts` (`export const COMMANDS`), written while absent,
where the map reads the command; nothing declares it (a `commands/<name>.ts`
the registry does not list is refused, writing nothing). On the
project's first command it writes two modules, each path at
`// psytogen:modulePaths`: `Command`, layer `providers`, in
`backend/src/providers/command/` (the `Command` type every module's commands
import, its `run` handed the engine's `CommandIo`), and `CommandRunner`, layer
`wiring`, in `backend/src/wiring/command-runner/` (`commands.ts`, every
module's registry at `// psytogen:registry-imports` and `//
psytogen:registries`; `main.ts`, the process's entry, in a project with auth the
form reading the user `--as <user id>` names with Auth's `userOf`, under
`--no-auth` the form refusing `--as`; `commands.test.ts`); the commands bullet
at the briefing's `<!-- psytogen:runtime -->`, once; and the root
`package.json`'s `command` script, `node
backend/src/wiring/command-runner/main.ts`, while it holds none (one held in
another text is left alone and printed to add by hand). `pnpm command
<key>.<name> [args]` runs a command and exits with its code; a name no module
lists writes `command: no command "<name>"; the commands are <names>`, exit 2;
`pnpm command --help` or `-h` writes `pnpm command <key>.<name> [args]; the
commands are <names>` to standard output, exit 0; each is answered with no
database read. For a command's line the runner opens the journal's store at
`DATABASE_URL`, wrapped by the modules' inline read models, registers the
modules' flows and hands both to the command (`io.store`, `io.flows`); the store
connects only when a command first touches it. The map draws a command as a
command of its module, its `offers` the service, `<Module>.<name>`, after its
name and in the service's `offered by`, so a service a command alone offers is
no `service-unoffered` ([a project's commands](../topics/project-commands.md)).

See also: [the add commands](../topics/the-add-commands.md),
[access](../topics/access.md), [exit codes](../topics/exit-codes.md).
