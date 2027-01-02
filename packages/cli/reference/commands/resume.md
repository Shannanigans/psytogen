# `psytogen resume`

## Usage

```text
  psytogen resume <flow id>|<Module>.<agent type> [--by user:<id>] [options]
                                   a held flow instance resumed by a retry
                                   on its inbox, or every held instance of
                                   an agent type, who resumed each recorded

resume:
  <flow id>             the held flow instance's id, as its journal holds it
                        (Order.fulfil:Order-1)
  <Module>.<agent type>
                        an agent type of the project, as its map reads it:
                        each of its held instances resumed, a page of 100 at
                        a time by cursor, each counted
  --by user:<id>        who resumed it, a person's party id, recorded as the
                        retry's sender; none when not given
  --database <url>      as trace; the retry is written there
  --format <format>     text | json; default text
  it runs the project's psytogen.ts, as check does: who may resume and which
  names are agent types are read from its map; the other options do not apply
  exit 0 every one resumed; 1 an agent type's held instance not resumed; 2
  refused, one line on stderr, nothing written
```

## Reference

`resume <flow id> [--by user:<id>] [--database <url>]` resumes a held flow
instance from outside its body: one `message_received { name: "retry", payload:
{}, from? }` on its inbox, staged by the `resume` service through
`@psytogen/flow`'s `stageSignal` and committed by `runService`, as every
`retry` is. `from` is the party `--by` names, a person, `user:<id>`, the one
party the engine records as a sender from outside a flow; absent when it is not
given. It prints `resumed <id>: retry at inbox seq <n>[, from <by>]`, exit 0,
`<n>` the retry's `seq` on the inbox, read after its commit. Any id of the
instance's thread resumes its current segment, the line naming it, `resumed
<id>#2 (the current segment of <id>): …`. The worker takes
the retry at its next sweep and its run records `flow_resumed { signal, by?,
worker }`, `by` the retry's `from`, then runs the body again from the top
([the flow at run time](../topics/the-flow-at-run-time.md)); with no worker
running, the flow stays held, the retry waiting on its inbox. One held
for its budget is resumed so too, its spend begun again; a cost corrected
downward ([reprice](reprice.md)) never resumes one by itself. An instance
of another version than the worker runs stays held alike: [migrate](migrate.md)
crosses it, with no retry.

The retry is admitted by the rule of whoever holds the database, stated by the
service in place of the retry's answer, as a control signal's sending service
may state its own ([the service layer](../topics/the-service-layer.md)): the
engineer holding the database resumes what a project reserves for its admins,
as `psytogen end` ends it. The flow's waits are those its code lists, as the map
reads them: the command maps the project at the working directory's root, as
`check` does, running its `psytogen.ts`, and a delivery's from its gateway's
`deliveryFlow`.

`resume <Module>.<agent type>`, the argument the name of an agent type of the
project as its map reads it (a flow `add agent-type` writes, one `agentType(…)`
call), resumes every held instance of the agent type, an agent at its party id
and a conversation alike, each as one id is resumed: the held rows of the agent
type's flow are read a page of `ROWS_PAGE`, 100, at a time by `@psytogen/flow`'s
`statePage`, each page after the last row of the one before, never by an offset,
until a page comes short, on one store opened for the run and closed after. Each
row's retry is fenced at the state it leaves, so a run never resumes one hold
twice, two runs at once resume each hold once between them, and a row resumed
leaves the pages the run has still to read: a held row's `due` is none, or the
epoch once a retry wakes it, so a resume only moves it before the cursor. An
instance held only after the run passed its place is left to the next run. An
instance of another flow is never read. An agent type's name is always the agent
type; any other argument is one flow's id.

It prints each instance's line as one resume prints it, a line break in an id
written `\n` so each instance is one line, then `resumed <n> of <agent type>'s
held instances[, from <by>]`, with `; <m> not resumed` when a row was refused
for its own state (one that ended or moved since the page was read, or whose
hold a retry on its inbox resumes already), each such row's refusal one line on
stderr and the run going on, or `: none is held`. A refusal that is no row's
own stops the run, its line on stderr: an agent type whose code lists no
`retry`, or answers it `flow`, which no caller's retry resumes, and a journal
that cannot be read. Exit 0 every held row read resumed, or none held; 1 a row
not resumed, or a stop once a row was tried, with `; stopped, the rest not
read`; 2 a stop before any was, its one line, nothing written.

