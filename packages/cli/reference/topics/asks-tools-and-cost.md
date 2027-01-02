# Asks, tools and cost

## What the reader reads

A flow's `asks` are the `askUntil` calls (imported from `@psytogen/flow`) its
body makes, each `{ name, turns? }`, one given a `key` read `<name>-*`
(`askUntil("turn", …, { key: i })` reads `turn-*`), `turns` an `askUntil`'s
whole-number literal; its `offers` the elements of the `TOOLS` the `offer(…)`
around its `flow(…)` call gives, each a `tool({ name })`, its name, or an
agent's offer of a service, `agentTool(<service>, …)`, the service as a
surface's `offers` names it, `<Module>.<name>` ([the walk](the-walk.md)), each
sorted, absent when none is read; its `approval` each offer's `true` or `false`
written in place, a service under `<Module>.<name>` and a tool under its name,
keys in the offers' order, absent when none is read. An agent type's `approvers`
are who may answer a request for each offer but `access`, keys in the offers'
order, drawn from what each offered service admits ([a project's agent
types](project-agent-types.md)), and its `escalation` each offer's escalation
path, its rungs in order, where its tools file's `ESCALATION` states one.

An `askUntil`'s `shape`, written `shape: <Name>`, `<Name>` a `const` of the
flow's file made by `Schema.Struct({ … })` naming nothing but `Schema` (from
`effect`), is read onto its `ask` step as its `name` and that call's `text`,
so `psytogen diff` shows a change of a field; any other form, a struct naming
another `const` among them, draws the flow unread ([the walk](the-walk.md)).

A flow sighted with `asks` is drawn as an agent type (its asks, its tools and
its models, each `unchecked` when unread;
every flow draws its `starts` when read), declared by its
`defineFlow` line alone.

## Listings and replies

