# `psytogen migrate`

## Usage

```text
  psytogen migrate <flow id>|<Module>.<flow>|--every
       [--before <step>|--to <seq>] [--apply] [options]
                                   a flow instance, or every open instance of
                                   a flow started at another version, shown as
                                   it would cross to the version its code
                                   states now; with --apply, crossed

migrate:
  <flow id>             the instance's id, as its journal holds it
                        (Order.fulfil:Order-1): open, held or failed, or a
                        standing flow's own, ended, begun again
  <Module>.<flow>       a flow of the project, as its map reads it: its open
                        instances, a page of 100 at a time by cursor
  --every               every flow of the project so, in place of one
  --leave-waiting <Module>.<flow>
                        with --every: a refusal of this flow's is no failure
  --before <step>       carry each answer before this step's, wait's or guard's
  --to <seq>            carry the answers up to this fact of the journal
  --apply               write it; without it nothing is written
  --by <party id>       who migrates it, a party id such as user:<id>, recorded
                        on the old segment's end; none when not given, but
                        required where an ended standing flow is begun again
  --database <url>      as trace; the migration is written there
  --format <format>     text | json; default text
  it runs the project's psytogen.ts, as check does, and the flow's own code,
  from its module's registration.ts; the other options do not apply
  exit 0 every one migrated, or shown with no problem; 1 an instance of a flow
  not migrated; 2 refused, one line on stderr
```

## Reference

