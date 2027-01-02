# A project's deployment

What [`psytogen add deploy`](../commands/add-deploy.md) writes, the project's
own from then on. The path in order, from a project to a live one and through
what comes back later, is the project's own `deploy/README.md`; this file is
how each part works. Its copies and a restore are [a project's
backups](project-backup.md)'.

## The image

`Dockerfile` builds once: the packages as `pnpm-lock.yaml` has them, every
client's build, then a second install of what production needs. The image runs
`node src/wiring/server/index.ts` directly, as the user `node`, with
`NODE_ENV=production` and `HOST=0.0.0.0`; a start installs and builds nothing.
`PORT` and every setting come from the host. `.dockerignore` keeps `.env`,
tests, `docs/` and what this machine built out of it, so no secret is in it.
`SITE_ORIGIN` is a build argument, since an `ssr` client's pages are built for
the address they are served at: another address is another build.

`prisma` and `@psytogen/cli` are dependencies, not development's, since the
steps below run them from the image. `pnpm install --prod` alone leaves in
`vite`, `vitest` and `typescript`, which other packages name as peers;
`deploy/shed.ts` then removes each package a `package.json` of the project
lists under `devDependencies` alone, and what only those need. One that a
package of production lists among its own dependencies stays. A package
production code imports must therefore be listed under `dependencies`: a
server that lacks one does not start, so the version never goes live.

## Before a version goes live

`deploy/pre-deploy.sh`, run from the new image, in this order wherever the
project is hosted:

1. Its turn. A second deploy waits here until the first's steps are over.
2. `psytogen plan` ([plan](../commands/plan.md)), which stops the deploy while
   nothing is changed.
