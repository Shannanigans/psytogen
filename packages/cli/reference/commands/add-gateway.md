# `psytogen add gateway`

## Usage

```text
  psytogen add gateway <Module>.<name> --reaches <system> [options] [root]
                                   add a gateway to a module, which its
                                   services reach outside by

add gateway:
  <Module>.<name>       the module, as add module took it, and the gateway's
                        name: a lower-case letter, then letters and digits, at
                        most 32, 26 with --delivers and 25 with --receives
                        before pnpm install; no word JavaScript reserves, nor
                        gateway
  --reaches <system>    the system outside the project it reaches: required;
                        one line of at most 64 characters, not blank, no
                        quote, backslash or control character, no dash or
                        space first, no space last
  --delivers            messages reach it by delivery: its delivery;
                        <name>Send, sending to
                        outside:<Module>.<name>/<destination>, <name>Outbox,
                        both asking the module's maySend. Needs the worker
                        (add flow)
  --receives <scheme>   its system calls it: its webhook, proving each call
                        to POST /<key>/<name> as the scheme signs, standard
                        (Standard Webhooks), stripe or github, under
                        <MODULE>_<NAME>_WEBHOOK_SECRET; <name>Receive,
                        deciding whether a call lands and what it hands a
                        person the project named, and its test. Needs a flow
  --mcp <tool>          an MCP server's tool, repeated: a service calling
                        each. Needs an agent type
  root                  as add module; default "."
  The gateway's file, backend/src/modules/<Module>/gateways/<name>.ts: one
  gateway(fn, { sends: true, reaches: "<system>" }) of @psytogen/flow bound to
  the name, a placeholder; the map draws it under the system it reaches.
  A file already there is skipped, never changed. Refused and printed as
  add module
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

`add gateway <Module>.<name> --reaches <system> [options] [root]` adds one
gateway to a module: one function reaching a system outside the project (an
API, a mail sender, a payment provider), marked by `@psytogen/flow`'s `gateway`
as a repository function is marked by `repository` ([the service
layer](../topics/the-service-layer.md)). Its file is
`backend/src/modules/<Module>/gateways/<name>.ts`, beside the module's
repository and services, exporting one `gateway(fn, { sends, reaches })` bound
to the gateway's name; nothing declares it, the map reads it from its code.

What it writes is a placeholder the outside system's call replaces:
`gateway((id: string) => Effect.succeed({ id }), { sends: true, reaches:
"<system>" })`, the object written a key a line as Biome prints it.
`sends: true` when its call sends something out of the project and
`sends: false` when it only reads. The placeholder sends, so it is written
`true`. `reaches` names the system, as `--reaches` gave it: the map draws the
gateway in that system's group, beside every other gateway naming it, and
`--reaches` is required, so nothing the command writes names a system the
engineer did not choose. A key or an address it reads comes from the
environment provider, `backend/src/providers/env/env.ts`. A service of the
module imports it (`import { <name> } from "../gateways/<name>.ts"`) and
yields its call (`yield* <name>(id)`): the map reads the import as a gateway
the service reaches, names it on the service's row (`gateways`) as a system
outside the project, and never walks its body, so a service reaching an
outside system through a gateway checks with no line, where one calling
`fetch` itself is a line of unread text ([readers](../topics/readers.md)).

No test file is written; a test replaces the gateway with
`replaceGateway(<gateway>, <double>)` around what it runs (the corpus's
`scriptedCorpus` is one), never through a surface, whose run is its own
([the service layer](../topics/the-service-layer.md)). A gateway of the name
already there is skipped, never changed; `written 0 · skipped 1`. The name is
refused when it is a word JavaScript reserves or `gateway`, the name the
gateway's file binds besides it; `--reaches` missing, blank, holding a
quote, a backslash, a control character or a line separator, starting with a
dash or a space, ending with a space, or longer than 64 characters
(`REACHES_MAX`, `packages/generator/src/add-gateway.ts`) is refused, so the
value is written between the string literal's quotes as given and nothing in
it ends the literal. Refused and printed as `add module`.

## A gateway that delivers

`--delivers` writes a gateway that messages reach by delivery rather than
by a service's call. Its file holds the gateway, taking a `Delivery` (the
message's `party`, `destination`, `name`, `payload`, `from` and `key`) and
answering an `Effect` that fails `Error` to be tried again or `LastAttempt`
to refuse the message for good, and, beside it, its delivery:

```ts
export const delivery = deliveryFlow("<Module>.<name>", <name>, {
	waits: { retry: { answer: "role:admin" } },
});
```

The delivery's name is the gateway's `<Module>.<name>`, every message to
`outside:<Module>.<name>/<destination>` started and taken by it in order, one
at a time, each handed to the gateway under the key
`outside:<Module>.<name>/<destination>@<seq>`, the same on every attempt, so
the outside system can drop a repeat
([the flow at run time](../topics/the-flow-at-run-time.md)). Its `retry` is
answered `role:admin` with auth and `anyone` without, as a flow's held run's
is. The module's `registration.ts` imports it as `<name>Delivery` and lists
it in `flows`, the registration and the composition's lines written where the
module has none, as `add read-model` writes them, so the worker runs it.

Beside it go `services/<name>Send.ts`, a service sending `text` to a
`destination` (``yield* Effect.orDie(stageMessage(`${TO}${destination}`, "text",
text))``, its `const TO = "outside:<Module>.<name>/"`), and
`services/<name>Outbox.ts`, answering where the caller's messages to a
destination stand: the first the caller sent not yet delivered, by `seq`,
`waiting`, `sending` or `held`, none when every one is delivered, read through
the Journal's `backend/src/modules/Journal/outbox.ts` (`outbox(party, caller)`,
a repository function over the engine's `outboxOf`, written while absent). A
surface offers either as it offers any service (`add surface <Module>.<name>Send
--binding trpc --kind mutation --offers <name>Send`); until one does, `check`
reports each `service-unoffered`, and a query or a `GET` route offering the send
is `write-by-get`, since the message it stages is a write of the journal's
`facts`. Each asks the module's rule `maySend` of its caller before anything is
read or staged, refusing in `SEND_REFUSED`'s words: `add gateway --delivers`
inserts both into the module's `rule.ts` while absent, `rule(signedIn)` with
auth and `rule(anyone)` without, and the map draws both services admitting what
the rule admits. A message's `from` is the party its caller sends as, never a
field of the input ([the store](../topics/the-store.md)): a signed-in person
sends as themselves and reads where their own messages stand, never another's
(`outboxOf` given the caller answers only what that caller sent); without auth
every caller sends as nobody and reads where nobody's messages stand. Who may
send to which destination, or an admin reading every sender's, is the project's
rule to write there. The outbox answers a message's `seq` and state, never its
text. An erasure of the person takes the text of what they sent, and what was
not yet delivered never is ([the store](../topics/the-store.md)). An agent's
tool offering the send is held as any tool's write: its message lands only once
a person grants the call's request, or its tool says `approval: false`, and the
delivery then hands it to the gateway, asking nothing more.
`gateways/<name>.test.ts` sends two messages and runs the delivery on the memory
store with the gateway replaced: one failed once is handed over again under the
same key, then the next; a `LastAttempt` is handed over once, its step fails,
and nothing is handed over again; with auth, a caller who is not signed in is
refused sending and reading, nothing written, and a person reads where their own
message stands and nothing of another's.

Nothing names the delivery twice: the map reads the gateway's delivery from
the `deliveryFlow` call bound to `delivery` in the gateway's file, and each
send from the service's `stageMessage` to a `TO` the file states
([readers](../topics/readers.md)). The map's text marks the gateway
`(sends, delivered)`, its card names the party it delivers to and who
answers its `retry`, and a `delivers through` connector runs from each
service that sends to it. `check` reports a delivery named other than its
gateway's `<Module>.<name>`, a send to an outside party no delivery takes, and
a delivery in another form as unread text naming this one
([declarations](../topics/declarations.md)).

Refused, nothing written: a project with no server, or no worker
(`backend/src/wiring/worker/worker.ts`, written by the first `add flow`);
the names `delivery` and `deliveryFlow`, which the file binds; a name
longer than 26 before `pnpm install`, its `<name>Outbox` a service name's
32; the gateway's file already there without its delivery; and
`<name>Delivery` already imported from another file in the registration.

## A gateway that receives

`--receives <scheme>` writes a gateway whose outside system calls the
project, its calls signed as `scheme` names: `standard` (Standard Webhooks),
`stripe` or `github`, chosen each time. After the gateway (and its delivery,
with `--delivers` in the same command) its file holds its webhook, the scheme
named there once:

```ts
export const hook = webhook("<Module>.<name>", {
	scheme: "<scheme>",
	secret: () =>
		Option.getOrUndefined(readConfig(<MODULE>_<NAME>_WEBHOOK_SECRET)),
	limits,
});
```

`limits` is the Journal's `limits.ts`; the secret is the config value
`<MODULE>_<NAME>_WEBHOOK_SECRET`, `Config.option(Config.Redacted(…))` at
`env.ts`'s `// psytogen:config`, read at each call, with its line, commented
and empty, in `.env.example`; while it is unset, or holds no bytes, every
call is refused. The module's `routes.ts` registers its route,
`app.register(receive("/<key>/<name>", <name>Hook, <key><Name>Receive))`, its
hook imported `{ hook as <name>Hook }` from the gateway's file, declared
`POST /<key>/<name>` in its `surfaces.ts`, the routes registered by `app.ts`
where they are not. The offers' `receive` counts the call by its address,
bounds its body, proves the bytes received as the scheme signs and runs the
service as the outside party `outside:<Module>.<name>/<source>`, the delivery
id under the gateway, `<Module>.<name>@<id>`, its key
([the service layer](../topics/the-service-layer.md)).

