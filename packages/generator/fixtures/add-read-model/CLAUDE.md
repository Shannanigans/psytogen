# Agent briefing

⬜ **One paragraph on what this project is.** *Fill this in: what it is for, who it serves, what it
must never do.*

**There is no standing task.** Work from what the owner asks.

---

## Read in this order

| # | Document | What it gives you |
|---|---|---|
| 1 | [docs/MODEL.md](docs/MODEL.md) | What this application is, in statements. Orientation only: no statement is a gate. |
| 2 | [docs/ROADMAP.md](docs/ROADMAP.md) | What is being built and in what order. The only to-do list. |
| 3 | [docs/briefs/README.md](docs/briefs/README.md) | The board: every open brief and its state, written by `psytogen board`. |
| 4 | [docs/ways-of-working/README.md](docs/ways-of-working/README.md) | What a brief and an arc are: the form of the work. |

*The spec: [docs/specs/README.md](docs/specs/README.md), a shape to take or leave.*

---

## Runtime

- **Node 24** (`.node-version`), **pnpm** (`packageManager`); tools are local devDependencies.
  Psytogen's packages: `pnpm-workspace.yaml`; to upgrade, `pnpm psytogen project-upgrade --help`.
- Install and first run: from the root, the steps `README.md` gives:
  `cp .env.example .env`, `docker compose up -d --wait`, which installs, migrates and runs
  `pnpm dev` in containers. The gates run outside them, after `pnpm install`.
