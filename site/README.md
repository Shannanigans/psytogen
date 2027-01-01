# Psytogen's website

This is the website of [Psytogen](../README.md), and a project Psytogen wrote: its commands,
in `psytogen-recipe.txt`, wrote the files, and the pages' words and samples were written onto
them by hand. To run it, *First run* below. It is a server on Fastify and tRPC,
its own Postgres by compose, and its declaration for Psytogen's map.

## First run

From this directory, with Docker:

```sh
cp .env.example .env
docker compose up -d --wait
```

Compose starts the database, installs the packages and applies the migrations in
a container (`setup`, which ends), then runs `pnpm dev` on this directory in
another (`app`), and returns once the server answers on `http://127.0.0.1:3000`.
A client with a dev server of its own is on `http://localhost:<port>`, its port
`<NAME>_PORT` in `.env` (5173 for the first): open it by that name, which
sign-in trusts in development.
A file saved here reloads it. `docker compose logs -f app` follows it,
`docker compose logs setup` says why a start failed and `docker compose down`
stops it, keeping the data. After a `package.json` or a migration changes,
`docker compose up -d --wait` again. `pnpm dev` (`NODE_ENV=development`) alone
gives a variable left unset its development value (with no model key, a
development model that says so); under any other `NODE_ENV` a process refuses.

## The server on this machine

The other way, with Node 24 and pnpm; never both at once, since they take the
same ports (`docker compose stop app` frees them):

```sh
cp .env.example .env
docker compose up -d --wait db
pnpm install
pnpm --filter ./backend db:deploy
pnpm dev
```

## A deployment

```sh
pnpm psytogen add deploy
```

It asks which provider, and writes `deploy/README.md`: follow it from its top.
`compose.yaml` is development's alone.

## Gates

```sh
pnpm typecheck
pnpm test:unit
pnpm test:integrated
pnpm lint
pnpm psytogen check
```

They run on this machine after `pnpm install`, beside the containers or without
them: the containers keep packages of their own, and after a `node_modules` is
removed here, `docker compose restart app` gives them theirs back.
`pnpm test:integrated` needs the database up; `pnpm check` runs the other four.
Once `pnpm psytogen add eval` has written one, `pnpm evals` runs each eval against
its committed result, when asked; with none it finds no file and fails.

## What the pages print

`clients/web/src/printed/` holds the home page's map and diff, the files each
command writes and each command's reference. No line of it is written by hand:
`node scripts/print.mjs` runs the command line this site has installed in new
projects of its own, which it deletes, and writes it again. Run it when the
version of Psytogen's packages changes.
`node scripts/start.mjs` writes what `/start` shows alone, and needs Docker.
`node scripts/icons.mjs` draws the other icons from `clients/web/public/icon.svg`.

## Psytogen's packages

The project's packages of Psytogen are at one exact version, the seven
`overrides:` of `pnpm-workspace.yaml`; `pnpm psytogen --version` prints it. They
come from npm, or from `vendor/psytogen/` where `psytogen new` was given a
release packed on this machine. A later release is taken by replaying the recipe,
`psytogen-recipe.txt`, with that release's command line, carrying the project's
own changes onto what it writes, then the gates:
`pnpm psytogen project-upgrade --help` prints each step. Its version alone,
changed in those seven lines, would leave every file the commands wrote as the
older release wrote it.

## Where things are

- The agent briefing, at the path your coding harness reads (`CLAUDE.md` by
  default): the runtime, the gates and the standing rules; each `psytogen add`
  writes its own lines there.
- `docs/`: the model, the roadmap, the board of briefs and the way of working.

## Sending an issue to the mailing list

Live, in the shell that `pnpm command deploy.shell` opens; on this machine, where `pnpm dev` runs. Put the text in a file, plain text, and then, in this order:

```sh
pnpm command mailingList.issue --issue 1.2.3 --subject "Psytogen 1.2.3" --text /tmp/issue.txt
pnpm command mailingList.issue --issue 1.2.3 --subject "Psytogen 1.2.3" --text /tmp/issue.txt --preview you@example.com
pnpm command mailingList.issue --issue 1.2.3 --subject "Psytogen 1.2.3" --text /tmp/issue.txt --send
```

The first sends nothing: it shows the mail and how many it would go to. The second mails it to the one address you name. The third sends it to every confirmed address, and waits to say how many were sent to.

The server sends it, so the command may be closed meanwhile. If it says that the sending is not done, type the same line again: it goes on where it stopped, and nobody is mailed twice. An issue is known by the name `--issue` gives it. Until a mail of it has gone out, its subject and text may be changed by running it with others; after that, others are refused under that name. Another name is another issue, and everybody would be mailed again.

It exits 0 when every address was sent to, 1 when one was not, and 75 while the sending tries again by itself.
