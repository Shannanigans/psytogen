# `psytogen eval`

## Usage

```text
  psytogen eval <Module>.<eval>[/<case>][:<point>] [--change <name>]
       [--accept] [root]
                                   run an eval's cases at its points under
                                   its changes, only when asked; exit 1 when
                                   a verdict differs from the committed one;
                                   with --accept-run <file>, one finished run
                                   written into the committed result

eval:
  <Module>.<eval>       the declared module's eval, its file
                        <module path>/evals/<eval>/<eval>.eval.ts, run by the
                        project's Vitest with vitest.evals.config.ts
  /<case>               one of the eval's cases, cases/<case>.history.json
                        beside its file; default every case
  :<point>              one of the eval's points; default every point
  --change <name>       one of the eval's changes; default every change
  --accept              write the cells run into the committed result
                        (<eval>.json); without it the result is never
                        written
  --accept-run <file>   write one finished run into the committed result,
                        running nothing: <file> as .psytogen/evals/ names it,
                        <Module>.<eval>/<stamp>--<case>--<point>--<change>.json,
                        its cell's entry alone; refused for a run not
                        ended, failed or unreadable, another eval's, or a
                        case, point or change the eval does not hold;
                        never with /<case>, :<point>, --change or --accept
  exit 0 each cell agrees or accepted; 1 one differs; 2 refused or unfinished;
       130, 143, 129 a signal
```

## Reference

```text
  each cell writes a run file under the root's .psytogen/evals/, which the
  project ignores; it agrees when its verdict is the committed one for its
  cell, or pass when none is committed; exit 0 when every cell
  agrees or was accepted, 1 when one differs (its line names the --accept
  that takes it), 2 when a cell did not finish (an unknown case, point or change
  among them) or the eval is unknown; Ctrl-C, SIGTERM or SIGHUP is sent on
  to the project's Vitest and its workers, whose end is waited for (SIGKILL
  after 10 s), then exit 130, 143 or 129
```

`eval <Module>.<eval>[/<case>][:<point>] [--change <name>] [--accept] [root]`
runs one eval's cells, each case at each point under each change, or one case,
point or change alone; a case is a recorded history,
`cases/<case>.history.json` beside the eval's file, read from the files there
and never declared, `recorded` recorded by the eval's first run when its file
is absent and no other ever recorded: a case's name other than
`^[a-z][a-z0-9-]{0,63}$`, or a case file that is no history, is a refusal
naming it, as is a case of another flow than `recorded`'s; a case's
outcome, `cases/<case>.outcome.md` beside its history, is listed with it
(an outcome of no case, or empty, refused naming it), rated against by the
judge and ruling the case's verdict by the eval's `pass.score` alone; while
the run forward asks what the recording asked, the signals the case's waits
took answer its waits, and from the first fact that differs the eval's
person, [project evals](../topics/project-evals.md) says how; a point a
case's history never reaches is left out for that case, one line
`<Module>.<eval>/<case>:<point>: left out, the case's history never reaches
the point`, never a failure, but a point run that no case reaches fails as
`recorded`'s line, and a case and point given that leave nothing to run are
refused naming each left out. A case is added by writing an instance's history
there, `<module>` the module's path:
`psytogen history <id> --out <module>/evals/<eval>/cases/<case>.history.json`.
Each cell writes a run file under the
root's `.psytogen/evals/` (ignored), its result and the facts its run forward
wrote after the cut, each whole, its ids the recorded run's (`replayed`), what
its person is (`person`: `modelPerson`'s `{ model: true, sight }`, `sight`
`informed` or `blind`; one written by hand `{ model: false }`, a script, unless
its `is` says otherwise) and who gave each signal the run forward took
(`answers`, each `{ seq, by }`, `seq` the `wait_ended` that took it, `by`
`recording` or `person`); where it left the recording is its first `differing`;
the facts are compared as recorded, so a case's history recorded before a
step's used-up attempts and a refused guard were worded, ending in one's
`flow_failed`, differs there, its text the failure's tag and fields where the
run forward writes its words
([the flow at run time](../topics/the-flow-at-run-time.md));
a run forward that waits with no `wait_started` of the wait dies, a `Waiting`
its body made itself;
only `--accept` writes the cells run into the committed result, rewriting only
those entries, which keep `person` of the three, after `reason`, and neither
`replayed` nor `answers`.
A result's `spend` keeps what each agent spent in its cell apart, each part
`{ calls, unpriced, credits, input, output }` as `costOfSteps` counts steps:
`recorded` and `replayed` the flow's steps after the cut to the point's stop
as recorded and as run forward, `person` and `judge` the calls
`modelPerson` and `modelJudge` made, each priced by the run's rates as an ask
is, a call on a model they do not price unpriced; a recorded answer, a
scripted person and a judge that asks no model spend nothing.
A recorded cost that was corrected is read as corrected, in the comparison and
in `recorded`.
A person or judge written by hand counts each model call it reports by
`countCall(usage)`, priced as theirs are; one that reports none spends
nothing, whatever model it asks.
An answer of `modelPerson` or `modelJudge` that does not read as the JSON
asked of it fails the cell `Unreadable`, in the words `the eval's <person or
judge> answered what does not read as the JSON asked of it: <the answer as
JSON, cut at 200 characters>; next: evaluate again, or give the <person or
judge> a model that answers in that JSON`.
Exit 0 every cell agrees with the committed result or was accepted, 1 one
differs, its line naming the `--accept` that takes it, 2 a cell that did not
finish, a run forward that ends held among them (a body's mistake, or a step out
of attempts without `final: true`).
The project's Vitest runs in a process group of its own: `SIGINT`, `SIGTERM` and
`SIGHUP` to `psytogen eval` are sent on to the group, its fork workers with it
(Vitest's main process, signalled alone, may exit and leave its worker running
the cell), its close is waited for, `SIGKILL` sent to the group once Vitest's
own teardown bound passes without it (`teardownTimeout`, 10,000 ms), the
scratch directory `psytogen-eval-*` removed, and the command exits 128 plus the
signal's number, 130, 143 or 129, with no `did not finish` line;
a run so stopped leaves its run file without an end, read interrupted.
The group's leader is a small Node process of Psytogen's own (`LIFELINE`) that
runs the Vitest command in the group and holds a pipe from `psytogen eval`
(never written): when `psytogen eval` is gone without sending a signal on,
`SIGKILL` among the ways, the pipe ends and the leader sends the group
`SIGTERM`, then `SIGKILL` after the same 10,000 ms, so no Vitest outlives it
where a terminal's Ctrl-C would no longer reach; on Windows, which has no
process groups, Vitest is run alone.