The database is `end`'s: `--database`, else `DATABASE_URL` in the shell, else
`DATABASE_URL` in the project root's `.env`, never printed; this command
writes there, on a store opened for the resume alone and closed after.

An erasure of the person a held flow waited on changes nothing of the resume: a
held flow is not over, so its journal is whole and its body reads what it read
before, and the erasure is asked again once it is over ([the
store](../topics/the-store.md)). One erased is over, and is refused as any is.

Only a held flow is resumed. Each refusal is one line on stderr, exit 2,
nothing written:

- a flow that is not held, `psytogen: resume: <id> is not held (<why>): only a
  held flow is resumed; next: resume it once it is held`, `<id>` its thread's
  current segment and `<why>` an end (`completed`, `failed` or `ended`), or a
  state that can still run; of a standing flow's own instance that failed or was
  ended the line ends with the command that begins it again, `next: begin this
  standing flow again, psytogen migrate <id> --apply --by user:<id>`
  ([migrate](migrate.md#a-standing-flow-begun-again));
- no flow recorded at an id that names no agent type either, `psytogen: resume:
  <id> is not held: no flow is recorded there, and no agent type the project's
  map reads is named so: only a held flow, or an agent type's held instances, is
  resumed; next: give a held flow's id, or an agent type's name, <Module>.<agent
  type>`;
- a hold a retry on its inbox resumes already, `psytogen: resume: <id> is
  resumed already, by the retry at its inbox's seq <n>: only a held flow is
  resumed; next: resume it once it is held`;
- a fact landed on its journal between the resume's read and its append, an
  end or a run among them, `psytogen: resume: what this call read changed
  before its writes landed`; a delivery's or an agent's resume is run again
  instead, reading what landed;
- a message landing on its inbox meanwhile makes it read the hold again, five
  tries in all (`HOLD_ACT_TRIES`): another resume is refused as above, any
  other message leaves it to land, and an inbox moved at each try is `psytogen:
  resume: <id>'s inbox moved while it was read, at each of 5 tries; next:
  resume it again`;
- a flow whose code lists no retry, `psytogen: resume: <flow>'s code lists no
  retry among its waits, as the map reads it, so nothing resumes <id>; next:
  list retry in its waits, or end it`; a `retry` answered `flow`, the engine's
  sentence;
- a journal that cannot be read, `psytogen: resume: cannot read the journal:
  <its first line>`, the URL, its user and its password taken out of it;
- no database, `psytogen: resume needs a database: …`, as `end`; a project
  that does not map, `psytogen: resume: <its first line>`;
- no id or more than one, as `end`; a `--by` that is no person's party id,
  `psytogen: resume's --by must be a person's party id, user:<id>: psytogen
  resume <flow id>|<Module>.<agent type> …`.

It takes no lock and no key: the retry is fenced at the inbox's highest `seq`
and, by a write of no facts, at the journal's, as its read found them, so of
two resumes of one hold one lands and the other is refused, nothing of it
written, and a resume after an end is refused so; an end after a resume lands
while no worker has taken the retry ([end](end.md)); a hold resumed already is
refused by the engine's one reading of it (`withResume`), so no second retry
waits on the inbox for a later hold its sender never saw.

`--format json` writes the same as one object, keys sorted: `resumed`, each its
`id`, `segment` and the `seq` of its retry in its inbox, `refused` (`id`,
`reason`), and `stopped`, why the rest was not read, where it was not. Each
refusal is on stderr too, and a run refused whole, exit 2, writes no object.

See also: [end](end.md), [migrate](migrate.md), [view](view.md),
[the flow at run time](../topics/the-flow-at-run-time.md),
[a project's agent types](../topics/project-agent-types.md),
[exit codes](../topics/exit-codes.md).
