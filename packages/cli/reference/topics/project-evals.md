# A project's evals

A generated project's evals; the briefing keeps a short bullet and points
here.

- Evals: each in `backend/src/modules/<Module>/evals/<flow>/`, written by
  `psytogen add eval <Module>.<flow>`: the flow's recorded history
  (`cases/recorded.history.json`, recorded by the first run from the flow's
  own run on the memory store), cut at a point, run forward under a change,
  its waits answered as recorded until the run leaves the recording, then by
  a person, and graded by a judge, the person and the judge through `Model`
  (scripted until a model is given);
  the result, `<flow>.json`, written beside it for version control.
  An eval holds many cases, each `cases/<case>.history.json`, read from the
  files there and never declared: one fix is judged across them all, a cell a
  case at a point under a change; `psytogen history <flow id> --out
  backend/src/modules/<Module>/evals/<eval>/cases/<case>.history.json` adds one,
  as `C` on `psytogen view`'s Instance screen does, with its outcome;
  `--by user:<id>` writes who recorded it, and a case without says nobody.
  The files a case's history names are its run forward's (`caseFiles`):
  `cases/files/<sha256>` holds each file's bytes, copied there by hand; a
  file the history's asks sent erased, and the directory lacks, is erased;
  any other fails the ask, naming where its bytes go.
  While no fact of the run forward differs from the recording, each wait it
  asks is answered by the signal the recording's wait took, its own or an
  `or`'s; from the first that differs, after a wait the recording ended at
  its deadline, or for a recorded signal the changed flow refuses, the
  eval's person answers. A point's `person`, a list of the flow's waits,
  leaves to the person every answer of those names the recording took.
  A case of a later segment opens as it was recorded, with the bounds, the
  requests and the snapshot its first fact holds, so a signal an earlier
  segment took is taken by no wait of the run forward. A point after a step or
  a wait the snapshot answers is refused, naming the segment before.
  An ask at or before the cut answers its recorded text and asks no model,
  decoded again by the changed flow's `shape` where it states one: a recorded
  answer that shape no longer reads fails the cell `AnswerUnread`, and one
  asked past the cut that does not read `AnswerMisfit`, each a cell that did
  not finish ([asks, tools and cost](asks-tools-and-cost.md)).
  A request's answer the recording took is written as recorded on the
  fork's own request, `request:<fork id>/<step>`, by `answerRequest` as the
  person who gave it, holding the role their answer recorded; past the
  recording, at a wait a request's answer ends, the fork's first open request
  is the person's before any other name the wait takes, asked `kind:
  "request"` with its call and why, answering `{ granted: true }` or `{
  granted: false, reason }` as the first person its rule names by id; a rule
  naming no one by id is answered as the case's starter, its `flow_started`'s
  `by`, under the role its steps recorded for them, where the rule names that
  role; else it stays open, the person not asked, the run forward stopping
  there and the result naming it (`unanswered`, kept in the committed entry).
  A granted call runs under the role its recording ran it with
  (`request_ran.role`), one granted past the recording under the role its
  granter answered with, else none: never read on the eval's store. Each run
  file keeps who gave each signal the run took, and what the person is:
  `modelPerson`'s a model, informed or blind, and one written by hand a script
  unless its `is` says otherwise
  ([eval](../commands/eval.md)). A case may hold its desired outcome, plain
  words in `cases/<case>.outcome.md`, read with the cases and never declared:
  the judge rates the run against it, a person made by
  `modelPerson(model, role, "informed")` is told it and a `"blind"` one
  never, and its verdict is the judge's score alone, at least `pass.score`,
  the differing facts not counted, since a case recorded from a failure must
  differ from its recording to pass (a `pass` with no `score` is refused for
  it); its committed entry says `"by": "outcome"` after its verdict.
  `pnpm evals [<name>]` runs them when asked;
  `pnpm test:unit` and `pnpm test:integrated` never collect them.
  `evaluate` refuses a run of the agent under test on a model cheaper than the
  recorded run's, both priced at the tokens the recorded run used, one of each
  where it used none. The eval of an agent type and the corpus's two refuse a
  history in which the development model answered (`realHistory`, the project's
  models: [a project's agent types](project-agent-types.md)), naming each step,
  so neither `pnpm evals` nor `--accept` compares with its words.
  The two runs' facts after the cut are paired in order, and a pair differs by
  its kinds or its payloads. A payload is compared without its `worker`,
  `until`, `signal`, `from` and `above`, and its cost without `at` and `bound`:
  its credits are compared. A step run again is priced at the instant the
  recording's step was, so a rate that moves on a day fails no eval on a later
  one, and a price changed fails it until the recorded calls are corrected
  ([reprice](../commands/reprice.md)) or the result accepted. Neither run is
  compared with what a crashed or
  failed run of it left (its `run_failed`, `flow_held`, `flow_resumed`,
  `step_conflicted`, `answer_misfit`, `answer_lost` and `cost_corrected`, and a
  step's second start), so a history recorded across a crash compares as one
  without. A step that reads another entity's facts, an agent's configuration
  among them, names each by its id in its answer's `reads`, so the history holds
  them and the run forward reads them as they stood at the cut; the starter's
  role a flow's `may` read is recorded on its steps, and the run forward is
  asked as the role recorded nearest the cut
  ([the flow at run time](the-flow-at-run-time.md)) for the starter alone: an
  agent's tool at its party id acting for another sender reads that sender's
  role on the run's store. An answer to an open `message`, recorded or the
  person's, is a message from the starter, landing on the thread's inbox as
  a send would, and to every other wait a person answers, a signal.
  An eval `add eval` writes of a flow whose `Input` requires more than an id,
  or that lists a wait a person answers, leaves the recorded run's input, or
  that wait's signal and answer, to be stated in its file, and
  [add eval](../commands/add-eval.md) says which.

- Running an eval:
  `pnpm psytogen eval <Module>.<eval>[/<case>][:<point>] [--change <name>]
  [--accept]` runs one eval's cases at its points (`after` a step or wait,
  optionally `until` a later one) under its changes (`none`, the flow as
  recorded), each verdict by its `pass` rule (`{ differing: 0 }` by default;
  a case with an outcome by its `score` alone).
  Each run writes a run file under `.psytogen/evals/`, which git ignores, and
  never the result: a cell agrees when its verdict is the committed one in
  `<flow>.json` (`pass` when none is committed), and one that differs fails,
  naming the `--accept` that takes it.
  Each result's `spend` says what its cell cost, by agent: the flow's calls
  `recorded` and `replayed`, its steps', its misfits' (`answer_misfit`) and its
  failed calls' (`answer_lost`),
  the calls `modelPerson` and `modelJudge` make
  as `person` and `judge` (one written by hand counts each call it reports
  by `countCall(usage)`), each
  `{ calls, unpriced, credits, input, output }`
  ([eval](../commands/eval.md)).
  So an eval holding a change written to fail, as a corpus's `bench`
  (`dims-halved`) and `answer` (`uncited`) do, fails `pnpm evals` until its
  result is accepted and committed; `psytogen add corpus` prints both accepts.
  `--accept` writes the cells run into `<flow>.json`, to review and commit;
  A CI the project sets up runs `pnpm evals` and never accepts; `psytogen new`
  writes no workflow.
  Exit 0 every cell agrees, 1 one differs, 2 a cell that did not finish.

- Evals on the map: declare each eval in its module's `evals.ts` as
  `psytogen add eval` writes it, `defineEval({ name, module, flow })`;
  its points, changes and `pass` rule are read from its `<flow>.eval.ts`, never
  declared, and stating one is refused.
  `psytogen check` reports an eval file no declaration names
  (`undeclared-eval`), a declaration with no file (`eval-file-missing`), naming
  a flow no module declares (`eval-flow-unknown`), or whose cases are refused,
  as `psytogen eval` refuses them (`eval-cases-refused`).
  A declared eval with no committed `<flow>.json` is counted in
  `evals with no accepted result: N`, a warning that leaves the exit code
  alone, each named with the accept that gives it a result,
  `psytogen eval <Module>.<flow> --accept`; `psytogen view`'s Evals screen says
  `no accepted result` of it, since a run writes no result until accepted.
