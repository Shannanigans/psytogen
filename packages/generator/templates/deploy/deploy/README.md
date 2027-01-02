# Deploying this project

The one path from this project to a live one, in order, then what comes back later: another version, a deploy that failed, a restore. Type each command in the project's root on your machine, except where it says *in the shell*, which is the one opened in [The shell](#the-shell).

What only one provider asks is in its *adapter*, a directory of `backend/src/modules/Deploy/adapters/deploy/`, `railway` the one Psytogen supplies: read its `README.md` along with this file, and write one for a provider of your own. Each command below that begins `pnpm command deploy.` runs that adapter. `DEPLOY` names which, by its default in `backend/src/providers/env/env.ts`.

Three words used throughout. A *flow* is work the server does in steps, over seconds or days, and it is *open* until it ends. A *migration of the database* is a directory of `backend/prisma/migrations`, which changes the tables. The *file store* is where the project's files are kept, beside the database.

## Before you start

Add what you want live first, since each part brings settings of its own, then deploy. Each command says what the project must have before it.

- `pnpm psytogen add provisioning`, for the first admin. Without it nobody holds a role.
- `pnpm psytogen add files`, then `pnpm psytogen add backup`, for copies of the database.
- `pnpm psytogen add gdpr`, where people must be able to have their data erased.

After any part you add later, its settings must be named in the provider's own file. In Railway's, the command that adds the part names each, or prints the lines to add by hand; one you write in `.env.example` yourself is named by `pnpm psytogen add deploy --target railway` again. Run `pnpm install` after it, and commit `pnpm-lock.yaml` with the rest.

## What to set

