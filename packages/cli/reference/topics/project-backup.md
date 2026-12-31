# A project's backups

What [`psytogen add backup`](../commands/add-backup.md) writes, the project's
own from then on. A project with [`add deploy`](../commands/add-deploy.md) has
the steps alone, of a rehearsal and of a restore, in `deploy/README.md`.

## What a copy protects against

A database lost or damaged: dropped, corrupted, or emptied by mistake. It does
not protect against losing the provider's project or account: the copy lies in
the project's own file store, at the same provider, and goes with it. Nor
against losing `BACKUP_KEY`: the copies are then unreadable for good. It does
not hold the files themselves: a file deleted is not brought back by a restore,
and one uploaded since the copy stays. The host's settings are in no copy.

## The copy

`Backup.schedule`, a standing flow the worker begins, takes one copy a day,
kept 6 days, and one a week, kept 27, which serves that day too; `SCHEDULE` in
`backend/src/modules/Backup/schedule.ts` is where both are changed. A copy
taken before a change keeps the time it was given. Each round removes the
copies past their time, whether or not a new one can be taken, so a person
erased is in none after 27 days, while the schedule runs: with the server
stopped for good, or the module taken out, remove `backups/` from the store by
hand. A copy missed while the server was down is taken when it is back.
`pnpm command backup.take '{}'` takes one now, kept 27 days.

A copy is the whole database as one moment has it, everybody's data, sign-in's
sessions and hashes too. It is read by the project itself, in one transaction
that changes nothing, a page of rows at a time: no `pg_dump`, and no version of
one to match. It holds each migration applied, as the code has it, every row of
every table but the deploys' own two ([a project's
deployment](project-deploy.md), *The pause*), and the sequences. It is
compressed, then sealed with AES-256-GCM
a piece at a time by a key made from `BACKUP_KEY` and the copy's id, and
appears under `backups/` in the file store only once it is whole: one cut short
is never listed.

