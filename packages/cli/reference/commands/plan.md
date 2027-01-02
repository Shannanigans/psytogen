# `psytogen plan`

## Usage

```text
  psytogen plan [root] [--database <url>] [options]
                                   what a deploy of this code would meet on
                                   the database it is deployed to, and
                                   whether it may go ahead; writes nothing
                                   to the database but by --mark-undone

plan:
  root                  as versions; default "."
  --database <url>      as versions; the database being deployed to
  --leave-waiting <Module>.<flow>
                        go ahead though instances of this flow would wait,
                        run by no server; repeated, a flow each; a flow
                        neither the code nor an open instance names is refused
  --safe-change <Module>.<flow>:<mark>
                        go ahead though instances of this flow would go on by
                        code changed with its version the same; the mark, which
                        the plan prints, is that one change's; repeated
  --stay-paused <migration>
                        as the deploy states it: a version without this
                        migration stays paused where this one never starts;
                        one this code does not hold is refused
  --mark-undone         a migration of the database that failed before, of
                        which nothing is left, is marked rolled back, so it is
                        applied again; the one write a plan makes
  --format <format>     text | json; default text
  --why-failed          no plan: why the migration of the database that
                        failed did, in Postgres's words, its statements run
                        once more and undone, and what is left of it; with
                        --database and --mark-undone alone
  exit 0 the deploy may go ahead; 1 it must not as it is, the last line
  saying why, or a migration failed; 2 refused, one line on stderr
```

## Reference

`plan` is run by the code about to be deployed, on the database it is deployed
to. In a project with [`add deploy`](add-deploy.md) it is a step of
`deploy/pre-deploy.sh`, before anything is changed and again after:

```text
flows with instances open at another version: 1
  Order.fulfil · version 1 to 2 · 3 open, 3 not carried: no migration stated
  from version 1; next: psytogen add migration Order.fulfil --from 1
facts this code cannot read: none
the database's migrations to apply: 20261227014640_paid
  20261227014640_paid: where one of its 2 statements fails, those before it
  stay; next: while no database you keep has it, put them all between one
  BEGIN; and one COMMIT;
read models to rebuild once this version runs: Order.totals
settings not set here: MAIL_FROM, RESEND_API_KEY
steps before this version starts: the plan · the servers paused · the
  database's migrations · rows found wrong, folded again · the plan again, on
  the migrated database · the flows' instances carried to this version
where this version never starts: the older one serves again 5 minutes after
  the steps, or at once if restarted, over the database as they left it, one an
  earlier deploy keeps paused too
plan: stops: no server would run what is open of Order.fulfil; next: as each
  line says, or leave them waiting: --leave-waiting Order.fulfil
```

**The flows.** Each flow with instances that have not ended, a held one among
them, started at another version than this code's: the counts are
[versions](versions.md)'s. Whether a migration carries them is
[migrate](migrate.md)'s dry run of each such instance, so one stated that
refuses an instance's input is found here too. An instance that ends while it is
read is not counted. The deploy stops, exit 1, where

- one is not carried: no migration is stated from its version, or the one
  stated refuses it; a gateway's delivery, whose version is Psytogen's, takes
  none, so what is open of an older one ends under the older code or is ended;
- the flow is not in this code;
- this code's version of the flow was not read.

No instance is named, since an id or a refusal may hold what a person wrote:
`psytogen migrate <Module>.<flow>`, which writes nothing without `--apply`,
says why each is refused.

`--leave-waiting <Module>.<flow>` lets it go ahead past that flow alone: its
instances then wait, run by no server, until a later version carries them. In a
deploy it is written once, in `leave` of `deploy/pre-deploy.sh`, which both its
plans and its migrations read, and taken out after it: the output says which
flows are left waiting, and tells of one of which nothing would wait. One
naming a flow neither this code nor an open instance names is refused, exit 2.

An older version deployed again is a deploy like any other: instances the newer
one started are at a version it states no migration from, and stop it.

Where a migration of Psytogen's own tables is still to be applied, the dry run
cannot read the journal: a version a migration is stated from is then *not
tried* and does not stop the deploy, and one with none stated does. So the
script runs the plan again after its other steps, when each can be tried. A
deploy stopped there leaves the database migrated under the older version, as
one stopped at any step after the first does.

**A flow changed, its version the same.** An instance open at the version this
code still states goes on by this code, whatever it now is: with an approval
taken out, unapproved. So the plan compares each such flow with what the last
deploy kept of it, and stops, exit 1, where it differs:

```text
flows changed with their version the same: 1
  Order.fulfil · version 1 · 2 open · no longer: wait approval ·
  waitFor("approval"); next: raise its version, then psytogen add migration
  Order.fulfil --from 1; or, where what is open may go on by this code,
  --safe-change Order.fulfil:5ae7c1d2
```

