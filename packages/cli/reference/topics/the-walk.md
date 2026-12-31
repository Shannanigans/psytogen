# The walk

## A flow, in its one form

A flow is a file `flows/<name>.ts` directly under a declared module's `path`
within `<service.path>/src` (`<name>` holding no `.`, as a flow's name holds
none: not a test, not its `<name>.tools.ts`) in the one form the generator
writes: `export const NAME = "<Module>.<name>"`, and `export const definition`
an arrow answering `flow(NAME, (input) => Effect.gen(function* () { … }), {
version, input: Input, migrations, waits, on, may })`, `Input` a `const` of the
file made by `Schema.Struct({ … })` (`(input, { waitFor })` where the body
waits; `on` where facts start it, `input: ReactionInput` there; `may` where the
flow has one, an arrow answering one `inStep(<service>, input, <role reader>?)`
of a service imported from its file, which the engine asks before each live
step), `offer(…, TOOLS)` and `priced(…)` around it alone, with `TOOLS` an array
an import names (`./<name>.tools.ts`), its body yielding each step, wait and ask
itself, each `waitFor` the one its second parameter is handed. The flow rule
reads that `definition` and nothing else of the file: its `version`, a non-empty
string written in place (`"1"` as `add flow` writes it), absent where the
options state none (the engine's type requires one); its `input`, each field of
`Input`'s `Schema.Struct({ … })` with its schema's text, never evaluated, a
field that is the name of a `const` of the file, or of one imported from a file
of the project, written as that `const`'s own text, one step and no further, so
`scope: Scope` changed in `scope.ts` is a changed input, and a name inside a
schema, as in `Schema.optional(Scope)`, kept a name; or `ReactionInput`, a
reaction's, or `Schema.Null`, a flow's that takes nothing, each as that text;
its `marks`, its input's marked fields and whose each is, the starter's where no
field names a person, and each wait's, the sender's there
([declarations](declarations.md)); its `migrations`, an object written in place,
each entry `"<v>": <name>` with the name imported from `./<flow>.from-<v>.ts`
and there `migration()`, read `no-transform`, or `migration({ transform })`,
read `transform`, a `snapshot` stated or not and no spread, as `add migration`
writes it, an entry in any other form `unread` and a line of the `migration`
form ([readers](readers.md)), absent when it states none; its `waits`, each `{
answer, payload? }`, `answer` a string a wait may be answered by and `payload`
its schema's text as written (a `const` of the file named there, its value's),
absent for a wait that takes none; its `opens`, the names each `waitFor` (with
each `or` name) and `guard` of the body gives; its `asks`, each `askUntil`, `{
name, turns? }`, one given a `key` read `<name>-*` (`askUntil("turn", …, { key:
i })` reads `turn-*`); its `offers`, each element of `TOOLS`, a `tool({ name })`
of its file or imported by name, or `agentTool(<service>, <role reader>, {
approval }?)`, the service by its name and file, its `approval` when written as
`true` or `false`, or either in `gatedTool(…)`, read as what it holds; its
`starts`, its own name when its file calls `continueAs(…)`, and the flow of each
`started(<definition>(…), …)`, this file's or one imported by name; its `on`,
the kinds of fact that start it as listed, a reaction (the page draws a `starts`
connector to the flow from each entity whose facts hold the kind,
`message_received` from no card, and the flow's card says `starts on` each kind
with its owners; `check` reports one no module's facts hold, `reaction-unowned`,
[declarations](declarations.md); [the store](the-store.md), *A reaction*); its
`standing`, `true` where its module's `registration.ts` names it there, the
worker beginning it by itself, once (its card says so under `begun by`, the text
map in `Flows the worker begins`); its `models`, the names of the project's
`providers/models/names.ts` `MODEL_NAMES` when it calls `routed`; with them its
`fallback`, each model's names in order where its entry of `MODELS` in
`providers/models/models.ts` is a `fallback(<model>, "<name>", …)`, the same on
every flow with `models`, a name not written as a string a line of the
`fallback` form ([readers](readers.md)); its `limits`, its entry under its name
of `FLOWS` in the project's `modules/Journal/limits.ts`, each cap by its key, a
number or a string as written or a `const` of that file holding one (`20`, `"1
day"`), else its text as written (`NONE`), nothing evaluated; and its `reads`,
the tables of the schema the services its steps run and it offers, and the role
readers it hands them, read, each by its definer's own reads ([the service
layer](the-service-layer.md)). Each name is a string written in place or a
`const` of the file holding one, never a `const` naming another nor text built
as the body runs, which is outside the form: what varies of a step's, a timer's
or an ask's name is its `key`; `starts`, `models` and `reads` sorted, each
absent when none is read, and `limits` absent where no cap is under its name or
its entry is not one object of caps written in place, a line of the `caps` form
([readers](readers.md)).

