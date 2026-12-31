# `psytogen add adapter`

## Usage

```text
  psytogen add adapter <Module>.<port>.<name> [root]
                                   add an adapter to a port, held to its
                                   contract and bound with the others

add adapter:
  <Module>.<port>.<name>
                        a port add port wrote, and the adapter's name: a
                        lower-case letter, then letters and digits, at most
                        32; no word JavaScript reserves, nor adapter, bind,
                        gateway, bound, the port's name or <port>Port
  root                  as add module; default "."
  Writes adapters/<port>/<name>/index.ts and its contract test under
  backend/src/modules/<Module>/, and binds it in gateways/<port>.ts at
  // psytogen:imports and // psytogen:adapters. A file already there is
  skipped, never changed. Refused and printed as add module. Takes no option.
  Models.model.<name> and Models.embedding.<name> add a provider of models or
  an embedder, under backend/src/providers/models/, with its key
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

`add adapter <Module>.<port>.<name> [root]` adds one more way of answering a
port: `adapters/<port>/<name>/index.ts`, which exports the adapter, and
`index.test.ts` beside it running it through the port's contract. The rest of
the directory is yours: any other file the adapter wants, whose packages the
map does not list. For a port as [add port](add-port.md) wrote it the adapter
is a placeholder answering the id it is given, that the outside system's calls
replace. For any other, one you have changed or one Psytogen supplies
(`Auth.mail`, `Backup.backup`, `Deploy.deploy`), it is blank: `pnpm typecheck`
names the members still missing, and its test fails until the contract holds.
Its import and its name are inserted into the port's binding in
`gateways/<port>.ts`, each once and by its key, so the port's variable may
name it. Refused, writing nothing, when the port's file or its gateway's file
is absent, naming the `add port` to run. The map draws it under its port with
the packages its file imports.

### A provider of models or an embedder

The project's models are asked through two ports of the provider `Models`, which
`add agent-type` and `add corpus` write: `model`, answered by `google` and
`xai`, and `embedding`, answered by `google` (`add corpus`). `add adapter
Models.model.<name>` and `add adapter Models.embedding.<name>` add the
project's own, a full one beside those supplied:

- `backend/src/providers/models/adapters/<port>/<name>/index.ts`, whose calls to
  the provider and prices are left to write; until they are, it cannot be bound.
  Of a provider with an AI SDK package, `model` answers
  `languageModelAdapter(<its model>, { apiKey })` of `@psytogen/model`.
  The package must be of a version whose own
  `@ai-sdk/provider` is `4.0.31`, the one `@psytogen/model` is built on: the
  newest does not always compile. One written by hand fails `ModelCallFailed`,
  or, for a model, `@psytogen/flow`'s `ModelUnavailable` where another may
  answer for it (`fallback`);
- `backend/test/live/Models.<port>.<name>.test.ts`, the port's contract, run by
  `pnpm --filter ./backend test:live` once the adapter is bound;
- its key, `<NAME>_API_KEY`, an export of `env.ts` and a commented line of
  `.env.example`. `keyed({ <NAME>_API_KEY }, development, (apiKey) => …)` holds
  the member that asks the provider to the rule of every provider's key ([a
  project's agent types](../topics/project-agent-types.md)); an adapter that
  needs none writes that member without `keyed`.

No environment variable picks one of these adapters: several answer at once. It
is bound in code, in the line the command prints: a name of `MODELS`
(`<name>: on(<adapter>, "<model id>")`), or `EMBEDDER` in `gateways/embed.ts`.

A model's price is its adapter's to give, and is written nowhere else: `rate`
answers, for a model id, a function of one call's tokens and its UTC instant
that gives its credits, one credit one US dollar, or `undefined` for an id it
has none for. The adapter holds them in one table, `const RATES = rates({
"<model id>": flatRate({ input, output, cachedInput? }) })`, in credits per 1M
tokens, or `tieredRate` for a price that moves with the prompt's length,
`datedRate` for one that moves on a day, or a function of your own ([a
rate](../topics/asks-tools-and-cost.md#a-rate)). The map draws the prices of a
table so written, and says `priced in code` of any other.
A price that moved is corrected there, and the calls already recorded by it with
[reprice](reprice.md).
It is read as the project loads, with no key set, so it answers at once and
asks nothing. A name bound to an id its adapter gives no rate for refuses to
load: `models: the adapter <name> gives no rate for <id>; next: …`.

Given the name of an adapter already there, `google` among them, it writes
nothing. It is refused, writing nothing, where the port's file is absent,
naming the command that writes it.

See also: [add port](add-port.md),
[the add commands](../topics/the-add-commands.md),
[exit codes](../topics/exit-codes.md).
