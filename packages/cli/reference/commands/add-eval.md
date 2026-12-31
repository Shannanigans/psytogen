# `psytogen add eval`

## Usage

```text
  psytogen add eval <Module>.<flow> [root]
                                   add an eval of a flow: its recorded history,
                                   cut at a point and run forward under a
                                   change, its result beside it; pnpm evals
                                   runs it, only when asked

add eval:
  <Module>.<flow>       the module and the flow, as add flow took them; the
                        flow's file backend/src/modules/<Module>/flows/<flow>.ts
                        must exist. The eval's name is the flow's
  root                  as add module; default "."
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

```text
  writes, creating what is absent and never overwriting:
  backend/src/modules/<Module>/evals/<flow>/<flow>.eval.ts (the flow's history,
  recorded by its first run from the flow's own run on the memory store into
  cases/recorded.history.json, each case cut at each of its points and run
  forward under each of its changes, its waits answered as recorded until the
  run leaves the recording, then by a scripted person, and graded by a
  scripted judge, both through Model, each verdict by its pass rule; the
  results, one per case, point and change, written to <flow>.json
  beside it); the module's evals.ts, the declarations' skeleton, on its first
  eval; and the root's vitest.evals.config.ts while absent. The eval of a
  flow (not an agent type) is fitted to what the flow's file states, read on the
  run that writes it: where its Input requires more than an id, the recorded
  run's input is left to be stated, the file typechecking and pnpm evals
  failing there until it is; where it lists a wait a person answers, the
  header says the person answers nothing as written; a line by hand says
  each; where the module's Deps states no pause, the eval cuts after the
  start alone and runs the flow as recorded alone. Inserts the eval's
  declaration at // psytogen:evals in the module's evals.ts (refused, writing
  nothing, when it declares <flow>Eval and the eval's file is absent, or under
  another name or stating its points, changes or pass), and the evals bullet
  at the briefing's <!-- psytogen:runtime -->, once (see new --harness). Prints
  as add module, with the eval's lines by hand. pnpm evals [<name>] runs the
  evals; pnpm test:unit and pnpm test:integrated never collect them. Takes no
  option
```

`add eval <Module>.<flow> [root]` adds an eval of a flow `add flow` or `add
agent-type` wrote (refused, writing nothing, when
`backend/src/modules/<Module>/flows/<flow>.ts` is absent;
for an agent type, `flows/<flow>.tools.ts` beside it, the `agent-type` set's
eval: its history a conversation for an agent configured on the memory store,
no user holding a role (`memoryUsers({})` around the recording and each run
forward, since that store refuses to read the `user` table),
one message answered by a scripted model then `end`, its first step's `reads`
holding the configuration, its points `after-start` and `after-configure`, each
run forward to `turn-1-1`, its changes `none` and `model-swapped`):
`backend/src/modules/<Module>/evals/<flow>/<flow>.eval.ts` (the flow's history,
recorded by the first run into `cases/recorded.history.json`, cut after its
start and run forward under a change, graded by a scripted judge through
`Model`, its result written to `<flow>.json`) and the root's
`vitest.evals.config.ts` while absent;
the eval of a flow is fitted to what the flow's file states, read by parsing it
on the run that writes the eval's file, never by a guess: the properties of its
`Input` (`const Input = Schema.Struct({ … })` written out at the file's top
level, a field made by `Schema.optional` or `Schema.optionalKey` one it may
omit) and the waits its one call of `flow` lists, each with its `answer`;
where `Input` requires a property beside `id`, or states no `id`, the recorded
run is not started with `{ id }`: its input is `input()`, a function typed
`never` that throws `<flow>.eval.ts states no input: write the one its recorded
run starts <Module>.<flow> with, in place of input()`, so the file typechecks
whatever `Input` holds and `pnpm evals` fails there until the input is written,
and the command prints `by hand: <eval's file> states no input for its recorded
run: the Input of <flow's file> requires <names> beside id, which add eval does
not fill; write the input in place of input() there; pnpm evals fails, saying
so, until then` (`states no id` for an `Input` without one);
where the flow lists `on` (a reaction, `add flow … --on <kind>`), the recorded
run's input is `{ entityId: ENTITY, seq: 1, kind: KIND }`, `KIND` the first
listed, and `record` appends that fact to the store first, its kind alone: the
fields a body reads are added there; the point and the change that name `pause`
are not written, since a reaction as written waits for nothing; no line is
printed; a reaction whose kinds are not a list of strings written there is
refused, nothing written, the line naming the form, `on: ["<kind>", …]`;
where the flow lists a wait a person answers (any but `retry`, which resumes a
held flow, and one answered `flow`), the header does not say the flow waits for
no person, and the command prints `by hand: <eval's file> answers no
person: <flow's file> lists the wait <name>, which a person answers; send its
signal in the file's record and give scriptedPerson its answer; pnpm evals
stops at the first such wait its run reaches until then` (`the waits <names>`,
`their signals` and `their answers` for more than one); the reading is of the
list, not of the body, so a wait listed that the body never opens stops
nothing;
where the module's `deps.ts` declares a `Deps` read for certain that states no
`pause`, the point `until-pause` and the change `pause-2ms`, each naming it,
are not written, nor the wait's words in the points', the changes' and the
recorded run's comments, so
the file typechecks against the module's `testDeps`; no line is printed;
each line is said on the run that writes the eval's file, never again;
what is not read for certain is not judged: an `Input` that is no
`Schema.Struct({ … })` written out (a union, an imported schema), or whose
fields hold a spread or a computed key, is given `{ id }` with no
line; waits that are not (the options or `waits` given by a
name or a spread, a computed key, an `answer` that is not one string, a file
calling `flow` other than once) get the header that claims nothing of the
flow's waits and no line; a file that does not parse, both; the readers read
names, not types, so an `Input` whose `id` is not a string is given `{ id:
ENTITY }` and no line, and the typecheck fails in the eval;
an agent type's eval is its own set's, the flow's file unread;
it adds the evals bullet at the briefing's `<!-- psytogen:runtime -->`, once.

See also: [the add commands](../topics/the-add-commands.md),
[declarations](../topics/declarations.md),
[exit codes](../topics/exit-codes.md).