**`BACKUP_KEY`** is 32 characters or more, as `openssl rand -base64 32` prints.
Set it on the host, sealed where the host can, and keep it outside the host
too. It is never in a copy or the file store. Lost, every copy taken with it is
lost: nothing opens them. Changed, the copies before it open while the old one
is given as `BACKUP_KEY_BEFORE`: [below](#a-change-of-the-key).

**A copy that fails** is one line of the server's log, `backup: no copy of the
database was taken: <why>`, and is tried again an hour later, again and again;
the schedule does not end. A copy the schedule takes has six hours,
`WITHIN` in `schedule.ts`; one by the command has no limit. A server's stop
gives a copy under way 57 s, then cuts it: what was sent is never listed, and
the next server begins another from its top. So a project that deploys more
often than a copy takes gets none. Several servers take one
copy between them, the schedule being one flow. A copy fails too where the
database has a migration the code does not hold, or a table whose row-level
security would hide rows from the role that copies.

**A copy that is not there is told**, whatever the cause, the schedule held or
ended among them. The newest is too old once the shortest interval of
`SCHEDULE` and the six hours of `WITHIN` have passed since it was begun, 30
hours as written; none at all is too old at once, and one dated more than an
hour ahead counts for neither this nor the schedule. `/health` then answers 200,
`degraded`, and not why, since anyone may ask it ([a project](project.md), *The
server's health*). The server's log alone says it: `health: Backup.copies:
since <when>: <why>`, and again each hour, the time being when this server found
it. Each server lists the copies for it every 5 minutes, the first time 5
minutes after it starts; where the file store does not answer, that is told in
the same way. It opens none, so it does not say that a copy can be restored.
Have a monitor read the `state`: nothing writes to you.

`pnpm command backup.list '{}'` answers each copy's id, when it was taken,
until when it is kept, its size, and `opens`, the oldest first, 100 a page,
`next` given back as `after`. `opens` is whether the keys set open its first
piece, 1 MiB at most, which it reads of each: `false` is a copy sealed by a key
no longer set, or damaged there. A piece after the first is read by a restore
alone.

## A change of the key

Set `BACKUP_KEY` to the new key and `BACKUP_KEY_BEFORE` to the one it had, and
deploy both together. New copies, and new notes of [who was
erased](#who-was-erased-stays-erased), are sealed by the new key alone; what the
one before sealed is opened by it: a restore needs nothing else, and
`backup.list` says `opens: true` of each. Take `BACKUP_KEY_BEFORE` out 28 days
later, as `SCHEDULE` is written: the last copy it sealed is gone after 27, and a
restore reads the notes from a day before its copy on.

There is one key before, not a list: change the key again before those 28 days
are over, and what the first of the three sealed does not open. Both are held
to the same rules: 32 characters or more, and in production not the development
one. A server given one that breaks them does not start.

Where you change the key because somebody else has it, `BACKUP_KEY_BEFORE` lets
them go on making notes and copies that open, if they may write to the file
store: they could have a restore erase somebody who asked for nothing. Close the
store to them first, or leave it unset, and lose the copies from before.

## A restore

With [GDPR support](project-gdpr.md), whoever was erased since the copy was
taken stays erased, and whoever asked to be is not forgotten: see
[below](#who-was-erased-stays-erased). Without it, the project erases nobody
whole, and a person whose rows were deleted by hand is back.

From the operator's shell, inside the deployment, the server running; keep it
open until the command answers, and run one restore at a time, since `drop`
names another's unfinished database too:

1. `pnpm command backup.list '{}'`, and choose the copy's `id`.
2. `pnpm command backup.restore '{"id":"<id>"}'`. A new database is made
   beside the one in use, on the same server, and filled; each table's rows
   are counted against the copy's. A failure up to here drops it and changes
   nothing; a restore killed leaves it, `<name>_restored_<when>`. A long one
   says every 15 s how far it is. Then the two
   are renamed in one transaction, both or neither: the restored one takes the
   name `DATABASE_URL` holds, and the one before is kept under the name answered
   as `before`. The server need not be restarted: its connections are cut and
   made again, a transaction open at that moment is undone and its request
   fails.
3. Deploy again. Where the code holds migrations the copy is from before, the
   server's queries may fail until the deploy's own steps apply them. If the
   last migration is what did the damage, deploy the code from before it.
4. Look at the project. Then run each statement the restore answered under
   `drop`, in the same shell: one for the database before, and one for any an
   earlier restore left:

   ```text
   echo 'DROP DATABASE "<before>"' |
     pnpm --filter ./backend exec prisma db execute --stdin
   ```

   Nothing else removes them, and until then each holds everybody's data, and
   may hold people erased since: with GDPR support the answer says so, `why`.

What was written between the copy and the restore is in the database kept and
nowhere else, so stop whoever writes first if that matters. A key ended since
the copy lets in again, and a password changed since is the old one; so does a
session ended since, but with GDPR support, where everybody signs in again. A
flow goes on from where the copy has it: what it did since is done again, an
email or a delivery sent twice among it.

Where the database server itself is lost: make a new one, point `DATABASE_URL`
at it, deploy, which starts an empty project, then restore as above. Nobody
should be let in before it ends. The role needs to be allowed to create a
database and rename it, and to connect to the one named `postgres`.

On a new server the restore first passes as many transactions as the old one
had counted, since the engine reads its facts in the order of their
transactions and would hand on none of a later number than the server's. That
was 460,000 a second on Railway's Postgres and 200,000 on a laptop's: four to
eight minutes for each hundred million, so twenty to forty for a project that
has written five hundred million times. The command says how many are left and
about how many minutes. One killed meanwhile has changed no data, and begins
less far behind the next time.

A table or column that no migration makes, or makes of another type, is
restored with its rows and no key, index or default, and named in the log. Rows
aside, nothing else made by hand is in a copy: an index, a role, a grant, a
view, large objects. A constraint a migration makes and a hand removed is made
again, so rows that break it stop the restore: change tables by migrations
alone, and restore a copy somewhere now and then, since a copy never restored is
not known to be one.

## Who was erased stays erased

In a project with both `add backup` and `add gdpr`, whichever ran first, where a
person stands is noted in the file store too, under `remembered/`, outside every
copy: they asked to be erased, called that off, or their erasure began. A
restore then:

1. fills the new database, and brings it to this code: its migrations by `prisma
   migrate deploy`, since the erasure is this code's, then `psytogen backfill`,
   since a fact an older code wrote may not say yet whose it is, and nobody is
   erased before every one does;
2. runs `erasure.eraseAgain` on it, a command in a process of its own: it signs
   everybody out, sets each request to be erased as its person left it, and
   erases whoever was noted as erased since a day before the copy, by the same
   code as any erasure, the project's own entries of `holdings.ts` among it;
3. puts it in place, then runs the command once more on it, for whoever was
   erased, asked or called off while the restore ran: they alone may be answered
   as the copy has them for those seconds.

Before the third step a failure drops the new database and leaves the one in use
as it was: a note that does not open, or a store out of reach, stops the
restore, and nothing skips it. Where a migration failed, the server's log says
why in Postgres's own words, `backup: migration <name> failed: …`, read before
the drop by `psytogen plan --why-failed` ([plan](../commands/plan.md)). After
the third step, the refusal gives the command to run until it ends well, and the
databases to drop. The command answers how many it `erased` again, how many are
`unfinished`, and of the requests noted since the copy how many are `waiting`
and how many `calledOff`, and names nobody. Killed before the third step, a
restore has changed nothing, and leaves the new database, which the next one
names under `drop`; run it again. Killed after, it had said, as that step ended,
the command to run. What an erasure could not take `Erasure.walk` finishes; the
person has no way in meanwhile. Ten thousand people took about two minutes on a
laptop, and the backfill reads every marked fact: about ten seconds a million
([backfill](../commands/backfill.md)).

**A request to be erased is as its person left it.** Asked since the copy, it
waits; called off since, it is called off; waiting in the copy and not called
off since, it goes on waiting. It runs when its person was told, so one whose
time came while the project was down runs at the walk's next wake. An erasure
that had begun goes on: nobody could have called it off.

**An erasure is noted first**, before it takes anything. Where it cannot be, the
erasure is `unfinished`, `copies` among what is `left`, the account kept, and
the walk tries again at its next wake. **So is a calling off**: where the file
store does not answer, `erasure.cancel` is refused `unavailable` and the request
still waits, its person to try again, since a copy would open it against
somebody who said no. Where the note was made and the calling off then was not,
the project having stopped between the two, the person is told that it failed,
the request still waits, and a restore calls it off. **An asking is noted after
it is filed**: where it cannot be, `erasure.ask` is refused in the same way and
the request is filed all the same. Asked again, it is noted; and once a day the
walk notes again each request that waits. Until then a restore of a copy from
before the asking forgets it.

**Which of a person's notes holds** is told by the requests and by no clock of
the file store: an erasure, whatever else is noted; then the request asked for
last; of one request, its calling off. So it does not matter which note landed
last, nor by which key it was sealed. A note says nothing against a later
request that the copy holds itself.

**The note** is the account's id, and of a request when it was asked and when it
runs, sealed by `BACKUP_KEY`, under a name made from the key, the id, the state
and when it was asked, which tells nobody without the key whose it is. A request
asked for in the place of one called off removes the notes of that one. The id
is personal data as long as a copy holds the person.
Whoever reads the file store learns how many notes were made and when, by their
size which are of requests, and not whose. Whoever may write to it can delete a
note, and nothing says so: a restore then brings back whoever was erased,
forgets who asked, or **leaves open the request of somebody who called it off**,
who is then erased when its time comes. Who may write to the store is the
provider's to say, so give that access to nobody who does not need it. They
cannot make a note, so nobody living is erased by one put there. An account made
since with the same address has another id, and is left alone. The schedule
removes a note a day after the longest time in `SCHEDULE`, 27 days as written,
and never while a copy taken before it is listed; where it cannot, the log has a
line, `backup: notes past their time were not removed: <why>`, and the next
round tries again. A restore does not make a note newer.

**A copy older than any is kept** is refused: one taken longer ago than the
longest time in `SCHEDULE` and a day, such as one carried out of the store and
put back. The notes since may be gone, and whoever was erased would be back with
nothing said. The refusal gives the command that restores it all the same,
`pnpm command backup.restore '{"id":"<id>","pastKept":true}'`. Then erase by
hand whoever you know was erased since, and look at `erasure.requestsList` for
who may have called off. Where the schedule did not run since the copy, the
server having been down, no note has gone, and the restore misses nobody.

**Not covered**: the databases a restore leaves, until dropped; a request called
off, since the copy, by a version of the project from before it noted requests,
which is open again; and the provider's own snapshot restored by its own means,
not by the port. After that last one, run `pnpm command erasure.eraseAgain '{}'`
before anyone is let in: it does the second step above, and says so where
`psytogen backfill` is to be run first.

## Another way

The port `backup`, `backend/src/modules/Backup/ports/backup.ts`, asks five
things of an adapter: take a copy, list them, say whether one opens, restore
one, remove those past their time; and, as the server starts, whether it is
ready. A restore answers `takenAt`, when the copy was begun, with `beside`, the
address of a database of its own holding the copy, which the project then puts
in place, or `inPlace`, by a provider that restores the database in use and no
other. Who was erased is erased again by the service `restore`, whichever
adapter made the copy: before anyone is answered from `beside`. After `inPlace`
there is an interval, from the provider's restore until the erasing ends:
whoever was erased may be answered in it, and a request called off since the
copy may be carried out. A form of copy is the adapter `store`'s alone; with
GDPR support, `BACKUP_KEY` and the file store stay needed. `psytogen add
adapter Backup.backup.<name>` writes another, by the provider's own backups or
a store elsewhere, and `BACKUP` chooses it; the schedule, how long a copy is
kept and the commands stay as they are.