What is compared is the flow's *outline*, made of what
[the walk](../topics/the-walk.md) reads: the fields of its input with their
schemas; its waits, who answers each and its payload; and its body in order, by
the name of each step, guard and ask, the text of each timer and wait, the text
of each condition and loop with what stands under it, and each place it ends.

- Not in it, so never told: a comment, the layout, what a step runs and its
  options, an ask's words and model, `may`, the value answered. A value the body
  works out between two steps is not in it either and may matter: raise the
  version there without being told.
- The plan cannot see where an instance stands, so a step added after the point
  each waits at stops it too, and so does a name changed in a condition.
- Told only with an instance open at that version, a held one among them: one
  that starts after the first plan is found by the second, the servers paused.
- An agent type and a gateway's delivery are not compared: their loop and
  version are Psytogen's.
- Where the last deploy kept nothing of a flow at this version, and instances
  are open at it, the plan cannot compare, says `flows not compared` and names
  it, and stops nothing: read what you changed yourself.

`--safe-change` says that what is open may go on by this code. In a deploy it is
written once, in `safe` of `deploy/pre-deploy.sh`, copied from the plan's line.
The mark is of the flow as it was and as it is, so it cannot outlive its change:
left in the script it excuses no later one, and the plan says to take it out.
Raising the version needs none.

In a deploy the plan leaves the outlines in a file the deploy names,
`PSYTOGEN_OUTLINE`, and the deploy writes them on its own row, in the schema
`psytogen_deploy`, as its steps end well. The next plan reads those of the last
deploy that ended well, so one that failed changes nothing. That one kept none
at the first deploy that keeps them, on a database restored from a copy, in a
project without `add deploy`, and after a release of Psytogen that says a flow's
outline otherwise. Where a version whose steps ended well never started, or the
host put an older one back without these steps, the one that serves is not the
one kept: an instance it starts at a version both state, of a flow that differs
between the two, is not told.

**The facts.** A version of a fact this code's upcasters cannot read, by
[versions](versions.md)' own rule, stops the deploy, exit 1: most often an older
version deployed over what a newer one wrote. No option goes past it.

**The database's migrations** are those the project's own Prisma says, by
`prisma migrate status`, are not applied. One that failed before stops every
later deploy at `prisma migrate deploy`, so it stops the plan, exit 1, whatever
is left waiting, but where nothing of it is left and `--mark-undone` marks it.

**What is left of a migration that failed** is read in one place, from Prisma's
own record of it. A migration `psytogen` or `db:migrate` writes ends that record
as the first statement of its own transaction, so the two are kept or undone
together:

- the record has ended: the migration is made whole, though the connection was
  lost before its `COMMIT` was answered. Nothing failed, and the next deploy
  goes on;
- the record is open and Postgres holds it locked: the transaction is still at
  work, its client gone. The plan waits for it as long as `--why-failed` waits,
  below, then stops and says so;
- the record is open and free: nothing of it is left. With `--mark-undone` it is
  marked by Prisma's own `prisma migrate resolve --rolled-back`, and applied
  again; without, the plan stops and names the option. `deploy/pre-deploy.sh`
  and `db:migrate` give it, so neither needs a hand;
- the migration does not end its own record: one Prisma alone wrote, or one
  that runs in no transaction; or it calls what no undoing takes back,
  `setval`, `dblink` and their like. What is left is not known, and nothing
  marks it but you;
- this code does not hold it as it was applied, by the checksum Prisma recorded:
  not known either. So where a deploy was killed as it migrated, before anything
  marked it, deploy the same code once more before you correct the migration.

A migration to apply that ends its record and then its transaction, before its
own last statement, stops the plan, exit 1: where a later statement failed,
Prisma would take it for applied. It is one whose `BEGIN;` was taken out and the
block after it left, or with a `COMMIT;` put in its middle. `db:migrate` refuses
it too.

Prisma sends a migration's statements one by one, so one that fails leaves what
those before it made, unless all of it stands between `BEGIN;` and `COMMIT;`, as
every migration a command of Psytogen's writes does ([the add
commands](../topics/the-add-commands.md), *A migration of the database*). A line
under the list names each of those to apply, five at most, that is not undone
whole, and stops nothing:

- several statements without the two lines, or with a transaction ended between
  them, but for one the plan stops for as above. `pnpm --filter ./backend
  db:migrate` writes them, and `prisma migrate dev` run by itself does not. Once
  a database has a migration Prisma keeps its checksum there: `prisma migrate
  deploy` goes on past an edit, and `prisma migrate dev` asks to reset the
  database, so a development database is reset or the migration left as it is,
  which the plan lets through;
- one beside others that runs in no transaction, `CREATE INDEX CONCURRENTLY`,
  `VACUUM` and their like, or a value `ALTER TYPE … ADD VALUE` adds that a later
  statement of the same migration uses: it takes a migration of its own, without
  the two lines.