An agent type is a flow file whose `definition` answers one call of
`@psytogen/runtime`'s `agentType`, imported by name: `agentType(NAME, { tools:
TOOLS, models, …, turns, actsFor, answers: { <wait>: <answer>, … }, agent: { …,
talk, roleOf }, … })`, its loop the package's. The flow rule reads its `waits`
from `answers`, each `{ answer }` (the payloads are the package's), and
`message` and `request` answered `flow`, the loop's, `request` with `notifies`,
the most people a request notifies (`MOST_REQUEST_PEOPLE`, 50, the engine's,
restated), and `renew`, `flow` too, the message on which an always-on agent goes
on without a person;
its `offers` from `tools` as above and `access`, the package's,
marked `approval: true`; its `models` as above, the call's `models:
deps.models`, the first parameter's; one ask, `turn-*`, with the
call's `turns`; its `actsFor`, `"sender"` or `"itself"` written in place, never
a `const` ([a project's agent types](project-agent-types.md)); its `limits` as
above, the call's `limits` the second parameter, `limits = { ...FLOWS[NAME],
MAX_ASK_FILE_BYTES }`; its `migrations` as above; no `version` and no `input`
(the run time's);
its `starts`, its own name (an agent type closes into its next segment and
starts its delegates as itself); its `reads`, those of `agent`'s `talk` and
`roleOf` and of its tools; its steps one ask, the call's text without its
`migrations`; and the tools its `approvers: approversFrom(RULES, ROLES)` names,
the keys of `RULES`, an object its tools file exports, none where it states no
`approvers`, from which the map draws who may answer each offer ([a project's
agent types](project-agent-types.md)); and its `escalation: ESCALATION`, an
object its tools file exports, each tool's path an array of strings written in
place, drawn as each offer's `escalation`; and its `memory`, where it is given,
`{ recall, earlier, trail, notes, … }`, each a whole number written in place,
`recall` (memory across conversations), `trail` and `notes` `false` to keep
none, drawn on the agent type's card and compared by `diff`. An agent type's
`opens` are not read: its waits are the package's. A call holding anything else
where these are read, a spread among its options, an answer to `message` or
`request`, an `approvers`, an `escalation` or a `memory` in another form, or an
`alwaysOn` (whether its agent is always on is where its flow is started), is
outside the form, and so are `models` and `limits` handed anything else. A plain
flow whose `definition` takes a second parameter other than `limits =
FLOWS[NAME]`, `FLOWS` imported from the journal's `limits.ts`, is too: a cap is
changed in its entry there. A plain flow listing a wait `message` answered other
than `flow` is outside the form too.

Anything else in a flow file, and a `flow(…)` of `@psytogen/flow` or an
`agentType(…)` in any other `.ts` file of the server, is one line, its form
`flow` ([readers](readers.md), *Outside the form*), the flow drawn by its `NAME`
(else the name its call gives, else `<Module>.<name>` of its file) with nothing
read, the line giving the first line of what left the form: a helper that runs a
step, a wait or an ask, a body that is no arrow written in place, a `waitFor`
imported rather than handed the body, tools given as anything but an imported
array, a `yield*` of anything but the engine's steps, a `may` in any other form
(an effect of its own, a function named elsewhere, a body that is a block, a
service not imported), a `version` in any other form (a `const`, a template, an
empty string), no `input`, or one in any other form (a schema written in place,
a `const` that is no `Schema.Struct({ … })` or is imported, a spread or a
computed key among its fields, any but `ReactionInput` beside an `on`), an `on`
in any other form than a list of kinds written in place,
each a non-empty string once (a `const`, a spread, an empty list), `migrations`
in any other form than an object written in place with no spread and no computed
key, and options holding a spread or a computed key. So is what the generator
writes in no flow: an `ask`, anywhere in the file (its form is `askUntil`); an
`askUntil`'s `shape` other than a `const` of the file made by `Schema.Struct({ …
})` naming nothing but `Schema` (its form); a `while`, or a `for` other than
`for … of` (its form is `for … of`, over a list or a counter of the file's); a
`continue` or a `break` (its form is an `if` around the steps); an `Effect.fail`
or `Effect.die` yielded (its form is a step that fails, given `attempts` and
`final: true` to end the flow); a step `.pipe(…)`d to anything but the catch a
`value` is read from (its form is code after the step, or the pipe inside the
effect of a step running no `inStep`).

## A flow's steps

A flow's body is read for its steps, in the order it runs, never run: its
`steps` on the flow's row of the manifest and on its sighting. `if` and a
ternary holding a `yield*` are a `branch`, `for … of` an `each` with its
head's text, `return` an `answer`; a body that runs nothing answers
`undefined`. A flow's own kinds:

- `step`: `step(name, effect, options?)`, its name, `<name>-*` where its options
  give a `key` (a timer's and an ask's alike: options that are not an object
  written in place, or spread another, are outside the form, since a key in
  them would go unread), its options' text where
  given, and under it what it runs: `service`, an `inStep` of a service imported
  from its file, whose fourth argument, where there is one, is an object written
  in place holding `whose` alone, the person whose text its answer holds,
  `inStep(get, input, roleOf, { whose: "starter" })`
  ([the flow at run time](the-flow-at-run-time.md)), any other outside the form;
  `answer`, an `Effect.succeed(…)`; `continue`, a `continueAs(…)`, the flow it
  continues as (its own name) and the call's text; or `inline`, any other
  effect, its text whole and never read inside;
- `timer`: `wait(name, duration, { key }?)`; `wait`: `waitFor(name, options?)`;
  `guard`: `guard(name, check)`; each its name and its call's text;
- `ask`: an `askUntil`, its name, its call's text, its model's
  text and its request's `tools`' text where written, and its `shape`, the
  `const`'s `name` and its `Schema.Struct({ … })` `text`, where given;
- a `step`'s and an `ask`'s `whose`, where an `inStep`, an `Effect.succeed({
  result, whose })` or an `askUntil`'s request states it: `{ of: "starter" }`
  for `"starter"`, else `{ named }`, the text naming the person; it is said
  there and left out of the call's text; stated in a `const` the call names or
  spreads, it is outside the form. A step whose own effect answers it is
  `inline`, its text holding it as written;
- `value`: what `Effect.catchTag(tag, () => Effect.succeed(value))` piped on
  a step answers, under a `branch` `<step> fails <tag>`, the one pipe read.

`yield* FlowContext` is no step. Comments are taken out of every
step's text. `psytogen diff` compares a flow's steps as a service's, line by
line. A rule asked inside a step, `inStep(<service>, input, <role reader>)`,
is drawn as the service under its step, the rule on the service's own row.
A flow's `may` is drawn first among its steps, a `step` named `may` with the
options' text `before each step`, its `inStep` under it as a step's, its
service's and role reader's reads among the flow's; `psytogen diff` shows one
added, removed or changed as any step.

## A command's needs

A command's walk reads its `run` and every top-level declaration of
`<service.path>/src` its code names, in any directory or module, transitively,
each once and read whole: a name in an expression position, called or passed,
bound by the same file or by a named relative import (through named
re-exports, and through a relative `export * from` when exactly one such file
gives the name, never `default`), never one holding a `flow(…)` call, nor data;
its `needs` is the Env provider's config values the walk reaches
([declarations](declarations.md)).
A name is read by its binding where it stands: one a local binds there (a
parameter; a block's, loop's, `switch`'s or `catch`'s declaration; a `var` of
the enclosing function; a nested `function`) is that local, never followed and
never a stop.

Where a name leads into the project's own code by a form the walk does not
follow (a default, namespace or type-only import, a namespace declaration, a
file it does not read, a name its file does not declare, a dynamic
`import(…)`), one unread-text line, `the walk stops, <reason>: <first line>`,
once however many commands reach it (at a dynamic `import(…)`, a place outside
the `import` form, [readers](readers.md), *Outside the form*);
`@psytogen/flow`'s, another package's and Node's names, members of local values,
locals, parameters and globals are no stop.