3. The servers paused, and waited for until each is idle, 75 s at most.
4. The database's migrations. Where one fails, `psytogen plan --why-failed
   --mark-undone` prints Postgres's own reason ([plan](../commands/plan.md)) and
   marks it rolled back where nothing of it is left, as nothing is of one that
   `psytogen` or `db:migrate` wrote.
5. `psytogen refold --apply` ([refold](../commands/refold.md)).
6. The plan again, which tries what the first could not. What it read of this
   version's flows is kept on the deploy's row once the steps are done, for the
   next deploy's plan to compare with ([plan](../commands/plan.md), *A flow
   changed, its version the same*).
7. `psytogen migrate --every --apply` ([migrate](../commands/migrate.md)): the
   instances open at an older version are carried to this one.

Then the new version starts, unpaused. A step that fails is named in the log,
stops the deploy and ends the pause. Up to step 3 nothing was changed, and the
older version serves as it did. After step 4 it serves over the database as the
steps left it: a migration that only adds leaves it whole; one that renames or
drops what it reads fails it there, and an instance step 7 carried waits for the
version it was carried to. The way on is to mend the step and deploy again; no
step is undone. A database's migration that failed is corrected and deployed
again: step 2 marks one that a killed deploy left, step 4 its own. Only one of
which something may be left is first put right by hand (*The operator's way
in*), without which the next plan stops.

**A migration that renames or removes what older code uses is made in two
deploys**: the first adds the new column or table and its code stops using the
old one, a later one removes it, since the older code may serve again over the
changed database (*Where the new version never starts*, which says too what to
do where it must be one deploy).

A step of the project's own is one more line, after the pause where it writes.

## The pause

A paused server answers what reads, and whatever writes 503 with `Retry-After`
and *try again shortly*, saying no more: a webhook's sender that sends again
loses nothing, and one that does not loses what it sent. A request writes by
its method, any but `GET`, `HEAD` and `OPTIONS`: signing in by password,
signing out and confirming an address are refused, and so is every call of
`/mcp`, while whoever is signed in stays so. A body still arriving holds no
deploy: it is refused once it is whole. What a `GET` writes is let through: a
session renewed, a sign-in come back from another service. Its worker takes no
more work; a step in flight has 57 s to end and is else run again by the next
worker. `/health` is 200, its `state` `paused`, so no host restarts it.

It is held in the project's database, in the schema `psytogen_deploy`, which no
migration of the project's reads: a row for each deploy, `by` whom, since when
and its `state`, `planning`, `paused`, `done`, `failed` or `ended`, until when
it holds and, once `done`, what its version's flows are. A server asks once a
second, and a deploy pauses 2 s after it has its turn at the soonest, so that a
server which found no such schema, before the project's first deploy, has found
it. No request, no page and no agent's tool can write it: only what holds the
database's address.

- A deploy that dies says no more, and its pause lapses within 30 s; its row is
  `failed` once the next deploy has its turn. A statement it had sent goes on
  in Postgres without it, and the servers stay paused, whatever the row's
  state, until that is over: a step's connections bear the deploy's name,
  `psytogen_deploy_<id>`, as their `application_name`. The row says whether a
  deploy holds its turn, those connections alone whether a step is at work.
  A deploy told to stop, or whose turn the database does not renew, ends its
  step and what the step has at work before the pause is over.
- A server that falls silent as a deploy begins is not waited for past 20 s, and
  the deploy says so: one that still runs, cut off from the database, may write.
  Nor is a request whose sender has gone, though its handler may still write.
- An answer that streams to a request that writes, a call of `/mcp` among them,
  is waited for as any other: one longer than the 75 s fails the deploy, nothing
  changed. A page's follow is a `GET`, and goes on through the pause.
- Once its steps are done, a server begun before then stays paused until the
  host replaces it, 5 minutes at most (`REPLACED_WITHIN`). What it does after:
  *Where the new version never starts*.
- A server learns whether it is paused before it serves anybody: one that the
  database does not answer that waits as it starts, asking each second.
- `@psytogen/runtime/deploys`' `deployStanding` reads all of it and writes
  nothing, by the one rule a server asks by: the last deploy and its state,
  `lapsed` where its turn ran out as it planned or paused; the pause that
  stands, whom it `holds` and the migration it waits on; and the servers heard.
  It is what `psytogen view`'s server answers at `deploy`
  ([view](../commands/view.md)).
- The operator ends every deploy and pause at once, a deploy still running its
  steps stopped within 5 s and a statement under way ended:
  `node backend/deploy/pause.ts end`.
- A backup's copy leaves the schema out, and a database restored has none until
  the next deploy makes it. A restore while a deploy runs ends that deploy's
  pause and fails it within 15 s, a step of it perhaps begun on the restored
  database: do one at a time.
- `pnpm command` and the operator's own commands are not paused.

### Where the new version never starts

What the older version then does is stated for one deploy, in the script that
is deployed, and is one of two:

- **It serves again** by itself, 5 minutes after the steps, or at once where a
  step fails: what a deploy does that states nothing. An older server that its
  host restarts within those minutes serves at once too, over the changed
  database, since nothing tells it from the new version. That is why there is a
  choice.
- **It stays paused** until the operator ends it. Choose it where the older code
  would fail or write wrongly over the changed database: a migration that
  renames or removes what it uses, or gives a column another meaning. Until a
  version starts, the project is then read and nobody changes it. State it in
  `stay` of `deploy/pre-deploy.sh`, in the commit that brings the migration, by
  that migration's name:

  ```sh
  stay="--stay-paused 20261227200000_rename"
  ```

The plan's line `where this version never starts` says which is in force, before
anything is changed. The name is kept on the deploy's row, in `stay_paused`, as
it takes its turn, and every server reads it there. It holds each server whose
own code, `backend/prisma/migrations`, lacks that migration, whenever that
server began: one that is killed, or restarted by its host, comes back paused,
and the new version is never held. Nothing else says which server is older: the
database knows of each only that it lives and is idle. It holds from when the
database has the migration, after a later step that failed too; where the
migration itself failed, the older version serves at once. That is right where
the migration stands between `BEGIN;` and `COMMIT;`, since nothing of it is
left; without them what its statements before the failing one made stays, and
the older version serves over that. Every one `psytogen` or `db:migrate` writes
has the two lines, and the plan names one that has not. Of several, name the
first such one. A deploy that needs this and has no migration of the database is
given an empty one, `pnpm --filter ./backend db:migrate --create-only --name
<name>`.

It cannot outlive its deploy: the next one that pauses the servers states its
own or none, and one left in the script by mistake pauses no version that has
the migration. So leave it there until a version with the migration is live: a
deploy again without it, or with another, lets the older version serve again as
above, and says so before its plan. A name this version has no migration of is
refused, nothing changed. Only whoever deploys can state it: no request, page,
role or agent's tool can.

A server that stays so says it in its log as it begins and every 10 minutes,
`pause: since <when>: this server stays paused`, and answers `/health` 200,
`paused`, so no host restarts it for that. The ways out, each one step:

- deploy a version that has the migration and starts;
- let the older version write over the changed database, in the operator's
  shell: `node backend/deploy/pause.ts end`;
- go back: restore the copy from before the deploy
  (`pnpm command backup.restore`, [a project's backups](project-backup.md)),
  the older version serving on. A restored database holds no deploy, so nothing
  stays paused. Where the host runs another version, roll it back to the older
  one too. Rolled back with nothing restored, the older comes up paused.

**A version that cannot start** is another matter. A server whose tables lack
what `@psytogen/flow` requires ends as it begins, exit 1, having served and
written nothing, and its host may start it again and again. Psytogen neither
sees nor sets that: how often is the host's restart policy, 3 times on Railway
as `.railway/railway.ts` states it, after which nothing serves. `pause.ts end`
does not help it, and with no server there is no shell: deploy a version that
starts, or restore the database by the host's own means.

A host with a traffic switch of its own replaces `backend/deploy/pause.ts pause`
in the script, and `databasePause` in `providers/offers/offers.ts` with another
`PauseSource`.

## The operator's way in

What only the project's operator does is done in a shell where the server runs,
which holds the live version's code, its settings and the way to the database:
no secret need leave the host, and the database needs no public address and is
given none. `pnpm command deploy.shell` opens it, the provider's own way of
running `deploy/shell.sh`. That script goes to the project's root
and becomes the server's own user, `node`, where a host opens a shell as root;
neither the shell nor `node` keeps a history. Commands are typed there as the
reference prints them:

```text
pnpm command auth.provision user you@example.com admin
pnpm psytogen versions
pnpm psytogen migrate Order.fulfil --apply
exit
```

The first is a fresh deployment's first admin, with [`add
provisioning`](../commands/add-provisioning.md): its password is typed at the
prompt, shown nowhere and written to no variable, file or log. They sign in
with it at once. Nobody holds a role before that, and no sign-up can ask for
one. Where somebody has signed up with that address first, `user` is refused,
and `role` too while the address is not confirmed: give another address, or
sign up with it again on the site, which takes that account's place, confirm
it, and then give the role.

There run `plan`, `versions`, `trace`, `history`, `resume`, `end`, `migrate`,
`refold`, `backfill` and `map`, and each of the project's own commands. `diff`
needs git, and `drift` the recipe: neither is in the image, and each is refused
in one line. `check` reports as deviations the tests the image lacks. The
project's files cannot be written, so `history` and `trace` print, with no
`--out`. A migration of the database that failed needs this shell only where
the log does not say that it is now marked rolled back: what its statements
before the failing one made is taken back, by `pnpm --filter
./backend exec prisma db execute --stdin`, and then `pnpm --filter ./backend
exec prisma migrate resolve --rolled-back <migration>`.

A script that types into it must not wait for output ending in `$ `: the prompt
may be followed by a terminal control sequence. Wait for a word of your own, or
pipe the lines.

The code is the live version's. A deploy the plan stops leaves the older one
serving, and its shell cannot run what the new one adds. A shell still open when
a newer version goes live is the older one's, and ends with it. With no server
running there is no shell.

Whoever opens it is the operator: they can read every setting and write the
whole database, and a command prints what it is for, a person's text in
`history` among it. Being `node` guards against a mistake, such as a file of
the server changed or left owned by root, and is no boundary: whoever opens
this shell can open the host's own, as root, and as `node` can still attach a
debugger to the running server. `--by` and `--as` name whom they say, not who
they are: `resume`, `end` and `migrate` record the id `--by` gives and nobody
without it, and `auth.provision` records nobody. Who opened the shell is the
host's to know.

## The server's settings

A server is given each setting `.env.example` names, but those of development
and of the host's own (`HOST`, `PORT`): the database's address; sign-in's
secret, generated by the provider where it can, so that nobody sees it; the
server's own address; the file store's five; `AUTH_MAIL`, `resend`;
`TRUST_PROXY`, by which a visitor's own address is known, what is true of the
provider's proxy ([below](#whose-word-an-address-is)); and the rest by hand, the
four that send the server's metrics and traces to a collector among them,
`OTEL_EXPORTER_OTLP_ENDPOINT` and the secret `OTEL_EXPORTER_OTLP_HEADERS` first
([its telemetry](project-telemetry.md)). `SITE_ORIGIN` is given to the build
too.

`pnpm command deploy.missing` answers those that a start needs and the host
does not hold: each export of `providers/env/env.ts` that has no value where
nothing is set, and the key of each provider a model or the embedder is bound
to, but for the names the adapter answers. It names no value.
`pnpm command deploy.live` asks the same first, and sends nothing while one is
missing. A setting that may be left unset is never named; `SITE_ORIGIN` is
named only with `add seo`, whose server does not start without it. One that
only an adapter not chosen reads is not named, where `env.ts` says whose it is:

```ts
export const RESEND_API_KEY = Config.Redacted("RESEND_API_KEY").pipe(
	readBy(AUTH_MAIL, "resend"),
);
```

`readBy` takes the setting that chooses the adapter and the adapter's name, and
the server reads the value as before. The host's values are not read, so the
choice compared is the code's own default, and only while the host does not hold
the choice: where it holds `AUTH_MAIL`, or the code gives it no default, the
settings of each adapter are named. So give the choice its default in `env.ts`,
by `Config.withDefault("<adapter>")`, and take it off the host, on Railway out
of `.railway/railway.ts`; then only what that adapter reads is named. `psytogen
plan`, run on the host, compares the choice made there. Write `readBy` on each
setting an adapter of your own reads; `env.test.ts` fails where it names an
adapter the project has not.
Under `NODE_ENV=development` both are refused, since every setting has a value
there.

### Whose word an address is

What is counted by a visitor's address ([a project's
limits](project-limits.md)) is as true as `TRUST_PROXY`, `false` unless set:

- `true` counts the first address of `X-Forwarded-For`. It is right only where
  the provider's proxy writes that header anew, whatever the caller sent.
- Where the proxy keeps what the caller sent and adds to its end, `true` lets a
  caller choose the address that is counted, and so pass every cap by writing
  another. Give the addresses or CIDRs of the proxies instead, a comma between
  two: the address counted is then the last one that is none of theirs.
- Where the server is reached with no proxy before it, leave it unset.

Which it is, ask the host itself: send a request with a forged
`X-Forwarded-For` and see which address the server was given.

## Railway

The adapter `railway` runs Railway's command line, `railway`, on your terminal,
and its `README.md` holds what only you can do there. `prepare` applies
`.railway/railway.ts`, which `railway config plan` shows: the server, its
Postgres and, with `add files`, a bucket, whose credentials the server is given
by reference. Railway asks before it applies, so with no terminal, standard
input or output being none, `prepare` is refused before Railway is run, exit 1,
naming what to run instead: `railway config plan`, to read, `railway config
apply --yes` and, where the server has no domain, `railway domain --service
server`. `railway` is a development dependency of the project. The file asks for
`/health` before a version goes live, for 120 s at most, and gives the older one
65 s to end, more than the 60 s in which it stops by itself ([a
project](project.md), *The server's stop*), and it ends as soon as it runs
nothing: requests in flight are answered, and a flow's step in flight ends, or,
past 57 s, is begun again by the new version. `TRUST_PROXY` is `true` there,
since Railway's edge replaces a forged `X-Forwarded-For` by the visitor's own
address, one of the edge's after it; a list of proxies would count the edge's.
Railway keeps a log of every request, the visitor's address in it, which the
adapter's `README.md` tells.

Applying the file deletes each variable of the server it does not name; one
set by hand is named `preserve()`, and kept. Add a line for one you set
yourself, before you apply again.

A bucket of a name the Railway project already holds in another environment is
planned and applied without being made, and the server then starts without its
file store's settings: give it another name in the file for a second
environment.

The operator's shell is `railway ssh`, by an SSH key registered on a Railway
account, or workspace, that reaches the project; a key registered nowhere is
refused. The project's events hold each session: the key, the address it came
from and the time, and not what was typed. Its documentation names no member of
the project it keeps out: take it to be open to all of them. Run with no
`deploy/shell.sh` it is root's, in `backend/`.

No backup schedule is written, since Railway takes one without a word on a
plan that runs none.

A restore under the running server was seen there on Postgres 18: the role
Railway gives, `postgres`, is a superuser, so it may make a database, rename
it and connect to the one named `postgres`, and the server went on without a
restart.

## Another provider

`psytogen add deploy --target <name>`, or `psytogen add adapter
Deploy.deploy.<name>` in a project that has a deployment, writes
`backend/src/modules/Deploy/adapters/deploy/<name>/`. The one thing asked of
that directory is its `index.ts`, exporting an adapter of the port `deploy`;
what else is in it is yours, a `README.md` of what a person must do at the
provider among it. The provider's own files stay where its tools look for them.
`railway`, which `--target railway` writes, is an adapter in the same form, to
read as the example.

The port, `backend/src/modules/Deploy/ports/deploy.ts`, asks six members:

- `rollout` answers what only the host knows of a deploy: its name, whether it
  runs the steps before the new version, for how long both run at once, whether
  it queues deploys, and what serves where one fails. `psytogen plan` prints it,
  and nothing relies on it.
- `prepare` makes what the server runs on, or brings it up to date: the server,
  its database, its address. `pnpm command deploy.prepare`.
- `held` answers the name of each setting the host gives the server, never a
  value. `deploy.missing` and `deploy.live` ask it.
- `live` builds this directory's `Dockerfile` and puts it live, as *By hand, on
  any host* says. It ends once the version serves, and is refused where it does
  not go live. `deploy.live`.
- `logs` prints the log of the latest deployment, one that failed too. A host
  may show lines logged together out of order. `deploy.logs`.
- `shell` opens `sh /app/deploy/shell.sh` with a terminal, in the running
  server or in a container of its image beside it. `deploy.shell`.

Each is an Effect, refused by `refuse` with a line that says what to do.
`onTerminal`, `askedOnTerminal`, `liveOnTerminal`, `shellOnTerminal` and
`printedBy` of `modules/Deploy/terminal.ts` run a provider's command line. Each
refuses one that is not installed; all but `shellOnTerminal` one that ends with
anything but 0; and `printedBy`, which reads what the line prints, one that
takes over 60 s. `askedOnTerminal` is for a line that asks before it acts: with
no terminal it is refused unbegun, saying what you give it to say.
`liveOnTerminal` is for `live`: its refusal names `pnpm command deploy.logs`
too, since a provider may print the build alone. Each gives the program your
shell's environment and `.env`'s settings, secrets among them, by
`environmentPassedOn` of `env.ts`, but for `_`: it names what started this
project, and Railway's package takes it for its own command line. Give them no
secret as an argument: any user of the machine may read it there, and the
refusal prints the line. A provider's API or package does as well, the package
listed in `backend/package.json` under `dependencies`, since `psytogen plan`
loads the adapter in the image too.

The port's contract calls `rollout` alone, since the others act on the host:
the adapter's own test runs them against a stand-in, as `railway/index.test.ts`
does with a program of that name in a directory of its own.

`DEPLOY` names the adapter in use. Write it as the default in
`providers/env/env.ts`, not in one machine's `.env`: the host, CI and each
engineer's machine then answer alike. The commands are the operator's, from a
shell: no page, route or agent's tool offers them, and who may deploy is who the
provider's own sign-in lets in. As every command they read `.env` and need
`DATABASE_URL` set, to any address: they do not connect to it.

## By hand, on any host

What an adapter's `prepare` and `live` see to, and what you do yourself on a
host without one:

1. **Build** the `Dockerfile` at the project's root, with `SITE_ORIGIN` as a
   build argument where a client is `ssr`.
2. **Set** what *The server's settings* lists. The server listens on every
   interface at `PORT`, 3000 unless set. With `add backup`, `DATABASE_URL`'s
   role must be one that may make a database.
3. **Before the new version takes requests**, run `sh /app/deploy/pre-deploy.sh`
   once, in a container of the new image with the server's own settings, and go
   on only where it exits 0 (*Before a version goes live*). Where the host has
   no such step, you or CI run it: `runsBefore` is then `false`, and the plan
   says so.
4. **Start one server** of the image, by its own command, and send it requests
   once `/health` answers 200. Both versions may run at once while one replaces
   the other, but never two for good: limits are counted in one server's memory.
5. **Stop the older one** by `SIGTERM`, and give it 65 s before it is killed.
6. **Restart** a server that ends with anything but 0, a few times and no more.

`psytogen plan` needs `DATABASE_URL`, the project's code and its packages, which
the image holds, and changes nothing: run from it against the live database, it
says what a deploy would meet.