An `ask` lists the flow's offered tools names first, each its name and short
line, then `describe`, which answers one tool's `toMcp` entry;
`offer(flow, tools, { listing: "full" })` lists each instead as its `toMcp`
entry, its whole description and its input's JSON Schema
(`ListedTool.inputSchema`), and offers no `describe`, names first the default
(no option, `"names"` or `undefined`; another value dies at `offer`): the
listing is fixed for the instance: a full
listing is recorded on its first fact as `flow_started.listing: "full"` (by
`runFlow`, `startFlow`, `started` and `continueAs`'s copy;
the journal's `begin` stages the registered flow's), names first records none,
given or not, and every ask lists by the recorded form, an absent one names
first, whatever the definition now says;
the page's names and the server's cut narrow a full listing too
(`cut: []` lists nothing);
an input failing a listed schema is refused with the schema's message, its
`next` naming the listed schema;
an ask given `refuse`, a function of a listed tool's name answering a
`Refusal { reason, next }` (a kind it names is not recorded) or nothing
(`askUntil` passing it to every turn),
lists the same tools, and a call of a tool it answers for is refused in the
ask's own step with those words, after the name is found in the listing and
before its input is decoded, never run and never put to a person
(`describe` is never asked about; an answer whose `next` is empty dies); it is
asked only while the step runs, a resume and a replay answering from the
recorded choice;
what must pass before an ask's step runs is its flow's `may`, asked in that
step as in every step ([the flow at run time](the-flow-at-run-time.md));
and the Google adapter sends a listed tool's `inputSchema` as its schema
(Google's `parametersJsonSchema`), a tool listed without one
`{ "type": "object" }`.

A model's reply is a text, one call or several (`ModelReply`'s
`{ text, provider? }`, `{ tool, said? }`, `{ tools, said? }`, each call a
`ModelCall { name, input, id?, provider? }`, `provider` the provider's own data,
carried verbatim and never read, and `said` a `Said { text, provider? }`, the
text the model wrote beside its calls, which the Google adapter gives for a
text that is not `""`), and
`ask` is given a `prompt` or `messages`:
it records a text as `model_answered { text, provider? }`, one call as
`tool_chosen { name, input, id, provider?, said?, approval? }` (`id` the
call's, else `<ask>/<tool>`), a lone refused call as
`tool_refused { name, reason, next, input, id, provider?, said? }` (`id` the
call's, else `<ask>/<tool>`), and several calls as
`tools_chosen { calls, said? }`, each
`{ name, input, id, provider?, refused?, next? }` in the reply's order (`id` the
call's, else `<ask>/<tool>#<k>`), a refused one keeping its reason and `next`
and never run, `said` recorded as the reply gives it and absent when it gives
none;
each call not refused runs in the reply's order as `<ask>/<tool>#<k>` (`k` its
position from 1;
a lone call `<ask>/<tool>`), its result `tool_called` or `tool_unavailable` with
the choice's `id`, and `ask` answers several as `tools_called { calls, said? }`,
derived from the recorded results, a lone run's answer carrying the choice's
`said` after its `provider` (a run step's own `tool_called` records none);
a tool's `run` may answer `answered(output, { reads?, cost? })`,
recorded on that run step's `step_completed` as any step's `reads` and `cost`,
`tool_called.output` the output, on every path (`ask`'s run, each call of
several, `runGranted`'s), never on `tools_called`; what the run writes it stages
(`stage`) on a unit of work of its own, handed to the run step's
([the service layer](the-service-layer.md));
`answered` dies on an empty `reads` entry or a `cost` without `model`, `reason`,
`answered`, `input` or `output`, on `reads` that are not a list and on an
output already answered;
`answered(unavailable(…), …)` records `tool_unavailable` with them;
the cost is recorded as given (a count that is no finite number stored `null`),
its `credits` spent against a `priced` budget as any step's;
`Answered`, as `Unavailable`, is a value a `run` succeeds with;
a tool's `run` is given its input alone and may require no service (requiring
`FlowContext` fails the type check); it reads who started the flow from the
flow's context as an optional service, `Effect.serviceOption(FlowContext)`,
which requires nothing, answers none outside a flow, and inside one holds the
first fact's `by`, the same on every resume, and a hand-written `tool()`
doing so is a line of `psytogen check` naming `agentTool` (*Approval*); a
service offered to an agent type by `add surface --binding agent` is offered by
`agentTool`, and reads its caller as any service does ([add
agent-type](../commands/add-agent-type.md)); `askUntil` sends each earlier turn
as one `model` message (a text part, or every call with its id and `provider`,
opened by a text part of the answer's `said`, its `provider` kept, when it holds
one) and, after calls, one `tool` message of every result by id, a lone
refusal's as any call's, its `said` opening its `model` message.

`ask` and `askUntil` take `temperature`, a finite number of at least 0, and
`maxOutputTokens`, a whole number of at least 1, each on the request
(`ModelRequest` and `RouteRequest`) after `instructions` only when given,
`askUntil` passing them to every turn, and die before any step on another
value (`ask <name>: temperature must be a finite number of at least 0, not
<value>`, `… maxOutputTokens must be a whole number of at least 1, …`); neither
is recorded, and the Google adapter sends each as the SDK's setting of that
name, to `generateText` and `streamText`, only when the request holds it.

`askUntil` makes at most `turns` asks, and stops short of them after an
`ask_refused` or once `until(answer)` is true, by default at a text answer.
`until` is a pure function of the answer: a resume and a replay ask it again on
the recorded answers.

An `ask` given no `tools` lists none, every call it is answered with refused
as not offered. `ask` takes `budget`, `{ spent, most }`, a budget of its own
priced in place of the flow's `priced` one: once `spent` has reached `most`
its step records `ask_refused { reason: "budget", spent, budget, next }`, no
model called and the flow's budget not asked; a `most` of `undefined` bounds
nothing. Each is a finite number of credits of at least 0 in a flow `priced`:
another, or a budget of its own in a flow not priced, dies before any step,
naming it (`ask <name>: its budget's most must be a finite number of credits
of at least 0, or undefined for none, not <value>; …`). The call that crosses a
budget, the flow's or its own, is made and recorded, and asks run at once may
each pass one that their costs together cross. `askUntil` takes no
`budget` and must be given `tools`. A body that keeps such a budget beyond one
journal hands it on as it closes: `continueAs(input, { handing: { <step>:
<before> } })` writes on the next segment's `flow_started`, as `handed`, what
the step spent in this one beside `before`, and the ask there counts it, its
`spent` 0. A migration refills no budget: the segment it opens counts, by the
step's name, what that step spent in the segments before, whether its answer is
carried, cut away or was never recorded ([the flow at run
time](the-flow-at-run-time.md)). A flow at an agent's party id, `agent:<id>` or
a later segment of it (`agentAt`; a step's child or a fork's copy is no agent),
is never refused for a budget, its own or the flow's: its ask records nothing
and fails `Spent { step, spent, budget }` from inside its step, which the worker
holds at once, `flow_held { reason: "budget", step }` ([the flow at run
time](the-flow-at-run-time.md)), the hold's and the run's `error` its words,
`ask <step>: <spent> credits spent of a budget of <budget>, the flow's or the
ask's own, so the model was not called; next: give the flow or the ask a
larger budget, or, where a worker held the flow, signal retry to begin its
spend again`, as the worker's line, the trace, the Instance screen and an eval
run's error show it. A `retry` resuming that hold begins the spend
again: the flow's spend is counted from the `seq` of the latest `flow_resumed`
whose hold is `budget`, and a step such a hold named counts its own from the
latest that named it, whatever other step is held and resumed after it, its
budget's `spent`, and what was handed on to it, read as 0 and its misfits before
the resume as none, so an ask with a budget above 0 calls the model before it
can hold again; a budget of 0 holds it again at once. A migration after the
`retry` keeps that: the step's spend goes on from the resume alone. The
resume is read in the one scan of holds and resumes that gives a step its
attempts afresh (`lifecycle.ts`), no second record of what was spent.

Each adapter keeps the AI SDK's retries: `googleModel`, `googleEmbedding`,
`xaiModel` and `languageModelAdapter` take
`maxRetries`, a whole number of at least 0 (another value dies at the factory,
naming it), by default `DEFAULT_MAX_RETRIES`, the SDK's own 2, passed to
`generateText`, `streamText` and `embedMany` explicitly so a bump of the SDK
cannot move it: a request the provider refuses as retryable (a 408, 409, 429
or 5xx) is tried again that many times inside the ask's one step, waiting what
the provider's `retry-after-ms` or `retry-after` asks (under 60 s), else 2 s
then 4 s, every try inside the step's timeout and none of them a fact on the
journal, so a failed run of a retried request stands for up to three;
`maxRetries: 0` makes each failed request one failed run, counted, delayed and
held by the worker as any.

`googleModel`, `googleEmbedding` and `xaiModel` take their key as `apiKey`, a
function answering it held `Redacted`, required and asked at each call, so a key
set after the factory ran counts and none is held in the clear. The adapter
never reads the environment. A key function that throws fails that call
`ModelCallFailed` with its message; one `apiKeyProblem` refuses fails it with
`the key is empty`, or with `the key holds a space, a line break or another
character outside visible ASCII (! to ~); give it as the provider issued it`, no
request made.

`xaiModel({ model?, apiKey, maxRetries? })` asks xAI's Responses API, by default
`DEFAULT_XAI_MODEL`, `grok-4.3`, and is held to the model contract as
`googleModel` is. Every request says `store: false`, without which xAI keeps it
and its answer. xAI takes a JPEG, PNG, WebP or ICO image inline and no other
kind of file: another, a PDF among them, is sent as the line `[a file this model
cannot read: <kind> of <n> bytes]` in its place, so the call goes on and the
model can say so. `@psytogen/model` supplies no embedder of xAI's: its price
list names no embedding model, and `@ai-sdk/xai` has none.

`languageModelAdapter(model, { maxRetries?, apiKey?, providerOptions?, usageIn?
})` is the adapter over any language model of the AI SDK, another provider's
among them. `apiKey`, held `Redacted`, is written `[the key]` wherever a failed
call's reason repeats it, as each supplied adapter does with its own.
`providerOptions` is sent with every request, by the provider's name;
`usageIn(chunk, model)` reads the counts one raw chunk of the provider's stream
reports, without which a stream that breaks tells none ([A failed call's
cost](#a-failed-calls-cost)). The provider's package must be of a version whose
own `@ai-sdk/provider` is the one `@psytogen/model`'s `ai` has, `4.0.31`: a
later one's models do not compile against it.

`@psytogen/model`'s `developmentModel()` is a `Model` for running with no
provider's key: id `DEVELOPMENT_MODEL`, `development`; every request answered at
once with no network call by a text opening with `NOT_A_REAL_MODEL`
(`[development model: not a real model, it calls no tool and costs nothing]`)
and repeating the last `user` message, `You said: "<text>"`, its usage
`{ model: "development", input: 0, output: 0 }`, so an ask through it is priced
0 by any rate and records `answered: "development"`; its `stream` emits that
text whole. It calls no tool and passes no case of the model contract that
asks for one. A generated project answers from it, and from the scripted
embedder under the id `development`, where the key of the provider asked is
not set and `NODE_ENV` is exactly `development`, and refuses anywhere else
([a project's agent types](project-agent-types.md)).

## An answer of a stated shape

`ask` and `askUntil` take `shape`, an Effect `Schema` of an object, `askUntil`
passing it to every turn. The request carries its JSON Schema,
`ModelRequest.shape` (and `RouteRequest.shape`), written as a tool's
`inputSchema` is; Google's adapter sends it as the response format of the
SDK's text output, which the provider sends as `responseJsonSchema`, and
answers the text unparsed, streamed in its pieces. Inside the ask's step a
text answer is read as JSON and decoded by the shape: one that reads records
`model_answered { text }` and its `cost` as any answer does, and the ask
answers it with `value`, typed by the shape; one that does not fails the step
`AnswerMisfit`, no answer recorded, a failed run counted as any other and the
next run asking again, with no retry of its own: `ask <name>: the answer of
<model> does not read by its shape: <issues>; the call used <n> input and <n>
output tokens; next: …`. Once the step has failed, `ask` records the call's
cost as `answer_misfit { step, cost }`, the `cost` the answer would have
recorded, once a call, whatever the body then does; it is no answer and no
move of the flow. The spend sums it as it sums a `step_completed`'s, so under
`priced` the next ask is refused for its budget once spent, in the budget's
words, an agent at its party id held `budget`, and an ask's own budget counts
its step's misfits beside its `spent`; the
condition's cost and the Instance screen's count it a call, the trace draws it
as an event `answer_misfit` on the ask's span with the cost's attributes, and
a replay and an eval pass over it and ask nothing. With no budget a model
that keeps missing costs one call a run, each recorded, five before the flow
is held. A call whose answer is taken records its cost as before, and any other
billed call `answer_lost` ([A failed call's cost](#a-failed-calls-cost)).
`<issues>` names at most three, each `<path>: <message>,
given <value>`, or `it is not JSON, given <text>`, each given cut at 40
characters, then `and <n> more`. An answer of calls is decoded as before and
carries no `value`. Every later run, a replay and an eval decode the recorded
text again and ask nothing; a recorded answer the shape no longer reads fails
`AnswerUnread`, as a recorded signal's payload fails `PayloadUnread`: `ask
<name>: its recorded answer does not read by its shape: <issues>; next: give
the ask a shape that reads it and signal retry, or end the flow`. A shape
that describes no object dies before the call: `ask <name>: its shape must
describe an object, not "string"; next: give it a Schema.Struct`.

The model contract's case (h), `shaped`, asks with (b)'s tools offered, a
shape of `city` and `country`, each a string, and a prompt naming neither,
and fails a text that is not JSON of it, so a model that ignores a shape, or
a provider refusing tools beside one, fails the contract. The scripted model
answers its script; the development model answers JSON of the plainest value
the shape admits (each required property, every string its words, a number 0
or the bound nearest it, `false`, a list of its fewest items, the first of an
`enum` or a union), a pattern or a length unmet, which the ask names.

## A person's files

A `user` message may carry `files`, each `{ by, sha256, mediaType, size }`:
the party that sent it and the file as its message's fact names it, never
its bytes or its name. The agent type's `message` wait takes `files`, each
`FileRef`, and its turn's `user` message carries them with `by` the party
the engine recorded as the message's sender, never one its payload names;
a message carrying files that no party sent is passed over. Both
generated `send`s take `AgentTypeMessage` and ask `filesProblem` before
they stage it: in a project that keeps no files a payload naming `files`,
whatever they hold, is refused in the words `a message sent here is its
text alone, never files`; where `add files` ran, `Files.held` answers the
files only once each is kept under the caller's own id with its size and
kind, any other refused in the same words whoever keeps it
([add files](../commands/add-files.md)). Acting for
itself, an agent's one memory sends a person's files with every later
call, whoever's message it answers, as it sends their words. An agent
type's call, a turn's or its close's summary's, sends the files of its
messages within the project's `MAX_ASK_FILE_BYTES`
([its limits](project-limits.md)), the newest message's first: the file
that would pass it and every one before it is never read, and its message's
text ends with `FILES.unsent`'s line naming each by its kind and size, the
bound and that the sender may send it again; nothing of the choice is
recorded, so a replay and an eval's run forward make it again from the
facts.
A live ask refuses a hash that is not 64 lowercase hex before any read,
reads each file through `Files`, a reference the run is given as `files`
(`runFlow`, `runWorker`), checks the bytes' SHA-256 against the hash and
sends them inline, the request's `user` message holding each as a part
`{ type: "file", mediaType, bytes }`. A file `Files` reads `erased` is
sent as the line `[a file that has been erased]` in its place, its hash
recorded on the ask's `step_completed` as `erased`. A hash refused, a read
that fails, or bytes of another hash fail the step `FileUnread`:
`ask <name>: the file <sha256> was not sent: <words>; next: retry the flow
once the project's file store answers, or end it`, the hash and the
store's words each at most 200 characters, the words in one line, and words
carrying their own `; next:` followed by `, then` and that next; nothing is
sent and nothing recorded. A message naming a file with no `Files` in force
dies naming it. A replay and a resumed run answer a recorded ask from its
fact and read no file. Google's adapter sends each file as inline data, and a
media type the provider refuses fails the call `ModelCallFailed`, so no
fallback is asked; xAI's sends an image it takes so, and tells of any other; the
development model names each by its media type and size. The model contract's
case (i), `image`, sends a 16 by 16 PNG of one red beside a prompt asking its
colour, and fails a text that does not name `red`.

## A model's fallback

A model of a `routed` model's models may name, in order, the others that
answer when it is unavailable: `fallback(<model>, "<name>", …)`, written where
the models are named, the project's `providers/models/models.ts`:

```ts
export const MODELS: Readonly<Record<ModelName, Model<Error>>> = {
  default: fallback(on(google, DEFAULT_MODEL), "steady"),
  steady: on(xai, DEFAULT_XAI_MODEL),
};
```

with each name in `MODEL_NAMES`, each priced by its adapter. So every ask routed
to `default`, a flow's or an agent type's, falls back alike. `fallback` keeps
the model's own properties, getters included, and throws on no name, on a
name given twice and on a model that falls back already; `routed` throws on
a name it does not hold, on the model itself, and on a model that falls back
itself, so a chain is the one list and cannot loop; an ask of a lone model
that falls back dies before its call. Every model passing the model contract
answers its every case, so any may answer for another, tools, a shape and a
stream included; one with no `stream` is called. The one failure that falls
back is `ModelUnavailable { reason }`, its reason, as a `ModelCallFailed`'s,
the SDK's error cut at 200 characters, which an adapter fails where the
last error the provider answered is one the SDK marks retryable (a 408, 409,
429 or 5xx, or no connection; or one of those told by the event that ends a
stream, which is not tried again inside the call), the same it tries again
`maxRetries` times
first, waiting 2 and then 4 seconds, or what the provider's `retry-after`
asks under a minute; a bad request, a refused key, an answer it cannot read,
a misfit of a stated shape, a refusal, a spent budget and the step's timeout
fall back to nothing. Every model the call may be put to must have a price
before it ([A price that is not known](#a-price-that-is-not-known)); no call's
cost is estimated before it. Inside the one
step, under its timeout, each model is asked in turn while the one before is
unavailable; the answer's `cost.model` is the model that answered, priced at
its own rate, and `cost.failed`, `[{ model, failure }]`, each that failed
before it with its reason cut at 200 characters, absent when the first
answered. A replay, a resume and an eval read it from the fact and ask
nothing. Every model unavailable fails the step `ModelUnavailable`, its
reason `each model is unavailable: <name>: <reason>; …`, each model in order
with its reason cut alike, no answer recorded, a failed run as any other, its
`run_failed` worded by that reason alone, as a `ModelCallFailed` is by its
own: the next run starts again at the first, its tries waited again, and the
fifth holds the flow. A model that streamed a piece does not fall back: its
failure fails the step as a stream that fails does, the pieces told staying
told, and the step run again tells its pieces from the first. A piece is told at
once and a fact as it is read from the store, so a step's first piece may reach
a follower before the fact of the step before it. The map draws `fallback`, each
model's names in order, on every flow with `models`, and `diff` compares them by
place. The trace reads `cost.failed` as `psytogen.model.failed`, its JSON text.

## A failed call's cost

A call the provider billed whose step recorded no answer is `answer_lost
{ step, cost }` on the flow's journal, one fact a call, its `cost` in the form
of a `step_completed`'s. Every reader of cost reads it as it reads an
`answer_misfit`: the flow's budget and an ask's own, the condition,
the Instance screen, the trace (an event `answer_lost` on the step's span) and
an eval; it is no answer and no move of the flow, and a replay passes over it.
A step records one where its commit is refused, by a statement, the store or
the flow's fence; where a service it ran, or an agent's tool ran, called
`spend` and the step then failed, or answered without that cost; where code of
it asked a model of the project's ports and reported no cost at all, below;
and where a model's stream broke, or was cut by a timeout or an interruption,
after its first piece. A billed call a fallback then answered is recorded before
the answer. Two holders that each made one step's call were each billed for it,
and each cost is recorded: the one's on its `step_completed`, the other's lost.

The `cost` of a stream that broke, or was cut, holds the last counts the
provider had reported by then, which may be fewer than it billed: a model tells
them as they come through `UsageSoFar`, the Google adapter from the
`usageMetadata` each chunk of its stream holds, xAI's from the `usage` of the
event that ends one. A provider that reports its
counts only at a stream's end has given none by then, nor has a model that
does not tell them: `input` and `output` are 0, no credits charged, and
`clamped` holds them `null`, the form of any count the provider did not report,
and the worker tells `count-missing`. Such a call spends nothing of a budget,
which therefore stops no loop of them: the fifth failed run holds the flow, or
the step's last attempt fails it, and a body that catches the failure and asks
again under another name is bounded by itself alone. A call that ended having
told no piece and reported no usage records nothing.

It is written in an append of its own once the step's has been refused, fenced
at the journal's head, and where another writer moved the journal, after
whatever is there, the flow's end among them, so no fence refuses it
([the flow at run time](the-flow-at-run-time.md)). A commit whose store failed
without saying whether it landed is looked for first, and nothing written where
it did. What is not recorded: the calls of a process killed between their
answer and that append, or before the answer, one step's at most for each step
then running; one whose record the store refuses too, the failure's words then
naming its cost; one made outside an ask that failed, billed by its provider or
not; one made through no model or embedder of the project's ports and reported
by nobody; and, against a budget, one recorded on a segment after it closed into
the next, which starts from the spend it was handed.

## Cost

An ask's model call records `step_completed.cost { model, reason, answered, at,
bound?, input, output, cached?, credits?, failed?, clamped? }` (`at`, the UTC
instant it is priced at, and `bound`, `{ adapter: "model.xai", model:
"grok-4.3" }`, the adapter and the model id its name was bound to, which the
development model has none of, are what it is priced again by; `failed`:
[A model's fallback](#a-models-fallback); a call whose answer misfits its shape,
the same on `answer_misfit.cost`: [An answer of a stated
shape](#an-answer-of-a-stated-shape)), its usage clamped to the contract
first (each count a finite number of at least 0, else 0;
`cached` at most `input`), `input`, `output` and `cached` the clamped counts and
`clamped` the counts as the model reported them, `{ input, output, cached? }`,
only when the clamp moved one (the trace's `psytogen.tokens.clamped`, the
condition's `cost.clamped` count;
a count the provider did not report reaches it as not a number, an adapter's
answer for an `inputTokens` or `outputTokens` left undefined, or for both 0, as
the SDK gives a reply of xAI's without them, never a
failure after the request was billed, so it is recorded 0, no credits charged
for it, with `clamped` holding it, which the store keeps `null`: the trace
draws `psytogen.tokens.input: 0` and that `clamped`, not
`psytogen.tokens.unknown`, and the eval's swap check prices the recorded counts,
understated, a stated limit, its `CheaperModel` refusal then saying so
(`…credits at the recorded usage, its input count not reported and priced as 0,
as its cost was recorded`); the worker tells each such step as it lands,
`count-missing { id, step, model, missing }`, the generated worker one stderr
line, and `@psytogen/flow` reads them back: `missingIn(cost)` names the counts
of `cost.clamped` that are `null`, `NaN` or an infinity, `input` before
`output`, `missingCountsOf(facts)` the raw facts' entries, each
`{ flow, step, seq, model, answered, missing, answer? }`, and
`missingCounts(store)` every one on Postgres with their `count`, in one
statement over the facts of the kinds that hold a cost, an eval's
fork in the database counted as recorded;
an answered call's output is the `result` of the fact at `(flow, seq)`, its
`text` or its calls' `input` and `said`, and its input, never recorded as one
piece, is estimated from the flow's facts below that `seq`: `flow_started`'s
`input`, `listing`, `cut` and `from`, each earlier `step_completed.result`, the
last `step_completed.instructions` at or below it and the signals on
`<flow>/inbox`), `cached`
the input tokens the provider read from its cache (the Google adapter's
`inputTokenDetails.cacheReadTokens`, only when above 0), priced under `priced`
from the clamped counts by its rate ([A rate](#a-rate)), as the eval's swap
check prices a recorded usage, and beside it, as
`step_completed.instructions`, the instructions the ask was given, only on a
step that called the model and only when they differ from the last the flow's
visible journal records (an ask given none after a recorded value records
`instructions: null`, read as none, so a later ask given none records nothing
and one given a value records it;
the trace reads a `null` as `psytogen.instructions.none: true`, no
`psytogen.instructions`, and the judge is shown the fact as recorded), read by
the trace as `psytogen.instructions` (the cache read as
`psytogen.tokens.cached`) and shown to an eval's judge with the facts.
A file a `user` message carries is sent again, its bytes inline, with
every later call whose messages hold that message, an agent type's while
`MAX_ASK_FILE_BYTES` admits it, its tokens counted in
that call's `input` and paid again each time, and an input estimated from
the flow's facts holds none of them ([A person's files](#a-persons-files)).

## A call nobody reported

Every model and embedder a generated project names is bound by `on`
(`backend/src/providers/models/ports/`), and each call through one is recorded
with its price whether or not the code that made it says what it cost. `on`
wraps the call with `@psytogen/runtime`'s `recorded(call, { bound, rate })`,
which notes the answer's cost on `@psytogen/flow`'s `Bill`, the list a step and
a service outside a flow each keep of what was billed in them. What the step or
the service then reports, by an ask, `answered` or `spend`, takes its call off
the list: the one of that cost, or else of the same model and token counts, or
else as many calls of that model as its tokens cover, whose sum it is taken for,
and where they cover none the last. What stays is recorded under the reason `a
call its caller did not report`, by a flow's step as `answer_lost`, by a service
as below. A service that runs inside a step, or inside another service, adds to
the list of what runs it.

A call outside a flow is `model_called { service?, by?, source?, cost }`, the
one kind on a stream of its own a run, `call:<uuid>`, written by `runService`
once the service has ended, however it ended, in an append apart from the
service's writes, so that a refusal or a stale write loses no cost; where it
cannot be written the server logs what was spent and the service's answer
stands. `by` is the caller's party id and `source` the surface they called by.
It holds no text, neither what was asked nor what was answered, so an erasure of
the person leaves it, their id in it, and no export has it
([the store](the-store.md)). A call no service makes either, in a route written
by hand or a stream a service returned and its caller reads after, is the same
fact without `service`, in the store the server opened (`useCallStore`).

An eval's calls are in its result's file, and a live test's are recorded
nowhere. `PostgresStore.fork`, which no command and no eval calls on a
database, copies a journal's calls with it, and the copies are counted as calls.

## What a period cost

`model_costs` holds what every recorded call cost, by the hour ([the
store](the-store.md)), and `periodCost(store, { since, until, by? })` reads it:
`calls`, `unpriced` (calls with no price), `credits`, `input` and `output`,
whole, for each model (`models`), each flow (`flows`, an agent type among them
by its flow's name) and each service called outside a flow (`services`, one with
no `service` the calls no service made), each again by model, and with `by:
"hour"` or `"day"` the same for each hour or day that had a call (`buckets`,
each its `from`). Every figure is all that was spent, never cut: a call a
`rewind` hid was paid for, so it is counted, and `rewound`, beside each of them,
says how much of it such calls are. What an instance cost, on its screen and in
`completedSteps`, is of its history as it stands and leaves them out, so the
instances' costs add up to a flow's less its `rewound`. `reprice` passes over a
rewound call, which keeps the price it had. `since` and `until` are whole hours
in UTC, whole days with `by: "day"`, and one reading answers at most
`MOST_COST_BUCKETS`, 1,000, buckets; anything else dies saying what to ask. A
call is counted in the hour it was priced at, `cost.at`, the instant `psytogen
reprice --since` reads too, and a correction moves that hour's figures, whenever
it is made. It is a library function as `instancePage` is: it takes no caller
and decides nothing of who may read.

## A rate

A `Rate` is a function: `(usage, at) => credits`, one call's `{ input, output,
cached? }` and its UTC instant, a `Date`, answered in credits. How it uses the
instant is its writer's. `@psytogen/flow` has three that make one, each told its
prices per 1M tokens, `cachedInput` the price of an input token read from the
provider's cache, `input`'s where it is left out:

- `flatRate({ input, output, cachedInput? })`: one price;
- `tieredRate({ input, … }, { from: 200_000, input, … }, …)`: every token of a
  call at the last tier whose `from` its prompt has reached, its cached tokens
  counted in it, so 200,000 is the higher here and 199,999 the lower. A provider
  that says "over 200k" is `from: 200_001`;
- `datedRate(<rate>, { from: "2027-01-01", rate: <rate> }, …)`: the last whose
  `from` is not after the call's instant; `from` is a day in UTC, or an ISO 8601
  time with its zone.

`rates({ <id>: <rate> })` is a table of them by name, which `priced` takes. A
project's are its adapters' ([add adapter](../commands/add-adapter.md)):
`@psytogen/model` holds no price. xAI's is tiered, each of its six models'
prices doubled from 200,000 prompt tokens, for all of the request's; a regional
multiplier is in none.

`calledAt` is the instant every priced call reads once, before its model is
asked, so an ask's fallbacks share it: Effect's `Clock`, or, where an eval runs
a step again, the instant recorded.

### A price that is not known

In a priced flow an ask calls no model while something it must count has no
price: a model it may be put to, or, under a budget, a call that budget already
counts.

A model has none where its rate is missing, or throws or answers a negative or
no finite number for a call of no tokens. The ask records `ask_refused
{ reason: "unpriced", model }` and calls none of its models.

A rate that fails only at the tokens a call really used cannot be found before
it. The answer is kept and the cost recorded with no `credits`; the worker says
so once a call, `flow <id> step <step>: the rate <adapter> gives for <model>
answered no price, …`. With no budget the flow goes on. Under one, the next ask
is refused alike, naming that call's model, and an agent at its party id fails
`Spent` and is held, as at a spent budget, to go on once the rate is mended:
[`psytogen reprice`](../commands/reprice.md) with `--apply` prices the call, and
an admin resumes the agent.

### A corrected cost

A cost found wrong is corrected by `psytogen reprice --apply`, which appends
`cost_corrected { of, step, credits, reason, by?, byHand? }` to the journal that
holds the call, `of` the `seq` of the fact that records it. The call's own fact
stays as it was. `by` is who corrected it, the party `--by` names; without it,
as in every correction made before it could be given, nobody is named. The last
correction of a call is what it cost, and `costed(facts)` is the one function
that says so: every budget, total, trace and eval reads a cost by it. A replay
passes over a correction, as over an `answer_lost`.

- **A budget** counts the corrected cost from the next ask. A run that holds the
  flow is not fenced out by it.
- **An agent** whose spend a correction takes over its budget is held at its
  next ask. One already held stays held after a correction downward: `psytogen
  resume` sets it going, and begins its spend again.
- **A thread's later segments**, after a close or a migration, are each given a
  copy in the same append, `from` the segment of the call and `handed` the spend
  handed on to them now. No total counts a copy.
- **Metrics and spans** already sent keep the cost recorded. `psytogen trace`
  shows the corrected one, with `psytogen.credits.recorded` beside it.
- **A period's cost** moves in the hour of the call, in the same append.
- **An erasure** of the person a flow runs for empties the `reason` with the
  engine's other text of them, whoever wrote it, and keeps the credits and `by`,
  an id.

## The embedding contract

An embedding model is a contract of its own: `@psytogen/flow`'s
`EmbeddingModel<E> { id, dimensions, embed({ values, options? }) }` answers one
vector of `dimensions` numbers per value, in the values' order, and a `Usage`
under its `id`, `output` 0 and no `cached`, `options` the provider's own data
carried verbatim;
it is a port of the flow package beside `Model`, held to
`embeddingContract(embedder)` (its cases `vectors`, `usage`, `order`, `distinct`
and `empty`, the failures returned), `scriptedEmbedder(dimensions, { id? })` its
fake (each value's vector from SHA-256 blocks, of unit length, its usage input
0, its `calls`);
`callCost(usage, { reason, at, bound?, rates? })` forms one call's `cost`, an
embedder's or a model's, by an ask's rule (the counts clamped, `credits` by the
rate `rates` hold for the id it is bound to, else for the usage's model, none
where they hold neither, `clamped` last when the clamp moved one), `at` read
from `calledAt` before the call, recorded as
any step's, through a tool's `answered` or by a service's `spend`
([the service layer](the-service-layer.md));
`@psytogen/model`'s `googleEmbedding({ model?, dimensions, apiKey })` (default
`DEFAULT_EMBEDDING_MODEL`, `gemini-embedding-2`) reads its usage's `input` from
each raw response body's `usageMetadata.promptTokenCount`, summed over its
requests (a batch of 100 values each, a lone value its own), and fails
`ModelCallFailed` on a body without a whole count of at least 0 (`the provider
gave no token count (response <k> of <n>:
usageMetadata.promptTokenCount <value>)`), so `gemini-embedding-001`, which
reports none, fails every call, and on a vector of another length, naming its
index;
no values make no request;
the adapter `add corpus` writes prices `gemini-embedding-001` at 0.15 and
`gemini-embedding-2` at 0.2 credits per 1M input tokens, `output` 0;
the eval's swap check sets a run-forward step with a cost against the recorded
step of its name, else those of its name with its call's position `#<k>` aside
(the same tool's run), else every recorded step with a cost.
A generated project runs both contracts on its own models and embedders,
`pnpm --filter ./backend test:live`
([a project's agent types](project-agent-types.md)).

## Approval

A call that needs a person is one request. A tool marked `tool({ …, approval:
true })` is chosen and recorded by `ask` as any tool is, its `tool_chosen`, or
its call not refused of a `tools_chosen`, recording `approval: true`, and its
run step, `<ask>/<tool>` (`<ask>/<tool>#<k>` of several), opens a request in
place of running it: the ask's `request`, given the call `{ name, input, id,
said? }` (`said` the text the model wrote beside it), answers whom it is for,
who may answer it (`may`, the call's rule as `user:<id>` and `role:<name>`
addresses, an agent type's read from the rule each tool's service asks by
`approversFrom` ([the project's agent types](project-agent-types.md)), at most
`MOST_REQUEST_ADDRESSES`, 50, a rule naming more refused as it opens in words
naming the bound), `why`, the asker's own reason, and whom to notify, people
alone; or a request still open for the same call and more people to notify of
it. `openRequest` writes it at `request:<flow id>/<step>`, the step's name with
`%` and `/` written `%25` and `%2F` ([the store](the-store.md)), and
`notifyRequest` notifies more on it, each person once, at most
`MOST_REQUEST_PEOPLE` (50) over its life, each a message `request { request }`
on their inbox; with none named nobody is notified. The step answers
`tool_requested { name, input, id, request, notified }`, the tool never run, the
other calls running beside it and `askUntil` going on, the model told how many
it notified, never who, or that nobody was; a refusal, `request`'s,
`openRequest`'s or `notifyRequest`'s, is the call's `tool_unavailable`. Anyone
the request's rule names, by id or by the role their session holds, notified or
not, grants or declines it, once (`answerRequest`), the role recorded on the
answer; one it names neither by id nor by role is refused in the words a request
that is not there is (`UNANSWERABLE`). The answer wakes the flow's wait
`request` on the inbox of the flow its id names (`requestFlow`); the body runs a
granted call with `runGranted(<name>, <request>, { tools, key? })`, once, as the
step `<name>/run`, for the person who granted it, their role read when it runs
and recorded on `request_ran { role }` in that step's commit, so a grant by one
the copied rule still names runs only what the tool's rule then lets them make;
a call no tool offered now takes dies `DefinitionDiffers` ([the flow at run
time](the-flow-at-run-time.md)). A request says whom it is for (`for`), and once
it is settled an erasure of that person takes its call's input, its `why` and
the reasons given of it ([the store](the-store.md)); `requestOf` then reads the
input as `null` and an emptied reason as none. An ask offered a tool marked
`approval: true` and given no `request` dies `DefinitionDiffers` before its
model is called, and a call recorded marked whose ask is now given none dies so
at its run step, reason `no request` (`ask <name> is given no request, and a
call of <tool> is marked approval: true, by its tool or its recorded choice;
next: give the ask request, answering whom such a call is put to, then signal
retry`). `approval: false` is recorded on the choice the same way, and that
choice runs, as one recorded with no mark does, except a run that staged a write
whose choice records no `approval`: that run step is `tool_unavailable`, its
`reads` and `cost` kept and nothing written, reason `<name> writes, and its
write lands only once a person approves it or its definition says approval:
false`, next `tell the person; it needs their approval`. A run that reaches a
sending gateway is refused at the call when the choice records neither mark: the
send is not made; an agent's tool's run step is `tool_unavailable`, reason
`<name> sends outside the project, and its send is made only once a person
approves it or its definition says approval: false`, next `tell the person; it
needs their approval`, its cost kept and nothing it staged written, even when
the run catches the refusal and goes on, and a hand-written `tool()` whose run
calls `runService` or `inStep` is failed with that refusal there, its own to
answer. A write such a run stages through `runService`, `inStep` or
`runUnitOfWork` is refused there the same way, before it is committed, in the
write's words, `<name>` the service's or `runUnitOfWork`, nothing written ([the
service layer](the-service-layer.md)). A choice recorded `approval: false`, or a
call its grant runs, lets the write land and the send be made. The mark is read
once, at the run step, and handed to the run. `tool()` takes `true`, `false` or
none, and refuses another value.

The mark is recorded on the choice, `approval: true` or `approval: false` on
the `tool_chosen` of a tool so marked when chosen and on each such call not
refused of a `tools_chosen`, and every later run reads the record and never the
definition: `true` recorded while a run waits still opens its request,
and `false` recorded still lets its write land, whatever the definition says
now; a mark added while a run waits does not hold a choice recorded without
one, which runs, a write it answers refused (change the flow's `version` with
such a change).

The reader sights `approval: true` or `approval: false` written in place, on a
`tool({ … })` and on an `agentTool` whose options object has that one property.
Any other form, a `const` among them, is one line, `an approval is written in
place, approval: true or approval: false: <first line>`, and the tool is read
unmarked. The map records each mark on the flow's `approval`: an agent tool's
under its service, `<Module>.<name>`, a tool's under its name where every tool
sighted under that name carries it alike, and an agent type's `access`, the
package's, `true`. The page draws an offered tool `<name> (approval)` or
`<name> (no approval)`, and a service's `offered by` as
`<flow> (agent's tool, approval)` or `<flow> (agent's tool, no approval)`, in
the item that draws its `writes`; `diff` shows a mark that moves as a
difference. A tool marked for approval whose service writes nothing, or one
marked `approval: false`, is drawn as any and is never a line:
`add surface --binding agent` writes `approval: true`, and none for a module's
`get` as `add flow` writes it, a read. The reader sights the mark on an MCP
tool's `tool({ name, service, approval })` too; the map records it on the
tool's surface, drawn `<service> (approval)` in its `offers` and
`<tool> (mcp, <access>, approval)` in the service's `offered by`; `diff` prints
its change under the surface's `approval`; `add surface --binding mcp` marks
it as `--binding agent` does.

A hand-written `tool()` whose `run` reaches `runService`, `inStep`,
`runUnitOfWork`, `step`, `startFlow`, `signal` or `FlowContext`, imported by
name from `@psytogen/flow`, or `Effect.run…` (`Effect` imported by name from
`effect`, the member `run` and a capital), in the run or in a top-level
declaration of its file a name there binds, followed transitively and each
once, is one line at the first such name, `the tool <name> acts on its own,
through <what>: offer a service as agentTool(<service>, <rule>, { approval })
instead: <first line>`, and the tool is still sighted. A name an import
binds is not followed, so a helper of another file is not read; `agentTool`,
and a `tool()` with no `run`, are none. At run time an unmarked choice's
write through the three runners is refused at the runner, nothing written
(above), and a start, a signal, the store's own append and a runtime the run
starts itself are not refused: the line names the form either way.
