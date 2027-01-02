# A project's telemetry

What a server counts and times, its metrics, and what it was doing meanwhile,
its [live traces](#live-traces), and where it sends both: a part of every
project with a server. Unset, it costs nothing: nothing is measured or traced,
no timer is set and no connection made.

## Turning it on

Four settings, named as OpenTelemetry names them, in `.env` on this machine and
on the host where it is deployed:

- `OTEL_EXPORTER_OTLP_ENDPOINT`, the address of whatever collects metrics and
  traces by OTLP over HTTP, JSON; `/v1/metrics` and `/v1/traces` are added to
  its path.
- `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, the traces' own address, taken whole,
  where it is another; given alone, no metrics are sent.
- `OTEL_TRACES_SAMPLER_ARG`, the share of traces sent, 0 to 1: 1 unless given,
  `0.1` for one in ten, `0` for none. A trace is sent whole or not at all.
- `OTEL_EXPORTER_OTLP_HEADERS`, the header that lets the server in,
  `name=value`, the value percent-encoded, a comma between two: a secret, never
  written to the log. On a host, set it as a secret variable. It goes to both
  addresses.

No other `OTEL_` setting is named here, though `OTEL_RESOURCE_ATTRIBUTES` is
read too, its pairs sent beside the project's name.

One that cannot be read stops the start, in one line that names it: an address
that is not `http` or `https`, or that holds a name or a password. The map draws
the gateway `Journal.telemetry`, which reaches the metrics and traces collector,
called at the server's start, with the four settings by name.

## When the metrics are sent

Every 15 s, in the background, the whole count since the server's start each
time, so one send missed loses nothing. A pause or a stop is sent as it begins.
As the server closes it sends once more, given 1 s, inside the stop's 60 s;
what that send does not deliver, at most the last 15 s, is lost.

A collector that is down, slow or refuses costs the server nothing but one line
in its log, `metrics: <address> did not take them: <why>`, and one when it takes
them again. After a failure the next try is a minute later. No start, request or
step waits for it. A redirect is not followed.

Each server is told apart by `service.instance.id`, new at each start, beside
`service.name`, the project's: add up the counters over servers.

## The metrics

Each with its form, its unit and its labels.

- `psytogen.request.duration` (histogram, seconds; `route`, `status`): the
  requests answered, and how long each took
- `psytogen.refusals` (counter, a count; `kind`): the calls refused by a
  service, a cap or a pause
- `psytogen.steps.started` (counter, a count; `flow`): the flows' steps this
  server's worker began
- `psytogen.steps.retried` (counter, a count; `flow`): the attempts of a step
  that failed and were left to another
- `psytogen.step.duration` (histogram, seconds; `flow`, `outcome`): the steps
  that ended, and how long each took, its attempts and their delays counted
- `psytogen.instances` (gauge, a count; `flow`, `state`): the flows' instances
  not over, in the whole database
- `psytogen.starts.unanswered` (gauge, a count; none): the worker's starts the
  database has not answered
- `psytogen.model.calls` (counter, a count; `flow`, `model`): the calls to a
  model that a flow's step recorded, or that a service a surface offers spent on
- `psytogen.model.tokens` (counter, a count; `flow`, `model`, `direction`): the
  tokens those calls used
- `psytogen.model.credits` (counter, a count; `flow`, `model`): what those calls
  cost, in the project's credits, as recorded: a cost corrected afterwards
  ([reprice](../commands/reprice.md)) moves nothing already sent, here or on a
  span, and is counted nowhere
- `psytogen.server.state` (gauge, a count; `server`): 1 at the state the server
  is in, 0 at each other
- `psytogen.database.answer` (gauge, seconds; none): how long the database last
  took to answer, as /health asks it

A duration is counted under fixed bounds, in seconds: 0.005, 0.01, 0.025, 0.05,
0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 300, 600. How many requests or steps
there were is that histogram's own count. A request turned away unsigned-in by
its route, before any service, is no refusal but a `4xx` of that route. A
page's follow is timed for as long as it stays open, up to five minutes, under
its own route.

`psytogen.instances` is one count of the whole database, so every server says
the same: read one, never their sum. A flow's cost and calls are added as each
step lands in its journal, by the worker that ran it. A call a service makes for
a surface, a corpus's search among them, is added as the service says what it
spent (`spend`), its flow `no flow`; one that says nothing is not counted here,
nor is one a command makes, though each is recorded in the store ([asks, tools
and cost](asks-tools-and-cost.md#a-call-nobody-reported)). Which step of a flow
it was is no label: `psytogen trace` says so.

## What a label may say

Each label takes its words from a closed list, and a word outside it is sent as
`other`. No person, address, id, path with an id in it, query or text can be
one.

- `route`: a route as the server mounts it (`GET /orders/:id`), a typed call by
  its name in the router, `a batch of typed calls`, an MCP tool's call as
  `POST /mcp <tool>`, or `no route`, which every page of an `ssr` client is.
- `status`: `1xx` to `5xx`. `outcome`: `completed` or `failed`. `direction`:
  `input` or `output`.
- `kind`: a refusal's, `forbidden`, `not found`, `conflict`, `invalid` or
  `unavailable`; `too many`, one past a cap; `paused`, a write refused while a
  deploy changes the database.
- `flow`: a flow or an agent type the server runs, by its name, or `no flow`,
  of a model's call alone. `model`: a
  model named in the project's `models.ts` or priced by Psytogen.
- `state`: a flow's instance, `open`, `running`, `retrying`, `waiting`,
  `failing` or `held`. `server`: `starting`, `ready`, `paused`, `degraded` or
  `stopping`, as `/health` words them but the last.

The project's own metrics are not sent by it: they would be held to no list.

## Live traces

A live trace is what a running server sends as it works. `psytogen trace` is
another thing with the same word: it reads one flow instance's whole journal
when asked, errors and ids in it, and sends nothing
([trace](../commands/trace.md)). To go from the first to the second, find the
instance whose `flow_started` holds the trace's id in its `trace`.

**What was sent cannot be taken back**: an erasure reaches the project's
database and files and no viewer. So a trace holds nothing of a person, neither
their words nor their id ([what a span may say](#what-a-span-may-say)), and may
go to any address.

One trace runs from a request to the last flow it started, over any number of
servers, restarts and days. A request is the server's: what the browser did
before it is in none, and each request of a page begins a trace of its own.
Each span, what it is read from, and all it may say:

- `<route>`, read from the request, as it is answered: `http.route`,
  `http.response.status_code`. `GET /health` has none.
- `service <name>`, read from the call of the service, as it ends:
  `psytogen.service`, `psytogen.outcome`, `psytogen.refusal`. It is under its
  request, an event for each call to a model the service says it spent on.
- `flow <name>`, read from `flow_started` and the fact that ends the flow:
  `psytogen.flow`, `psytogen.flow.version`, `psytogen.outcome`. It is under the
  service, or the step, that started it, and sent as the flow ends: a viewer
  shows its steps before it, and until then says that their parent is missing.
- `step <name>`, read from the step's first `step_started` and its
  `step_completed` or `step_failed`: `psytogen.flow`, `psytogen.step`,
  `psytogen.step.seq`, `psytogen.outcome`, `psytogen.tool`, `psytogen.model`,
  `psytogen.tokens.input`, `psytogen.tokens.output`, `psytogen.credits`. It is
  under its flow. A step that asked a model holds the model, its tokens and
  credits; a tool's run is marked `psytogen.tool`.
- `wait <name>`, read from `wait_started` and `wait_ended`: `psytogen.flow`,
  `psytogen.wait`, `psytogen.wait.kind`, `psytogen.wait.timed_out`. It is under
  its flow.

Its events are `model called`, `attempt failed`, `begun again`,
`answer misfit`, `answer lost`, `run failed`, `held`, `resumed`,
`guard refused`, and one may say `psytogen.attempt`, `psytogen.model`,
`psytogen.tokens.input`, `psytogen.tokens.output`, `psytogen.credits`.

A flow's spans are read from the facts its journal took, so none disagrees with
`psytogen trace`; a step's time is the metric's, but for one begun again after
the server's restart, which the metric counts from there.

A flow's `flow_started` holds, in the key `trace`, beside the input and never in
it, its trace: its `id`, the span it was started `under`, whether it is `sent`,
and a random `key` its own spans' ids are worked out with, which is never sent;
that is all that is written, and only where traces are. It is the journal's: an
erasure leaves it, a copy of the database holds it, and `psytogen history` shows
it. One the worker starts by itself, by a clock or a fact, has a trace of its
own, written so. One with nothing written, started by a command or a server that
sends no trace, or carried to a new version by `psytogen migrate`, has a trace
of its own from each server that runs it, another after a restart: an id worked
out from the instance's would tell it to whoever guesses it.
A signal is in the trace of the request that sent it, and the wait it ends in
the flow's. A flow ended from outside the worker, by `psytogen end`, a migration
or an erasure, sends no `flow` span: its steps stay under a parent the viewer
says is missing, and `psytogen trace` shows how it ended.

**A caller's trace is not joined.** The server makes every trace's id, and a
request's `traceparent` and `tracestate` are not read, written or sent on. A
trace's id is 16 bytes: a caller's are theirs to choose and could spell a
person's data, and the journal would keep them for good, where no erasure
reaches. So a client's or a proxy's own trace does not show the server's spans
under it.

Spans go every 15 s, or as 500 are waiting. At most 5,000 spans are held, and
one batch of them being sent. A collector that is down, slow or answers `429` or
`5xx` is one line in the log, `traces:` where the metrics' is `metrics:`, and
one as it takes them again; what it did not take is held and sent again with the
next. Past the most held the oldest is dropped, and what any other answer
refuses is too: a line says how many. The last send is made beside the metrics',
in the same 1 s.

## What a span may say

Its attributes come from the one closed list above, each held to what it may
say: a route, a flow and a model to the metrics' own words, a service to its
declared name, the rest to a number or a fixed word. A span's name is made of
the same words. Its ids are random, or worked out with a key that is not sent:
none is worked out from a person's id or an instance's alone.

A step's name is letters its code writes out, held so by the compiler and as it
runs, and what varies of it, a person's id or a day, is its `key`, which is
never sent ([the flow at run time](the-flow-at-run-time.md)): `step("mail", …, {
key: person })` is sent as `step mail`, and a timer alike. What stands in a
journal before the first `-` and is not letters alone, as in a step an older
release named, is sent as `*`. An offered tool's run is sent by the
ask's name and the tool's, `step turn/look`, and any other wait by the name its
flow's `waits` lists. `psytogen.step.seq` says which it is: the `seq` of its
`step_started` in the journal, where its key stands.

An error is that it failed, never its message. No prompt, answer, argument,
result, body, header, query, address, person, session, file name or instance's
id is sent.
