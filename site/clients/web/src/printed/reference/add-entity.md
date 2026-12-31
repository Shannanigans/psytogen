# `psytogen add entity`

## Usage

```text
  psytogen add entity <Module> [root]
                                   add an entity's core, its facts, fold and
                                   repository, to a module add module wrote

add entity:
  <Module>              the module, as add module took it; the entity takes
                        its name
  root                  as add module; default "."
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

```text
  writes in backend/src/modules/<Module>/, creating what is absent and never
  overwriting: entities.ts, facts.ts, state.ts, decide.ts, samples.ts,
  core.test.ts, repository.ts (load and append, what every service of the
  module reads and stages through) and registration.ts, which gives facts.ts
  as facts; inserts the module's two lines in
  backend/src/wiring/worker/registrations.ts, mayCreate (who may create one,
  given the caller; every caller as written) and CREATE_REFUSED at
  // psytogen:rules in the module's rule.ts, anyone and rule imported from
  @psytogen/flow while absent, with the import's // psytogen:rule-imports
  anchor, as one block at // psytogen:imports. Every other rule and read is
  written by the command that writes its first caller (add flow's mayRead,
  mayFollow, mayStart, ownerOf and watch). Refused, writing nothing: a
  refused module name; no backend/psytogen.ts; a module not added, "the module
  "<Module>" is not in this project: no backend/src/modules/<Module>/module.ts
  (add it with psytogen add module <Module>)"; a module.ts add module did not
  write; Auth. A module holding entities.ts writes nothing and prints each
  file there as skipped. Prints as add module
```

`add entity <Module> [root]` gives a module `add module` wrote its entity, the
record whose facts are its history: the entity's declaration, `entities.ts`;
its facts, `facts.ts`, with their `versions` and `upcast`, the first,
`<Module>Created { id, by? }`, recording as `by` the user who created the
record; decide (its `create` command taking `by?` and recording it), state and
test; its samples (`samples.ts`: `sampleCreate(id, by?)`, the create command,
and `sampleFacts(id, by?)`, the facts it leaves, which the module's tests and
the tests a later add writes read, and which the first flow's start and
`make`, the services `add flow` writes, send for their caller,
`sampleCreate(id, caller.user?.id)`, the start in the request, where it begins
the flow too, and `make` in the flow's first step; a module whose create takes
more fields changes it once, and one whose create leaves more than one fact
changes nothing: the tests count them); its repository; and its create rule.

Its repository, `repository.ts`, holds the functions every service of the
module reads a record through and stages a write to one by, each marked
`repository` so the map reads its table from its body ([the service
layer](../topics/the-service-layer.md)): `load(id)`, the record's facts under
its `entityId` folded from `initial` by the module's one fold of a fact,
`fold` (exported, for code handed a store outside a service), and the `seq` of
its last fact, a fact of the module's kinds that no longer parses the server's
error (`FactUnreadable`, naming its `seq` and kind), never a refusal;
`append(id, facts, after)`, the facts staged on the record, fenced at `after`,
the `seq` its read saw, with the module's `Fact` as the write's `schema`, so a
fact it does not read dies the commit, nothing landing, committed once by the
surface that runs the service; the store annotated `StoreReads`, the one a
service runs on, and its anchors `// psytogen:effect-imports` (in its `effect`
import), `// psytogen:repository-imports` and `// psytogen:repository`, where
`add flow` writes the reads a flow's services call, `ownerOf` and `watch`,
while absent ([add flow](add-flow.md)), and the module's first stored read
model, unmarked, the one step each folds a fact with, `next(held, fact)`, over
its row, `Held` (`Loaded` with the record's stored id), `held` itself for a
fact the module does not hold ([add read-model](add-read-model.md)).

Its registration, `registration.ts`, is what the module hands the server and
the worker: its flows, its read models and, in `facts`, the module's `facts.ts`
itself (`import * as facts from "./facts.ts"`), its schema `Fact` and its
`marks`; a module without facts gives none. The project's one list,
`backend/src/wiring/worker/registrations.ts`, names each module's, so the
server, the worker it mounts and each of the project's own commands start by
loading every module's facts, and a mark that cannot be read stops them there,
its line naming the fact and the field; `psytogen check` does not read whether a
mark can be. Facts a registration does not give, or whose registration the list
does not name, are `facts-unlisted` ([declarations](../topics/declarations.md)).

Its rules, in the module's `rule.ts`, are each pure and never given a
surface's call, so every service of the module asks them alike whatever
surface offers it: its create rule, `mayCreate(caller)`, which its first
flow's start and `make` ask before anything is read, every caller as written;
and `CREATE_REFUSED`, `{ reason(id), next }`, what a caller it does not admit
is told. `add flow` writes the read, follow and start rules a flow's services
ask at `// psytogen:rules`, while absent, each asked of a different act, so a
project that widens who reads its records does not widen who follows its
flows, creates its records or starts its flows.

`add flow`, `add agent-type`, `add seo` and `add read-model` on a module with no
entity are refused, exit 2, `<command> is refused, nothing written: the module
"<Module>" has no entity, which <command> needs: no
backend/src/modules/<Module>/entities.ts (add it with psytogen add entity
<Module>)`; `add page --reads <Module>` names the same command. `add corpus`
writes its own module, entity and rules, under a name the project does not
hold.

See also: [add module](add-module.md),
[the add commands](../topics/the-add-commands.md),
[exit codes](../topics/exit-codes.md).