Each scheme is an HMAC-SHA256 under the secret, compared in constant time on
digests of equal length, of the exact bytes received:

- `standard`: `webhook-id`, `webhook-timestamp` and `webhook-signature`, one
  or more `v1,<base64>` apart by spaces, each of `<id>.<timestamp>.<body>`
  under the bytes of the secret `whsec_<base64>`; the timestamp within five
  minutes of the server's clock either way; the delivery id `webhook-id`.
- `stripe`: `Stripe-Signature`, `t=<seconds>,v1=<hex>`, one `t` and one or
  more `v1`, in lower-case hex (any other entry, `v0` and Stripe's debugging
  entries among them, never proves), each of `<t>.<body>` under the secret as
  Stripe shows it, `whsec_` and all; `t` within five minutes either way, where
  Stripe's own libraries refuse only the past side; the delivery id the
  event's `id`, read from the body proven, so a repeat of an event lands once.
- `github`: `X-Hub-Signature-256`, `sha256=<hex>` of the body alone under the
  secret as given the hook (`X-Hub-Signature`, SHA-1, never proves). GitHub
  signs no time and no header: `X-GitHub-Delivery` and `X-GitHub-Event` are
  not read, the delivery id is the body's SHA-256 in hex, so a captured call
  sent again, under any delivery header, lands nothing; a replay is refused by
  the key alone, and two deliveries whose bodies are the same byte for byte
  are one message.