- The reference: `pnpm psytogen --help` lists every command and topic; `pnpm psytogen <command>
  --help` prints a command's usage, `--help --all` its whole reference, and `pnpm psytogen <topic>
  --help` a topic's. Each part's `Detail:` line names its topic: read it first.
- The database: `docker compose up -d --wait db` starts the Postgres service in `compose.yaml` alone;
  `DATABASE_URL` in `.env` names its database. A port is changed where `compose.yaml`'s comment
  says, never here.
  Detail: `pnpm psytogen project --help`.
- The schema: `backend/prisma/schema.prisma` states the project's tables. Change it by editing
  the schema, then `pnpm --filter ./backend db:migrate --name <name>`; `pnpm --filter ./backend
  db:deploy` applies the committed migrations. Add to its models `Fact` and `Instance` if you
  must, never drop or change what is there: the flow engine requires them.
  Detail: `pnpm psytogen project --help`.
- Auth: better-auth, in `backend/src/modules/Auth/`. A field it returns is listed under
  `additionalFields` in `auth.ts`, then `pnpm --filter ./backend auth:generate` and `db:migrate
  --name <name>`. A user is made by `pnpm command auth.provision user <email> [<role>]` and a
  role given by `pnpm command auth.provision role <email> <role>` or an admin's
  `auth.setRole`, run again with the id it shows (`psytogen add provisioning`). A session is
  honoured on a write only from a trusted origin (`BETTER_AUTH_TRUSTED_ORIGINS`). Email sign-up
  is open, its address proved by an emailed link; `emailAndPassword.disableSignUp` in `auth.ts`
  closes it. `AUTH_MAIL` names what sends email (`psytogen add adapter Auth.mail.<name>`). `.env.example` names its variables.
  Detail: `pnpm psytogen project-auth --help`.
- Modules and tables: every table of the schema belongs to one module, named in its `tables`
  (`backend/src/modules/<Module>/module.ts`). A module `psytogen new` or a `psytogen add` wrote is
  the project's own from then on: a command never regenerates a file the project changed.
  Detail: `pnpm psytogen project --help`.
- The server's security: `backend/src/wiring/server/security.ts` holds which other origins' pages may
  call the server (CORS: the trusted origins) and three more headers; the content-security policy
  is `backend/src/providers/csp/csp.ts`. An inline script or `<style>` element is refused unless
  that policy admits it; a `style` attribute is allowed.
  Detail: `pnpm psytogen project-auth --help`.
- `pnpm dev` — every package's `dev` at once. `pnpm build` — every package's `build`. `pnpm start`
  — the server on a host, `NODE_ENV=production`. Outside `development` a process refuses to start without `DATABASE_URL`,
  `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` or `AUTH_MAIL` (`.env.example`).
  Detail: `pnpm psytogen project --help`.
- `pnpm typecheck` — `tsc -b` over the workspace.
- `pnpm test:unit` — `vitest run` over `**/src/**/*.test.{ts,tsx}`; zero files collected is a
  failure.
- `pnpm test:integrated` — the tests under `**/test/integrated/`, each on a database of its own,
  which it creates and drops. It fails without the database, never skips.
  Detail: `pnpm psytogen project --help`.
- `pnpm lint` — `biome check . --error-on-warnings`: lint, formatting and import order.
- `pnpm check` — typecheck, unit tests, lint and `pnpm psytogen check`, in order, stopping at the first failure.
- `pnpm psytogen check` — the declaration in `backend/psytogen.ts` compared with the code; a
  deviation exits 1. Before changing a part: `pnpm psytogen map --around <name>`, its
  neighbours, files and tests. `check`, `map`, `diff`, `view`, `versions`, `resume`, `migrate`,
  `backfill` and `eval` run the project's code: never on an untrusted branch outside a sandbox.
  Detail: `pnpm psytogen project --help`.
- Flows: each in `backend/src/modules/<Module>/flows/`, written by `psytogen add flow
  <Module>.<name>`, registered in the module's `registration.ts` and run by the worker in
  `backend/src/wiring/worker/`. Code there is under the lint door, `flows/biome.json`: it
  reaches outside only through a `step`. The body runs again from its top on every resume,
  so a call outside a `step` (a dependency's too) runs each time, and no replay
  reports it. A step's result comes back as JSON: a `Date` is a string, a `Map` is `{}`.
  A flow and its tools are handed the module's `deps.ts`. A flow's own test,
  `flows/<name>.test.ts`, is rewritten with its body. An approval is a `guard` or
  `waitFor(name, { fresh: true })`: a plain `waitFor` takes signals sent before it opened.
  A change to a body that a waiting run would not replay changes the flow's `version`.
  No worker of the new one runs a run of the old; `pnpm psytogen migrate <flow id>`
  crosses it (`--apply`), as `migrations` in the flow's options states.
  A held flow (stderr: `flow <id> held`) waits for code that
  does not run into it and the signal `retry`. A fact is never rewritten: a changed shape bumps
  its kind's version in `facts.ts` and adds an upcaster.
  Detail: `pnpm psytogen project-flows --help`.
- Read models: each in `backend/src/modules/<Module>/readModels/`, written by `psytogen add
  read-model <Module>.<name> --from <Entity> --kept inline|after|on-read|snapshot`, declared in
  the module's `readModels.ts`. A stored one's table is its model in
  `backend/prisma/schema.prisma`; a column added there is mapped in `row`. Deploy the code first,
  then rebuild it through its module's service `rebuild`, which the command `pnpm command
  <key>.rebuild '{"name":"<name>"}'` offers. No foreign key joins a read model's row to a
  table outside the read model.
  Detail: `pnpm psytogen project-read-models --help`.
- Commands: each in `backend/src/modules/<Module>/commands/<name>.ts`, written by `psytogen add
  surface <Module>.<name> --binding command` and listed in the module's `commands/index.ts`.
  `pnpm command <key>.<name> [args]` runs one. A command reads a config value with
  `readConfig(<export>)` of the Env provider.
  Detail: `pnpm psytogen project-commands --help`.
<!-- psytogen:runtime -->

---

## Gates

| Gate | Command | What a pass looks like |
|---|---|---|
| typecheck | `pnpm typecheck` | `tsc -b` alone, exit 0 |
| test:unit | `pnpm test:unit` | `Test Files  N passed (N)` and `Tests  N passed (N)`, exit 0, every file named |
| test:integrated | `pnpm test:integrated` | the same, the database up, exit 0 |
| lint | `pnpm lint` | `Checked N files in <n>ms. No fixes applied.`, no errors or warnings, exit 0 |
| map | `pnpm psytogen check` | `reader: fastify-trpc`, `deviations: 0`, `excused writes: 0`, `read models unwritten: 0`, `undeclared in unmanaged code: 0`, `imports into unmanaged code: 0`, `unread text: 0`, `unresolved: 0`, `access unread: 0`, `writes from unmanaged code: 0`, `callers written in code: N` and `files taking the database client: N` (no fault), `fact versions unrecorded: 0`, `coverage: N/N`, `coverage, opted-out files not counted: (N−O)/N`, exit 0 |

Standing rules about gates:

- **Quote the counts, never "green".** A run that stops collecting files also prints green.
  Report *files and tests*, and say what moved and why.
- **A gate that could not run is reported as not run.** Never claim a pass you did not observe.
- **Baselines are taken live**, before the change, from the real gate, not a document.
- **The map's bar is coverage 1.0, nothing undeclared in or imported into unmanaged code.**
  Every file Psytogen wrote is a module's, each layer a directory of `backend/src`: `modules`;
  below them `providers` (the environment, procedure builders, a command's types) and `paths`
  (page paths); above them `wiring` (the hosts: server, command runner, worker; the composed
  router, web providers, MCP server), which no module may import; above that `api` (the router's
  type). A client imports `api` and `paths` alone. `unmanaged` lists code the project brings.

---

## Standing rules

- **Commit only when asked or, as lead, closing a brief.** Per-file, never `git add -A`, gates passing.
- **Widen only what is obviously correct, low effort and high value;** report the rest.
- **Gates are named before the run.** A gate added after the result was known proves nothing.
- **The owner's words are quoted and dated where they are acted on.**
- **Report honestly.**
- **Halt.** Work that cannot be done as asked stops and reports what blocked it.
- **Almost no comments:** [THE-CODE.md](docs/ways-of-working/THE-CODE.md).
- **The declaration holds what the code cannot say.** A module, a surface, a flow, a page or an
  eval is declared in its `module.ts`, `surfaces.ts`, `flows.ts`, `pages.ts` or `evals.ts`: what a
  page reads, its tools and the flows it streams. What the code states, the map reads and no
  declaration states: a surface's binding, input shape, access (its builder's or route hook's),
  the service it offers, its writes and reads (its service's, else its handler's), a page's path
  (its url's), render and access (its guard's), a flow's waits, a module's imports (its files'),
  an entity's facts (its `facts.ts`'s) and an eval's points, changes and `pass` rule (its file's).
  `pnpm psytogen check` refuses a declaration that states one, and reports what the code holds and
  the declaration does not, or a declaration whose code is gone. Fix the code or the declaration,
  never hide the difference.
- **Status lives in the file's name.** A brief's prefix is its status; `psytogen board` writes
  the board, `docs/briefs/README.md`.