A committed result that is not one, `{ eval, flow, results }`, each entry naming
its `case`, `point` and `change`, and `"by": "outcome"` after its verdict
when the case's outcome ruled it, its `person` after its `reason` where it was
accepted with one (an entry accepted before it says none and reads as before),
and holding its `spend`, as `psytogen check`
reads it (`readEvalResults`), or that is another eval's (a result of a form
before cases or `spend` among them: remove it, run the eval and accept
again), is refused in
one line naming it, exit 2, before anything runs or is written; the eval's own
`committedResults` reads it by the same rule, and `--accept` and
`--accept-run` write it whole, a temporary file beside it renamed over it.

`eval <Module>.<eval> --accept-run <run file> [root]` writes one finished run's
result into the committed result, running nothing: the run file as
`.psytogen/evals/` names it,
`<Module>.<eval>/<stamp>--<case>--<point>--<change>.json`, its cell's entry
alone rewritten from the file's `cutAt`, `until`, `verdict`, `by`, `score`,
`reason`, `person`, `spend` and `differing` (the eval's cases, points and
changes as `sightEvals` reads them), every other entry as it was; a run file
of a form before `spend`, `person` and `answers` cannot be read;
one line and exit 2 for a run that has not ended (or was interrupted), failed,
cannot be read, is another eval's or names a case the eval does not hold or a
point or change it does not declare, while its `cases/` holds an entry the
run refuses (no case, no outcome, or the outcome of no case), and for a run
file or committed result that is a link, a second name of a file or under a
directory leading out of the root, the result's checked just before it is
written, nothing written through it, and for a result that cannot be written
(`<result> cannot be written (EACCES); nothing written`, the code the system
gave); never with `/<case>`, `:<point>`, `--change` or `--accept`.

`psytogen view`'s Evals screen runs one cell (`R`), accepts one run (`A`) and
stops the run it started (`S`, `SIGINT` as Ctrl-C sends it here)
through the command's own `evalAnswer`, each asking first, as
[view](view.md)'s Acts says: the same files written, the same lines answered,
and a run there spends what it spends here, a model's credits where the flow,
its person or its judge asks one; an accept there is refused where the run file
or the committed result changed since the page read them.

The eval file learns what to run from the environment `psytogen eval` gives its
Vitest, `EVAL_ENV`: `PSYTOGEN_EVAL_CASE`, `PSYTOGEN_EVAL_POINT`,
`PSYTOGEN_EVAL_CHANGE`, `PSYTOGEN_EVAL_ACCEPT`, `PSYTOGEN_EVAL_RUNS` and
`PSYTOGEN_EVAL_REPORT`, which
`@psytogen/flow`'s `evalCells`, `acceptRequested`, `evalRunsDir` and `reportRun`
read themselves through `environmentConfigProvider` when handed no record or
path.

On a terminal (stdout a TTY) its Vitest child's output and its verdict lines
are cleaned line by line, each control character U+FFFD (the
[design language](../topics/design-language.md)'s rule); piped, as written.

A history holding a fact an erasure took text out of ([the
store](../topics/the-store.md)) is refused as a broken file is, `historyAt:
<file> holds <kind> at <seq> of <id>, erased <when>, the text of <person>, by
<by>: no eval runs on what is left; next: take the case out of the eval, or
write it from an instance not erased`: no cell of the eval runs, and nothing is
written or accepted.

See also: [view](view.md), [declarations](../topics/declarations.md),
[scripts](../topics/scripts.md), [exit codes](../topics/exit-codes.md).