`migrate <flow id>` crosses one instance to the version its flow's code states
now, by `@psytogen/flow`'s `migrate` and the `migrations` the flow declares
([the flow at run time](../topics/the-flow-at-run-time.md)): the answers its
body passed are carried into the thread's next segment, `<id>#2`, where the new
body asks first for what it is not given. It is a dry run unless `--apply` is
given: the new body is replayed over what it would be given, no step's effect
run and nothing written. An instance at the flow's own version is reset, the
same crossing with no migration stated. One that waits, is held or failed may be
named, and one ended by `psytogen end` where it is a standing flow's own
([below](#a-standing-flow-begun-again)); no run and no worker
migrates one. Any id of the instance's thread names
its current segment, the line saying so, `migrated <id>#2 (the current segment
of <id>) from … as <id>#3`.

`--every` is `migrate <Module>.<flow>` of each flow of the project in turn, by
name: one with nothing to say is left out, an instance refused leaves the
others of its flow and the flows after it to be migrated, each instance in a
transaction of its own, and the run then exits 1. A flow under `--leave-waiting`
is migrated like any other, its refusals printed, and is no failure.

Each instance is one line, a line break in a name written `\n`, the same with
`--apply` but for its first words, `migrated` for `would migrate`, and what a
dry run cannot know; cut here to fit:

```text
would migrate <id> from version "1" to "2" as <id>#2: carries create, price;
  first asks for step check; not reached: step price
```

- `carries`, the step, wait and guard answers handed on, by name, `<name> (<n>)`
  for one given more than once, or `nothing`;
- `its input is now <JSON>`, where the migration changed the input: what it made
  of it, before the new version's schema reads it, cut to its first 120
  characters;
- `first asks for`, what the new body runs live first, a wait still open among
  it, or `asks for nothing more`;
- `its budget of <n> credits is spent already (<m>), so no model is called until
  it is given a larger one`, where that first step is an ask whose budget, its
  own or the flow's, is reached: it is refused, or an agent held, whose `retry`
  begins the spend again too; an ask the new body reaches later is not looked
  at; what a budget counts is each cost as last corrected
  ([reprice](reprice.md));
- `not reached`, each carried answer the new body had not asked for by then: one
  it asks for later, or a name it lost;
- `leaves out <step>, what it wrote to <entities> kept`, each completed step not
  carried that wrote to an entity, started a flow or opened a request: it runs
  again where the new body still has it;
- `runs again <steps> where version "<v>" has them, and a dry run cannot know
  whether a step may run twice`, each completed step not carried, whatever it
  did: no effect is run dry, so an order already dispatched reads `would
  migrate` though its `dispatch`, run again, fails it for good. Read what each
  step named does before `--apply`, and cut after one that may not run twice;
- `<parent>, told of its failure, is told of the next end too`, for a failed
  child: its parent's inbox then holds both ends.

`--before <step>` and `--to <seq>` are where the engine's snapshot ends, the one
given to every instance of a flow; not both. `--to` past the last fact carries
them all. A migration whose `snapshot` names a cut of its own ends there. A
step so left out runs again, what it spent still counted.

`migrate <Module>.<flow>`, the argument the name of a flow of the project as its
map reads it, an agent type or a gateway's delivery among them, takes the
flow's open instances, a page of `ROWS_PAGE`, 100, at a time by
`@psytogen/flow`'s `statePage`, each page after the last row of the one before,
never by an offset, on one store opened for the run and closed after. Each one
started at another version than the code's, as its row's `version` says, is
crossed as one id is, and one at
the code's version is passed over, so a second run finds only what the first did
not migrate. An instance that moved behind the cursor while the run read is left
to the next run. To cross some and leave the rest to drain, name each by its id:
`--apply` on a flow crosses every one its dry run lists.

The instances' lines are followed by a count, `would migrate <n> of <flow>'s
open instances of another version than "<version>"; nothing written, --apply
migrates them`, or `migrated <n> of …`, with `; <m> not migrated` when one was
refused, or `: there is none`. A failed instance is not open and not among them,
so where some failed at another version a last line says how many and names the
last ten of each version, one ended from outside, its state `ended`, not
counted:

```text
not among them, 1 of Order.fulfil's instances failed at another version:
  version "1", Order.fulfil:1036; next: migrate each by its id,
  psytogen migrate <flow id>
```

Those erased of a person are not in that count: `<n> of <flow>'s failed
instances are erased, which no migration takes`.

An instance refused is one line on stderr and the run goes on; a journal that
cannot be read stops it, `; stopped, the rest not read`. Exit 0 every instance
read migrated, or shown with no problem, or none there; 1 one refused, or a stop
once one was tried; 2 a stop before any was.

An instance is refused with one line on stderr, `psytogen: migrate: <id> is not
migrated: <why>`, nothing written of it; named alone, exit 2:

- an erasure took a person's text out of its journal, or of a message sent to it
  that it has not read, `it is erased <when>, the text of <person>, by <by>: a
  new segment would run on what is left; next: start a new flow`, dry and under
  `--apply`, before anything else is asked of it;
- it completed;
- it was ended by `psytogen end`, `it was ended for good, ended by <by>:
  <reason>`, and is not the instance a worker began of a flow that
  `registration.ts` still names in `standing`; that one is refused without
  `--by`, the line ending `next: say who begins this standing flow again, --by
  user:<id> (by in code)`;
- named by an earlier segment's id, its current segment is at the code's version
  already and neither failed nor is held, so the command run twice crosses once,
  and one that failed again is reset by the id it was started at; its own id
  opens it again whatever its state;
- named by an earlier segment's id with `--to`, a `seq` of another journal;
- a version no entry of `migrations` names, or an entry that throws;
- a `--before` its journal does not hold: it has not reached that step, or
  never had one of that name;
- with `--apply`, one a worker is running, whose lock it holds: `it is running
  now; next: migrate it again`, and one that `moved` or `closed` `while it was
  read`;
- an input the new version cannot take, carried or transformed, with or without
  `--apply`: `the input it would start with is not one version "2" of
  Order.fulfil takes: country: Missing key`, the line ending `next: supply it
  in the transform of migrations["1"]`;
- a problem the replay found, with or without `--apply`: the new body throws,
  parts from what it is given or fails on a failure it carries, the line saying
  what the instance carries and what was not reached. A payload a wait took is
  read by the new version's schema there; a step's answer has none, so one of
  another form is found only where the body fails on it.

These stop the command, exit 2, nothing written: an id the journal does not hold
that names no flow either; a flow the map does not read, that its module's
`registration.ts` does not list, or whose code will not load, `psytogen:
migrate: <file>: <its first line>`; a project that does not map; no database,
as `end`; a journal that cannot be read, the URL, its user and its password
taken out of the line; no argument or more than one; `--before` with `--to`; a
`--to` that is no whole number of 1 or more; a `--by` that is no party id.

`--format json` writes the same as one object, keys sorted: `applied`, and
`flows`, each flow read with anything to say, one named by an instance's id
included, its `flow`, `version`, `migrated`, `refused` (`id`, `reason`),
`failed`, as [versions](versions.md)' own, an erased count among them marked
`erased`, and `stopped`, why the rest was not read, where it was not. Each of
`migrated` is one line's facts: `id`, `segment`, `next`, `from`, `to`,
`carries` (`name`, `count`), `input`, `asksFor`, `exhausted`, `notReached`,
`leavesOut`, `runsAgain` and `told`, one that says nothing left out. Every
refusal is on stderr too, and the exit codes are the text's; a run `--every`
that stops, exit 2, writes the flows read before it.

### A standing flow begun again

A flow a module's `registration.ts` names in `standing` is begun by the worker
once, at `<Module>.<flow>:standing`, and is meant to run always. Ended by
`psytogen end`, it does nothing more, and no boot begins it again: each prints a
line that ends with the command that does:

```sh
psytogen migrate Erasure.walk:standing --apply --by user:<id>
```

- `--by` is required, on a dry run too. The old segment's `flow_closed` records
  it, after the end, whose own `by` and `reason` stay on the journal.
- It goes on where it stopped: what it did is carried, and an open wait keeps
  its deadline, so one that was to wake tomorrow still does. A step it was ended
  in runs again, as after a crash: what the step staged was never written, so
  nothing is written twice, but a call it made outside the journal is made
  again. `--to 1`, with the id of the segment that was ended, runs it from the
  top instead, and each step so run again writes again.
- Asked twice, or by two people at once, it is begun again once, and the other
  is refused. The next worker's sweep runs it; one running now needs no restart.
- One that failed for good is begun again by the same command, `--by` or not.
- `psytogen migrate <Module>.<flow>` never takes an ended one.

To stop a standing flow and keep it stopped, take its name out of `standing`,
deploy that, then end it with `psytogen end`. A boot then says nothing of it and
this command refuses it, as it does any flow ended for good. Taken out of
`standing` alone, one already begun runs on.

### The code it runs

The flow's code is what the worker runs: the command maps the project at the
working directory's root, as `check` does, running its `psytogen.ts`, then
imports `registration.ts` of the flow's module, and with it the module's
`deps.ts` and everything they import. The new body runs from its top in the
replay, so what it does outside a `step` is done. Do not run it on an untrusted
branch outside a sandbox. Deploy the new version first: a worker still at the
old one leaves a migrated instance as it stands, for a worker that runs the new.

The database is `end`'s: `--database`, else `DATABASE_URL` in the shell, else
`DATABASE_URL` in the project root's `.env`, never printed; with `--apply` this
command writes there.

See also: [add migration](add-migration.md), [resume](resume.md), [end](end.md),
[versions](versions.md),
[the flow at run time](../topics/the-flow-at-run-time.md),
[exit codes](../topics/exit-codes.md).
