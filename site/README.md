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