The provider gives the server these, those of them this project reads; the adapter says how: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `SITE_ORIGIN`, `AUTH_MAIL`, `TRUST_PROXY`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`. The rest are yours. Have them ready.

| Setting | Needed | What to give it | Secret |
|---|---|---|---|
| `RESEND_API_KEY` | to start, with sign-in | a key from https://resend.com, which sends the email; one begins with `re_` | yes |
| `MAIL_FROM` | to start, with sign-in | the address email comes from, one Resend has verified: `Shop <shop@example.com>` | no |
| `GOOGLE_GENERATIVE_AI_API_KEY` | to start, while a model or the embedder is bound to Google's, as `add agent-type` and `add corpus` write them | a key for Google's Gemini API | yes |
| `XAI_API_KEY` | to start, while a model is bound to xAI's | a key for xAI's API | yes |
| `<NAME>_API_KEY` | to start, while a model or the embedder is bound to an adapter `<name>` of your own | that provider's key | yes |
| `BACKUP_KEY` | to start, with `add backup` | what `openssl rand -base64 32` prints. Keep it somewhere outside the host too: without it no copy opens | yes |
| `BACKUP_KEY_BEFORE` | no | for 28 days after a change of `BACKUP_KEY`, the key it had before: [Restoring the database](#restoring-the-database) | yes |
| `BETTER_AUTH_TRUSTED_ORIGINS` | no | other sites whose pages may call this server signed in, a comma between two | no |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | no | the address of what collects your metrics and traces: [Metrics and traces](#metrics-and-traces) | no |
| `OTEL_EXPORTER_OTLP_HEADERS` | no | the header that lets the server in there | yes |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | no | the traces' own address, where it is another | no |
| `OTEL_TRACES_SAMPLER_ARG` | no | the share of traces sent, from `0` to `1`; all of them unless given | no |

A server that lacks one it needs does not start, and its log names it. `pnpm command deploy.missing` asks the provider which it lacks, by name, and `deploy.live` sends nothing while there is one. One that only an adapter you did not choose reads, such as `RESEND_API_KEY` where another sends the mail, is named until `backend/src/providers/env/env.ts` gives that choice its default and the host no longer holds it: `pnpm psytogen project-deploy --help`. A setting of your own is described in `.env.example`.

## The first deploy

1. Do what the adapter's `README.md` asks once: an account, its command line, signing in. Then check which of the provider's projects its command line acts on in this directory, as that file says: it may be another project's, linked in a directory above this one, and the next step changes the one it finds.
2. `pnpm command deploy.prepare`, which makes the server, its database and its address there.
3. Set the settings that are yours, as the adapter says.
4. `pnpm command deploy.missing`, until it answers `{"missing":[]}`.
5. `pnpm command deploy.live`. The version is live once `/health` answers there.

Each of these reads `.env` as every command does, and names on its first line the database of this machine, which it does not touch. Where there is no `.env`, as in CI, set `DATABASE_URL` to any address.

Then open `/health` at the server's address. `{"state":"ready"}` means that it reaches its database and runs flows; `degraded` means that one of them fails, or that a day's copy of the database is missing. Anyone can ask `/health`, so it never says which: the log does, in a line that begins `health:`, with since when and why. If the version never goes live, its log names the reason, most often a setting it lacks: set it and deploy again. [When a deploy fails](#when-a-deploy-fails) has the line that reads the log.

## The shell

What only you may do is done in a shell inside the running server, which holds the code, the settings and the way to the database. Give the database no public address: nothing here needs one. On your machine:

```sh
pnpm command deploy.shell
```

It opens in the project's root, `/app`. Type `exit` to leave. There is one only while a server runs, and it closes when a newer version replaces that server. Who can open it is the provider's to say, and the adapter's `README.md` tells it. Whoever opens it can read every setting and write the whole database. Which commands run there: `pnpm psytogen project-deploy --help`, *The operator's way in*. A script that types into it must not wait for output ending in `$ `: the prompt may be followed by a terminal control sequence. Wait for a word of your own, or pipe the lines.

## The first admin

With `add provisioning`, in the shell:

```text
pnpm command auth.provision user you@example.com admin
```

Type a password at the prompt; it is shown and kept nowhere. Then sign in on the site with it. If the address is refused because somebody has signed up with it, give another.

## Email

Sign up on the site with a second address of your own, and open the link you are sent. Nobody signs in with a password before that, so do it before you invite anyone. If nothing arrives, the server's log has a line that begins `refused: an email was not sent` and says why: `Resend answered 401` is the key, and otherwise it is most often an address in `MAIL_FROM` that Resend has not verified.

## Backups

With `add backup`, the server takes a copy of the database each day and each week by itself. Rehearse a restore now, while nobody uses the project. In the shell:

```text
pnpm command backup.take '{}'
```

Then follow [Restoring the database](#restoring-the-database) with that copy, to its last step. It answers once the copy is whole, and `pnpm command backup.list '{}'` then lists it. A copy that fails is a line of the log that begins `backup:`. A deploy cuts a copy that is being taken, and the next server begins it again, so deploying more often than a copy takes leaves none. Once the newest copy is 30 hours old, or there is none, `/health` answers `degraded` within 5 minutes, and the log alone says why, in a line that begins `health: Backup.copies:`, again each hour. Have a monitor read that `state`: nobody is written to.

## Metrics and traces

Metrics are counts and times: requests, flows' steps, what models cost. A trace follows one request through the service it calls and the flows it starts, however long they last. Set `OTEL_EXPORTER_OTLP_ENDPOINT` to the address of a collector that takes OpenTelemetry's protocol over HTTP (OTLP), without `/v1/metrics`, which the server adds, and `OTEL_EXPORTER_OTLP_HEADERS` to `name=value`, the value percent-encoded, then deploy again. Both arrive there every 15 s; if they do not, the server's log has a line that begins `metrics:` or `traces:` and says why. Neither holds a person's words or id, so the collector may be anybody's. Unset, the server sends nothing.

In a trace, a step is shown by the name its code gives it, never by its key, which may be a person's: its `psytogen.step.seq` is the `seq` of the fact that holds the key, which `pnpm psytogen history <flow id>` prints. Lower `OTEL_TRACES_SAMPLER_ARG` where every trace is too many. What is sent: `pnpm psytogen project-telemetry --help`.

## A later version

Commit, then:

```sh
pnpm command deploy.live
```

Before the new version starts, `deploy/pre-deploy.sh` runs these steps from it: the plan, the pause, the database's migrations, each flow's saved state checked against its recorded history, the plan again, and open flows carried to the new version. During the pause pages are read, whatever writes is answered *try again shortly*, no flow runs, `/health` answers `paused`, and the older server's log says since when, in a line that begins `pause: since`. It ends as the new version takes over; `/health` then answers `ready`. A server that is replaced finishes its requests and the flows' steps it has begun, within 60 s; a step that takes longer than 57 s is cut and run again from its top by the new version, so make each step safe to repeat.

The plan is in the deployment's log, and changes nothing. It stops the deploy where open flows would be left with no version to run them, where a flow with instances open was changed and its `version` was not raised, where the new code cannot read a recorded fact, or where a migration of the database failed before. It also tells, and does not stop for, the migrations it will apply, the read models to rebuild afterwards, and settings that are not set. Each line that stops it ends with what to do: `pnpm psytogen plan --help`.

### When a flow has changed

Raise the flow's `version` when you change what it does, then say how the instances already open cross to it:

```sh
pnpm psytogen add migration <Module>.<flow> --from <version>
```

Complete the file it writes and commit it: the deploy carries them. To deploy and leave them waiting instead, write `leave="--leave-waiting <Module>.<flow>"` in `deploy/pre-deploy.sh`, and take it out in the next deploy.

If you change a flow and forget its `version`, the plan stops the deploy, names what is gone from the flow and what is new, and gives a mark. If the flows already open may go on by the new code, say so with that mark in `deploy/pre-deploy.sh`, and commit it:

```sh
safe="--safe-change <Module>.<flow>:<mark>"
```

It covers that one change: a later one stops the deploy again. Take it out once the plan says so.

The first deploy, and the first after a restore, has no earlier one to compare with: where instances are open, the plan names the flows it could not compare, and does not stop.

### When a migration removes something

If the new version does not start, the older one serves again 5 minutes after the steps, or at once if the host restarts it meanwhile, over the database as the migrations left it. So rename or remove a column or a table in two deploys: in the first, add the new one and stop using the old; in the second, remove the old.

Where it must be one deploy, or the older code would write wrongly over the changed database, set this line of `deploy/pre-deploy.sh` in the commit that brings the migration, by the name of its directory in `backend/prisma/migrations`:

```sh
stay="--stay-paused <migration>"
```

Such a migration must stand whole between a line `BEGIN;` and a line `COMMIT;`. Each that `psytogen` or `pnpm --filter ./backend db:migrate --name <name>` writes does; one that you or `prisma migrate dev` wrote without that command does not. With them, one that fails is undone whole, and the older version serves over the database as it was. Without them, one that fails half way leaves its first statements made and is not recorded as made, so `stay` holds nobody and the older version serves over them. The plan names each migration to apply that lacks them.

Once the database has that migration the older version stays paused, restarted too, until a version with it starts or you end the pause. The plan says which is in force, on its line `where this version never starts`. Keep the line until such a version is live, since a deploy without it lets the older one serve again. It does no harm afterwards: it never pauses a version that has the migration.

## When a deploy fails

The deployment's log names the step, `pre-deploy: <step> failed; this version does not go live`. Read it on the provider's site, or by:

```sh
pnpm command deploy.logs
```

A host may show lines logged together out of order.

What serves then is the provider's to say: the plan's line `host:` tells it. If a step failed, the pause ended with it. If the steps passed and the new version never starts, the older one stays paused until 5 minutes after them. Where `stay` names a migration that the database now has, it stays paused in both cases, until you act. Nothing is undone by itself: mend the cause and deploy again.

| Where it failed | What has changed | What to do |
|---|---|---|
| `the plan` | nothing | what its last line says |
| `the servers paused` | nothing: most often a request or a step ran longer than 75 s | deploy again once it has ended |
| `the database's migrations` | the migrations before the one that failed are applied; of that one nothing, or, where it does not stand between `BEGIN;` and `COMMIT;`, each statement before the one that failed. The log's line `migration <name> failed` gives most often Postgres's own reason, and the next one what is left | where the log says that it is now marked rolled back, correct it and deploy; else take it back first, as below |
| `rows found wrong, folded again` | the database is migrated | mend what the log says stopped it, and deploy |
| `the plan again, on the migrated database` | the database is migrated | what its last line says |
| `the flows' instances carried to this version` | the database is migrated, and the flows already carried wait for the new version | what the log says of the others, then deploy |
| no step, and the new version never starts | all of the above is done | read its log, most often a setting it names; correct it and deploy |