`services/<name>Receive.ts` decides in its `run`, before the stage, whether a
proven call becomes a message, and picks by its `input`, whose decode keeps
only the fields it names, what the message carries. It stages to `user:<id>`,
a person the project named, never one the call asserts, under `key`,
answering nothing, so a repeat lands nothing and is answered 200,
and a reuse of the delivery id by another source is refused `conflict`, 409.
A call it does not take returns before the stage: 200, nothing written, so
the system stops retrying. The placeholder of each scheme:

- `standard`: takes `source` and `text`; lands the text to `PERSON`, a
  placeholder the engineer replaces with the person of the project the system
  reaches, since the call's body is the outside system's word (a field naming
  a person in it is dropped by the decode); nothing for no text.
- `stripe`: takes the event's `type` and, from `data.object`, its `id` and
  `metadata.user`, the person the project named when it made the object;
  lands `<type> <id>` for `payment_intent.succeeded` alone, and nothing for
  any other event or one naming no person or no object; its source `stripe`.
- `github`: takes `action` and `issue`'s `number` and `title`; lands
  `#<number> <title>` for an issue opened, to `PERSON`, a placeholder the
  engineer replaces with the person of the project the issues reach, since
  GitHub's call names none (a GitHub login is not a person of the project);
  nothing for any other event; its source `github`.

No placeholder takes a person from what the call asserts: each addresses
`PERSON` or, Stripe's, the metadata the project wrote on its own object, one
rule, so whoever holds a secret reaches the person the project named and no
other. The service asks no rule of its caller, the outside party the route
proved. Its test, `services/<name>Receive.test.ts`, runs the route with a
secret of its own and caps it states, signing each call as its scheme signs:
a call signed with another secret, one stale (a scheme signing a time), one
too large and one past its address's count each refused, nothing written; a
proven call landing one message from the outside party; its repeat landing
nothing (with `github`, under another delivery header); a call the service
does not take landing nothing, answered 200; with no secret set, or one of no
bytes, a call signed with no key refused.

The map reads the hook from the `webhook` call bound to `hook` in the
gateway's file, its scheme a string written in place, and the route from
`receive` in `registerRoutes`: an `http` surface `POST /<key>/<name>`, open,
whose caller is the gateway, drawn by a `calls in` connector from the
gateway's card, which says what it receives and its signing scheme, the
route's card the scheme it is proven by, its gate *a signature, not a
session* and who may call *whoever signs*; the text map marks the gateway
`(received as <publisher> signs)`; `diff` shows a scheme changed under the
gateway's `webhook`. `check` reports a webhook named other than its gateway's
`<Module>.<name>`, a surface of any binding, a command or an
agent's tool among them, offering a receiving service other than its route (it
would run it unproven), and a webhook with no scheme, another, or one not
written in place (a name, or an options object with a spread), or a `receive` in
another form, as a line
naming this one ([declarations](../topics/declarations.md)).