A migration of one statement is not named, since nothing need be done: it leaves
nothing, or runs in no transaction and is alone as it must be. Such a one that
fails may leave something, an index marked invalid, to be taken back by hand.

**`--why-failed`** says why the migration recorded as failed did, and plans
nothing. Of one between the two lines Prisma says only `current transaction is
aborted` and records no more, so its statements are run once more, up to the one
that fails, in a transaction that is always undone, and Postgres's own words and
code are printed with the statement, a literal in it as `'…'`. Postgres's detail
is left out, since it may hold a row, and so is a value it could not convert;
what a `RAISE` of the migration's own says is printed as it is.

- It takes the locks the migration takes, and holds them 60 s at most in a
  deploy, where `deploy/pre-deploy.sh` runs it with the servers paused, and 5 s
  at most by hand, where they may be serving. Past that it is undone, and the
  line says that Postgres's own log holds the cause.
- One that calls `setval`, `dblink`, `lo_export` or `pg_terminate_backend`, or
  copies out of the database, is not run again, since that is not undone. A
  function of the project's own that does so is not seen. A sequence it draws
  from goes on from where it was left, as after any transaction undone.
- One not between the two lines, or with a transaction ended between them, is
  not run again either: Prisma's own words tell the cause, and the line says
  whether part of it stays.
- Where the second run goes through, the line says so: what stopped the first
  has passed.
- A migration this code does not hold as it was applied is refused: run it from
  the code that does.

Its last line says what is left, as above, and what to do. Of one between the
two lines that does not end its own record nothing is left, or all of it where
the connection was lost as its `COMMIT` ended, which Prisma records as a failure
alike, so the line says both. Where the second run says that something only this
migration makes `already exists`, look: if all of it is there, leave the
migration as it is and mark it `--applied` in the place of `--rolled-back`, from
code that holds it, which the version still live does not.

Exit 1 where one failed, 0 where none is recorded.

**What is told and stops nothing.** The read models a table of which one of
those migrations makes or alters, each to be rebuilt after the deploy ([its read
models](../topics/project-read-models.md)); and those whose own file,
`readModels/<name>.ts`, is not the last deploy's, comments and layout aside,
of which the deploy keeps a digest. They are named again on a line of their own,
`projection changed since the last deploy`: where only a name in the file
changed, no rebuild is needed. A fold changed in `state.ts` is not seen, nor
any file where the last deploy kept none, which no line says. The
settings `providers/env/env.ts` exports that the environment the command runs in
gives no value, the project's `.env` not among it: a server lacking one it needs
does not start. The steps before this version starts, by the names the project's
own `deploy/pre-deploy.sh` gives them; a project without the script is told so,
and the rest is read the same.

**The host.** A line says what the host does in a deploy, as the project's
deploy adapter answers it: whether it runs these steps, whether both versions
run at once, whether a second deploy waits, and what serves where one fails
([a project's deployment](../topics/project-deploy.md), *Another provider*).
`DEPLOY` chooses the adapter, as the environment the command runs in has it.
Where none answers within 10 s, the line says why, `host: not known: …`, and
the plan goes on. A project without `deploy/pre-deploy.sh` has no such line.

**Where this version never starts.** What the older one then does: it serves
again by itself, or, under `--stay-paused <migration>`, stays paused until the
operator ends it. In a deploy it is written once, in `stay` of
`deploy/pre-deploy.sh`, which the plan and the deploy's own row both read; given
here alone it is only told. When to choose it: [a project's
deployment](../topics/project-deploy.md), *Where the new version never starts*.

No map of the version deployed is kept, only the outlines above. `psytogen diff`
compares two commits in a checkout, a flow's outline among them, so the same
change is told at review ([diff](diff.md)).

Instances carried go on once `psytogen migrate <Module>.<flow> --apply` is run,
which the last of the script's steps does of every flow. The second plan is read
while the servers are paused, so none is started after it.

It runs the project's `psytogen.ts`, `env.ts` and, as `migrate`, its modules'
code: never on an untrusted branch outside a sandbox. A project that does not
map or load, no database, and one that cannot be read are refused, exit 2.

`--format json` writes the same as one object, keys sorted. `asked` is `plan`,
with what each line above says: `flows`, each with its `crossing`, `changed`,
`uncompared`, `unreadable`, `toApply`, `failed`, `tooSoon`, `left`, `rebuilds`,
`projected`, `unset`, `steps` and `host`; then `verdict`, `clear`, `not tried`
or `stops`, `stops`, each reason in words, `untried`, `leftWaiting`,
`namedSafe`, and the options that would do nothing, `idle` and `spent`. With
`--why-failed`, `asked` is `why` and `failed` the migration, its `form`, what is
`left` and what it answered when `tried`. What was not read is left out.

See also: [a project's deployment](../topics/project-deploy.md),
[its upgrade](../topics/project-upgrade.md),
[exit codes](../topics/exit-codes.md).