**A migration that failed** needs a hand only where the log does not say that it is marked: one that `psytogen` wrote before 0.14.0, or that has no lines of its own. A deploy killed as it migrated has marked nothing: deploy the same code once more, which does, before you correct the migration. Else it is taken back in the older version's shell. Where the log says that it is one transaction, nothing of it is left and it is only marked; but where the connection was lost as it ended, all of it may be there: then leave the migration as it is and mark it by the next deploy, as for a first deploy below, with `--applied` in the place of `--rolled-back`, since the older version's code does not hold it. Where the log says that it is not undone, first undo what its statements before the failing one made, by a statement of your own, such as `DROP TABLE "note"`:

```text
echo '<statement>' | pnpm --filter ./backend exec prisma db execute --stdin
```

Then mark it, which answers `marked as rolled back`. Until that is done the next plan stops every deploy:

```text
pnpm --filter ./backend exec prisma migrate resolve --rolled-back <migration>
```

**A first deploy whose migration failed**, and was not marked, has no server, and so no shell. For the next deploy alone, write this in `deploy/pre-deploy.sh`, on the line before `step "the plan" plan`, with the migration corrected and, where the log says that it is not undone, written to pass over what its first statements already made (`CREATE TABLE IF NOT EXISTS`):

```sh
(cd backend && node_modules/.bin/prisma migrate resolve --rolled-back <migration>)
```

To end a pause yourself, and any deploy still running its steps, in the shell:

```text
node backend/deploy/pause.ts end
```

It answers `deploy: ended:` and the deploy, or `deploy: nothing to end`. The older code then writes to the database as it is now. With no server running there is no shell: deploy a version that starts.

