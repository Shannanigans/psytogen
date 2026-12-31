# `psytogen end`

## Usage

```text
  psytogen end <flow id> --reason <text> [options]
                                   a flow instance ended for good, waiting or
                                   held, who ended it and why recorded on its
                                   journal

end:
  <flow id>             the flow instance's id, as its journal holds it
                        (Order.fulfil:Order-1)
  --reason <text>       why it is ended, recorded on its end; required
  --by <party id>       who ended it, a party id such as user:<id>,
                        recorded on its end; none when not given
  --database <url>      as trace; the end is written there
  the other options do not apply to end
  exit 0 the flow ended; 2 refused, one line on stderr
```

## Reference

`end <flow id> --reason <text> [--by <party id>] [--database <url>]` ends a
flow instance for good, from outside its body, through `@psytogen/flow`'s
`endFlow`: one `flow_failed { error, by?, reason }` appended on the flow's
journal, `by` the party id `--by` names in the one form every engine fact names
a party (`user:<id>`, `agent:<id>`, …; [the store](../topics/the-store.md)),
absent when it is not given, `error` the text `ended by <by>: <reason>`, or
`ended: <reason>` with no `by`, fenced at the journal's highest `seq` as its row
holds it, then `ended <id> at seq <n>: <reason>` printed, exit 0. An instance
that closed or was migrated goes on in a later segment of its thread, and any of
its ids ends the current one, the line naming it, `ended <id>#2 (the current
segment of <id>) at seq <n>: <reason>`. The flow's state is then `ended`, a
state of its own beside `completed`, `failed` and `closed`: a run fails
`FlowFailed` and runs nothing, a signal fails `FlowEnded`, `view`'s Instances
draws it `ended`, and the worker sweeps it no more. The end tells the flow's
parent in the same append, as every
end does, so a parent waiting on the ended flow takes it ([the flow at run
time](../topics/the-flow-at-run-time.md)); it reaches no inbox, thread or child
of its own: the children it started run on, and the ended id is taken for good,
no flow started there again. A standing flow, one its `registration.ts` names in
`standing`, is the one kind that can go on after its end, when somebody begins
it again by [`psytogen migrate <id> --apply --by <party
id>`](migrate.md#a-standing-flow-begun-again); to keep it stopped, take it out
of `standing` first. A delivery to an outside party
(`outside:<Module>.<gateway>/<destination>`) is ended so too, its segment's id
taken for good: a message it was held or retrying at is set aside, and since a
party's thread never ends the same append starts its next segment past that
message, which delivers the messages behind it ([the
store](../topics/the-store.md), a message's delivery). The line names that next
segment, `ended <id> at seq <n>, its thread going on as <id>#2: <reason>`.

An end stops at an earlier end. Given an id whose thread was ended from outside
at that segment or a later one and has gone on since, as a delivery's does, the
command is refused, so given twice it sets one message aside; to end the next
one too, give the id the first line named, or the refusal's. A close or a
migration on the way is followed as before, so the first id of a standing flow
begun again ends the segment it goes on as.

The database is `trace`'s: `--database`, else `DATABASE_URL` in the shell, else
`DATABASE_URL` in the project root's `.env`, the working directory re-based as
`check` re-bases a root, never printed. Unlike `trace`, this command writes
there: in a checkout whose `.env` names a production database, `psytogen end`
ends that database's flow with no further question.

Any instance that is not over is ended, whatever its row's state: `waiting` for
a signal, a deadline, a child or a person, `held`, or `open`, `running`,
`retrying` or `failing` with no worker at it. So an instance of an older version
that no worker will run is ended without waking it, and so is one whose work an
engineer moved to another flow: a script reads the old one (`snapshotOf`, [the
flow at run time](../topics/the-flow-at-run-time.md)), starts the other flow as
any is started, and this command ends the old. An instance that takes a signal
its body ends by, and cleans up after, is better ended by that signal: this end
runs none of the body.

What the instance left open:

- its wait, and a timer or a deadline with it, stays on the journal with no end
  and wakes nothing;
- each request it had put to a person is withdrawn in the same append, so an
  answer after it is refused;
- a signal on its inbox that no run took, a `retry` among them, stays there
  untaken, and one sent after the end is refused;
- a step it was between two attempts of is not tried again; what an attempt did
  outside the journal is not undone;
- its parent takes the end; its children run on.

Each refusal is one line on stderr, exit 2, nothing written:

- no instance there, `psytogen: end: <id> is not ended: no flow is recorded
  there; next: give a flow instance's id`;
- one that is over, `psytogen: end: <id> is not ended: it is over already
  (completed); next: end one that is not`, `(failed)` or `(ended)`, `<id>` its
  thread's current segment; one erased of a person is over, so it is refused so;
- one whose thread was ended already and goes on, `psytogen: end: <id> is not
  ended: it was ended already, by <by> at <time>, and its thread goes on as
  <id>#<n>; next: give that id to end that one`, the first `<id>` the segment
  that end was made on, `<time>` in ISO 8601, `by <by>` left out where the end
  names nobody;
- one a worker is running, whose lock it holds, in a step this moment,
  sleeping through a timer or a delay between two attempts shorter than its
  sweep interval, or letting go of one it has just held, which reads `held` a
  moment before its lock is free, `psytogen: end: <id> is not ended: it is
  running now; next: end it again`;
- a fact landed on the journal, or the parent's segment closed, between the
  end's read and its append, `psytogen: end: <id> moved while it was read; read
  it again`;
- a journal that cannot be read, `psytogen: end: cannot read the journal: <its
  first line>`, the URL and its password taken out of it;
- no database, `psytogen: end needs a database: --database <url>, DATABASE_URL
  in the shell, or DATABASE_URL in the project root's .env`, and an
  `psytogen.ts` in the working directory that cannot be read when its `.env` is
  looked for, `psytogen: end: psytogen.ts: <its first line>`;
- no id, `psytogen: end needs a flow id: psytogen end <flow id> …`, the usage
  whole; more than one, `psytogen: end takes one flow id, got <n> ("<a>",
  "<b>"[, …]); quote an id that holds a space: psytogen end <flow id> …`; no
  `--reason`, or an empty one, `psytogen: end needs --reason <text>: psytogen
  end <flow id> …`; a `--by` that is no party id, an empty one among them,
  `psytogen: end's --by must be a party id, <kind>:<name> such as user:<id>:
  psytogen end <flow id> …`.

It takes the lock a worker runs the instance under, as `migrate` does, and its
append is fenced at the journal's highest `seq`, so of an end and a run one
takes the instance and the other writes nothing:

- A worker that picks the instance up first makes the end refused as running;
  run again, the end is refused as over, or lands where that run stopped.
- An end that holds the lock makes the worker leave the instance to its next
  sweep, which no longer finds it.
- A run in process that takes no lock (`runFlow`) is stopped by the fence: an
  end landing first makes its next write stale, and it writes nothing more.
- Two ends at once by one id: one lands, and the other is refused as running, as
  over or as ended already, a delivery's too.
- A `retry` on a held instance's inbox and not yet taken does not stop the end;
  one sent after the end is refused.

See also: [resume](resume.md), [migrate](migrate.md), [view](view.md),
[the flow at run time](../topics/the-flow-at-run-time.md),
[a project's flows](../topics/project-flows.md),
[exit codes](../topics/exit-codes.md).