Refused, nothing written: a project with no server, or no journal
(`backend/src/modules/Journal/limits.ts`, written by the first `add flow`);
a scheme other than the three; the names `hook`, `webhook` and `limits`,
which the file binds; a name longer than 25 before `pnpm install`, its
`<name>Receive` a service name's 32; the gateway's file already there without
its webhook; the route declared by another surface.

## A gateway to an MCP server

`--mcp <tool>`, given once a tool, writes a gateway whose system is another
MCP server (the project's own, serving its tools, is
[a project's MCP provider](../topics/project-mcp.md)), and a service for each
tool, so an agent is offered the tool the one
way any service is offered: `add surface <Module>.<service> --binding agent
--flow <Module>.<agent type>`, each call asking the service's rule and, as
that line's `approval` says, a person's grant. Its file:

```ts
export const server = () => ({
	url: readConfig(<MODULE>_<NAME>_MCP_URL),
	token: readConfig(<MODULE>_<NAME>_MCP_TOKEN),
});

export const <name> = gateway(
	(tool: string, input: unknown) =>
		mcpCall(server, "<Module>.<name>", tool, input),
	{ sends: true, reaches: "<system>" },
);
```

The URL is `Config.Redacted` and the token `Config.option(Config.Redacted(…))`
at `env.ts`'s `// psytogen:config`, each with its line, commented, in
`.env.example`, read at each call: unset, the URL refuses every call in the
environment's words; the token, when set, is sent as a bearer. The URL is
`http:` or `https:`, as every address the project reads, and holds no user or
password; a redirect is never followed. `mcpCall`, of
`@psytogen/runtime`, speaks MCP's Streamable HTTP through the MCP SDK's
client, `@modelcontextprotocol/client`, at the version of the server
`add surface --binding mcp` writes: the command writes it into
`backend/package.json`, `pnpm install` installs it, and a project with no
such gateway installs none (`@psytogen/runtime` names it an optional peer).
Each call is a client and a session of its own, closed after. Psytogen's
request function is the one way out, to the URL alone: a `POST` of the
client's own request or notice, `initialize`, then `tools/call`, and the
`DELETE` that ends the session, a failed call's too; no stream opened by
`GET`, no OAuth, and a request the server sends of its own fails the call,
no reply let out. An answer streamed is read as its message arrives, and a
part not text is named `[<type> not read]`; a part MCP does not allow fails
the whole call. It reads at most
`MCP_MOST_BYTES` (1 MiB) of an answer and keeps at most `MCP_KEPT_BYTES`
(64 KiB) of its text, cut with a line saying so, before the service answers
it and the journal records it; a call takes at most `MCP_WITHIN` (60
seconds). It fails `unavailable` in words naming the gateway and the tool, a
server's own words cut to 200 characters, the token, the URL and its path and
query never in them nor in an answer, each `<redacted>`; an HTTP failure
names its status alone, and an answer MCP does not allow, a batch among
them, is `answered what is not MCP`. A `202` to a request, or a stream that
ends with no answer after an event carrying an id, is `answered no result`;
an answer holding notices alone, or a stream ending with no event, waits
out `MCP_WITHIN`. Listing tools reads at most 20 pages.

Each tool's service, `services/<name><Tool>.ts` (`search_pages` gives
`wikiSearchPages`), exports `TOOL`, the tool's name as its server lists it,
drawn as the service's `tool` on the map, so `diff` shows it changed,
and asks the module's `mayCall<Name>`, which `rule.ts` gains while absent,
`rule(signedIn)` with auth and `rule(anyone)` without, before it calls.
Its description and input are the project's, checked in, the model told
nothing the server lists: the command writes a placeholder of each, and
`backend/test/live/<Module>.<name><Tool>.test.ts` lists the server's tools
and fails naming each difference, the server's description or input given
as JSON, so the engineer copies it in and a server that changes a tool is
found by
`pnpm --filter ./backend test:live <name>`, never as a call runs. Its unit
test, beside it, replaces the gateway. Again with more tools, the
gateway is kept and each new tool's files written; refused, nothing written: a
project with no live run (`vitest.live.config.ts`, written with the models by
`add agent-type`), a gateway's file there not calling `mcpCall(server, …)`, a
tool's name not starting with a letter or holding other than letters, digits,
`_`, `.` and `-`, a service name past its bound, two tools of one service, the
name `server`, and `--delivers` or `--receives` beside it.

See also: [the add commands](../topics/the-add-commands.md),
[add service](add-service.md), [exit codes](../topics/exit-codes.md).