## Restoring the database

For a database lost or damaged, in a project with `add backup`. Do not deploy while it runs. In the shell, with the server running:

1. `pnpm command backup.list '{}'`, and choose the `id` of a copy from before the damage.
2. `pnpm command backup.restore '{"id":"<id>"}'`, and keep the shell open until it answers. It fills a new database beside the one in use, says how far it is, and then puts it in place. If it fails before that, nothing has changed; if after, its last line gives a command to run until that ends well. Done, it answers with `restored`, `before` and `drop`.
3. If the code has migrations that the copy is from before, deploy again now, since what needs them fails until then; if the last migration did the damage, deploy the code from before it. Then look at the project. The server needs no restart.
4. The database from before is kept, with everybody's data in it. When you want nothing more from it, run each statement the restore answered under `drop`, typed without the `\` before each quote: `echo 'DROP DATABASE "<name>"' | pnpm --filter ./backend exec prisma db execute --stdin`.

What was written since the copy is only in the database from before. A flow goes on from where the copy has it, so an email it sent since may be sent again.

If the database server itself is gone, make a new one, point `DATABASE_URL` at it, deploy, and do the same before you let anyone in. A new server takes longer, and the restore says about how many minutes. This path has [not been tried](#not-tried): rehearse it if you depend on it.

**People who were erased.** With `add gdpr`, whoever was erased since the copy is erased again before the restored database is used, and everybody signs in again. A request to be erased is as its person left it: asked since the copy, it waits; called off since, it stays called off. A copy taken longer ago than any is kept, 28 days, is refused, since who was erased since may be known no longer; the refusal gives the command that restores it all the same.

**Changing `BACKUP_KEY`.** Set the new key, set `BACKUP_KEY_BEFORE` to the old one, and deploy both together. Copies from before the change then open as those from after it, which `opens` in `pnpm command backup.list '{}'` says of each. Take `BACKUP_KEY_BEFORE` out after 28 days, and do not change the key again before that. If you change it because somebody else has it, read *A change of the key* in `pnpm psytogen project-backup --help` first.

The whole of it: `pnpm psytogen project-backup --help`.

## What is lost when

| What happens | What brings it back | What stays lost |
|---|---|---|
| The server dies | the host starts it again, a limited number of times | the requests under way; a flow's step that was cut runs again |
| A deploy fails | the older version serves on | nothing; the migrations it applied stay |
| The database is lost or damaged | a restore | what was written since the copy, a day at most where copies succeed |
| A file is deleted from the file store | nothing here | the file |
| `BACKUP_KEY` is lost | nothing | every copy taken with it |
| The provider's project or account is lost | nothing here | the database, the files and every copy |

How a server stopped from its own shell comes back is in the adapter's `README.md`.

## What this does not do

- **More than one server.** Limits, and the turns that sign-in takes, are counted in one server's memory. Give it a larger machine, not a second one.
- **Undo a deploy.** The plan stops an older version where a newer one left open flows, or recorded facts, that it cannot read. Correct the code and deploy forward, or restore a copy.
- **Keep what a webhook sent during a pause.** It is answered 503: have its sender send again, or ask it for what you missed.
- **Copy the files in the file store, or keep a copy with another provider.** Copy the files yourself, and write another place for the database's with `pnpm psytogen add adapter Backup.backup.<name>`.
- **Protect the file store from whoever may write to it.** They can delete the note of who was erased, and a restore then brings that person back without a word; or the note of who called off their request, who is then erased. Give that access to nobody who does not need it.
- **Notice every change of a flow.** The plan compares its input, its waits and the names, order and conditions of its steps with the last deploy's. What a step does, and a value worked out between two steps, it does not see: raise the `version` whenever one that is waiting would run differently.
- **Notice that `state.ts` now makes a read model's rows otherwise.** The plan names a read model whose own file changed. Where `state.ts` changed, rebuild it after the deploy: `pnpm psytogen project-read-models --help`.
- **Erase a person's text that an outside service answered.** It stays in the flow's journal: have a gateway answer an id, not the text.
- **Catch a request that was already running as a person was erased.** Erase them a second time if they were active at that moment.
- **Limit how long a download takes.** An account may hold 50 open at once, its pages' live streams among them, and each may last.

## Not tried

The path above was walked on Railway, but for these and what its adapter's `README.md` adds, which rest on what others document or on the code alone. Try each before you depend on it.

- A confirmation link opened from an email that arrived: emails to confirm an address, to set a new password and to tell somebody whose address was never confirmed to sign up again were delivered from a deployed project, and no confirmation link was opened from one.
- Metrics and traces taken by a collector of yours: only one on the same machine was sent any.
- A restore onto a new database server.
