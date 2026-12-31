# `psytogen new`

## Usage

```text
  psytogen new <name> [options]    write a new project: the workspace, a
                                   server on Fastify and tRPC, its declaration,
                                   Postgres by compose and better-auth, and
                                   docs/, the way of working; creates what is
                                   absent, never
                                   overwrites, and prints what it skipped; with
                                   --client <name>, that client too

new:
  <name>                the project's package name; its back end @<name>/backend
  --dir <path>          where to write it; default ./<name>
  --psytogen <directory>
                        with no network: a release packed on this machine
                        (pnpm release <version>, in Psytogen's checkout),
                        copied into the project; default the registry
  --no-auth             no better-auth: no module Auth, no protected procedure
  --no-server           no server: the command runner is the one host
  --client <name>       a client too, as add client writes it
  --kind <form>         with --client: the client's form, spa or ssr
  --base </p>           with --client: the path its pages begin with
  --harness <name>      claude | agents | gemini | copilot; default claude
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

```text
new:
  <name>                the project's package name (its back end is
                        @<name>/backend):
                        lower-case letters, digits, "-", "." and "_", starting
                        with a letter or a digit; not node_modules
  --dir <path>          where to write it, relative to the current directory;
                        default ./<name>. A directory that exists is written
                        into: each file already there is skipped, never
                        changed; one holding a package.json that names another
                        package, names none or does not parse, or a --dir that
                        is a file or lies under one, is refused, nothing
                        written. Where the project's Biome is installed there
                        (node_modules/.bin/biome), what new wrote is formatted
                        with it, as an add formats
  --psytogen <directory>
                        with no network: the directory a release was packed
                        into (pnpm release <version>, in Psytogen's checkout,
                        packs one into releases/<version>/), holding its seven
                        tarballs, psytogen-cli.tgz, psytogen-flow.tgz,
                        psytogen-generator.tgz, psytogen-mapper.tgz,
                        psytogen-model.tgz, psytogen-observatory.tgz and
                        psytogen-runtime.tgz. new copies them into the
                        project's vendor/psytogen/, which the project commits.
                        A directory missing one, or a release not packed from
                        the build running new, is refused, nothing written.
                        Without it the project takes the seven from the
                        registry, at the version of the command line running
  --no-auth             no better-auth: no module Auth, no protected
                        procedure
  --no-server           no server: the command runner is the one host; no
                        database, compose, Prisma schema, sign-in, journal,
                        worker or client. Its next: steps are pnpm install
                        and pnpm check. Refused with --client
  --client <name>       a client too, named, as add client <name> writes it,
                        after the project; one count over both. With it
                        --kind <form> and --base </p>, each required, no
                        default, each refused as add client refuses it,
                        before new writes anything; either without
                        --client is refused
  --kind <form>         with --client: the client's form, spa or ssr
  --base </p>           with --client: the path the client's pages begin
                        with
  --harness <name>      claude | agents | gemini | copilot: the coding harness
                        whose file the agent briefing is: CLAUDE.md (claude,
                        the default), AGENTS.md (agents), GEMINI.md (gemini)
                        or .github/copilot-instructions.md (copilot); nothing
                        is written at the others. Its Runtime list ends with
                        <!-- psytogen:runtime -->, where add client and the MCP
                        provider add their bullet
  prints "written N · skipped M", then each skipped path; then, for a project
  it created (its package.json among the files written), "next:" and the
  steps to run, two spaces in: cd <dir> (left out for the current directory),
  cp .env.example .env and docker compose up -d --wait, which runs the whole
  project in containers, with where it serves; then one line naming the other
  way, the server run on this machine and never both at once, and its steps:
  cp .env.example .env, docker compose up -d --wait db, pnpm install, pnpm
  --filter ./backend db:deploy and pnpm dev; README.md holds both. The server
  prints "<name> server listening on
  <address>" once it listens and, with auth, refuses to start while a
  migration is not applied, naming each and db:deploy, or while better-auth
  refuses its options, in one line, "auth: <its line>". The root's
  package.json holds dev, build and start: the server under
  NODE_ENV=production; under any NODE_ENV but development a process refuses to
  start without DATABASE_URL (with auth, BETTER_AUTH_SECRET, never
  better-auth's development secret, BETTER_AUTH_URL and AUTH_MAIL); behind a
  proxy, TRUST_PROXY makes the forwarded address, host and scheme the
  visitor's. The options of check, map and diff do not
  apply to new, and these apply to new only
```

`new <name> [--psytogen <directory>] [--dir <path>] [--no-auth]
[--no-server] [--client <name> --kind <form> --base </p>]
[--harness <claude|agents|gemini|copilot>]` writes a project
(with `--no-server`, the workspace, its declaration, the environment's
provider, the briefing and `docs/` alone: [a project](../topics/project.md);
default `./<name>`, better-auth on;
a client only with `--client <name>`, as `add client` writes it;
`docs/`, the way of working, always;
`compose.yaml`, its Postgres service the project's own: its database named
after the project, the name's first 63 characters, on a host port derived
from the whole name, `databasePort(name)`, `15432 +` the first four bytes of the
name's SHA-256 read big-endian `% 10000` (`demo` 25284), which `.env.example`'s
`DATABASE_URL`, `backend/src/providers/env/env.ts`'s fallback,
`backend/test/database.ts`'s and its test's name too, each TypeScript file by
constants of its own, `COMPOSE_PORT` and `NAME`, so no two projects, nor a
project and Psytogen's own database on 5432, share a server, the compose file's
comment above the port naming where to change it when another process holds it;
the same file's two services that run the project in development, on a head
both share: `setup`, the packages installed inside a container and the
migrations applied, which ends, and `app`, `pnpm dev` on the mounted project,
started once `setup` has ended with success and healthy while the server
answers `/health` 200, its ports published to this machine alone, with the
volumes the container's own install keeps its packages in and the anchors
`# psytogen:client-volumes`, `# psytogen:client-volume-names`,
`# psytogen:client-environment` and `# psytogen:client-ports`, where `--client`
makes
the client's lines as `add client` does
([a project](../topics/project.md) says what each holds);
`backend/test/setup.ts`, the integrated run's global setup, dropping, of the
project's own test databases no session holds, each whose name's time is 30
minutes or more behind the server's clock, never another project's nor a name
of another form, then asking the server's `pg_available_extensions` for each
extension a `CREATE EXTENSION` of a migration names (`requireExtensions`, its
test `backend/test/integrated/setup.test.ts`), one it does not offer failing the
run once, before any file, `the integrated run needs the Postgres extension
"<name>", which this server does not offer; compose.yaml names an image that has
it (docker compose up -d --wait)`, written to stderr first, never skipped, its
`backend/test/database.ts` naming each
`<PREFIX>_<the server's UTC time, YYYYMMDDHHMMSS>_<16 hex>`, `PREFIX` the
project's own, `test_` and the compose database's name, each character but a
letter, a digit or `_` written `_`, cut at 24 (so a name fits Postgres's 63
bytes);
`backend/prisma/schema.prisma` (Prisma 7.10.1's head, then a model of each
table of `@psytogen/flow`'s `requiredTables`, the facts model `Fact` among them,
named by its table in PascalCase less a plain plural's `s` (`instances`:
`Instance`; `status` and `inboxes` whole), rendered by the generator's
`prisma.ts` at `// psytogen:models`),
`backend/prisma/migrations/00000000000000_psytogen/migration.sql` (`ddl`'s
statements of each table's first form, `formOf(table, 1)`) and, for each later
form of the shape, one migration adding the columns it added to every table,
`00000000000002_version/migration.sql` (the column `version` its form 2 added,
`ALTER TABLE facts ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1`)
and `migration_lock.toml`, `backend/prisma.config.ts`, and the module `Journal`
(`backend/src/modules/Journal/`: `module.ts`, `defineModule` in the `modules`
layer owning each table of `requiredTables`, `services/health.ts`, the
service `GET /health` offers,
`registry.ts`, the repository functions a service begins
a flow, reads its starter and its end and lists a person's flows by, `begin`,
`starterOf`, `endOf` and `startsBy`, and the plain function every reader of a
thread's holder goes through, `holdingIn`, `page.ts`, the one page form every
list takes (`PageInput`, `pageOf`, `nextOf`, `Paged`, and `MOST`, 50, the most
items one answer of many holds)
([the service layer](../topics/the-service-layer.md))), declared at
`// psytogen:modulePaths`; with auth, Auth's `services/me.ts`, the service `me`,
answering a signed-in caller their email as the `user` table holds it
(`emailOf`) and refusing any other `ASK_ME_REFUSED`, its rule `mayAskMe`,
`rule(signedIn)`, so the map draws it admitting `signed-in`, which
Auth's `router.ts` offers as `auth.me` (composed under `auth`, declared in
Auth's `surfaces.ts`), `services/markActive.ts`, `activity.ts` and
`day.ts`, which keep the day a person was last active and read who has been
quiet since ([its auth](../topics/project-auth.md)),
Auth's `apiKey` table, its repository functions,
`keys.ts` and Auth's `rule.ts` (who may ask `me`, and who may issue and hold
keys; the first MCP tool
writes the key services, `add provisioning` inserts `maySetRole` there);
the plumbing as modules of their own, each a `module.ts` declared at
`// psytogen:modulePaths` and owning no table, in four layers beside `modules`
(which may import `providers` and `paths`):
below it `providers` (`mayImport: ["paths"]`), what the modules build on, `Env`
(`backend/src/providers/env/`: `env.ts` and its test), `Csp`
(`backend/src/providers/csp/`: `csp.ts`, the content-security policy, and its
test), `Database` (`backend/src/providers/database/`: `client.ts`, the Prisma
client, `prismaClient()`, which every side reading the database imports, and
`databasePool()`, the one `pg` pool a process makes itself), `Offers`
(`backend/src/providers/offers/`: `offers.ts`, how a surface offers a service,
written once where every module's surfaces and every host reach it: `serve` and
`serveStream`, a typed call's resolvers, `handle`, a route's handler, `ran`,
what the MCP server runs a tool's service with, `callingOf`, the caller a
request's session gives, `aborted`,
each binding's answer to `@psytogen/runtime`'s `TooManyRequests`, a run past one
of the project's caps, in its own form, the store every service runs on,
`openStore` and `mountStore` (the server opens its store before it listens, with
a flow or without), `useFlowStore` and
`flowStore`, the flows a host registers, `useFlows` and `registeredFlow`,
and `projected`, the
journal's store with the inline read models kept, and its unit test
`offers.test.ts`, each one text with sessions or without) and
`Procedures` (`backend/src/providers/procedures/`: `trpc.ts`, the
procedure builders, `publicProcedure` and with auth `protectedProcedure`, the
call context and `answered`, and `roles.ts`, the project's roles, each named
once and imported by every module's rule that asks it, `export const ADMIN =
"admin";` before `// psytogen:roles` and listed in `ROLES` at
`// psytogen:role-list`, importing nothing; a role is asked in a
service's rule, never by a builder); below that `paths` (`mayImport: []`), each
client's page paths, which `add client` writes, its module `Paths`, and every
layer and every client may import; above `modules` `wiring`
(`mayImport: ["modules", "providers", "paths"]`), the hosts that offer the
modules and what gathers them,
`Server` (`backend/src/wiring/server/`: `app.ts`, `index.ts`, `security.ts` and
their tests, `app.test.ts` one text with sessions or without, building the
server through `backend/test/server.ts`'s `testApp()`, `surfaces.ts`
declaring `GET /health`, the server's own route,
offering `Journal`'s service `health`, whether the server serves and whether
something is wrong ([a project](../topics/project.md), its health), which asks
no caller, so no session is read for it), `Worker`
(`backend/src/wiring/worker/`: `registrations.ts`, the list below) and
`Trpc` (`backend/src/wiring/trpc/`: `appRouter.ts`, with auth composing
Auth's router under `auth`); above that `api`
(`mayImport: ["wiring"]`, declared before
`// psytogen:layers`), the composed router's type alone, `Router`
(`backend/src/api/router/`: `router.ts`, `export type { AppRouter }` from
`appRouter.ts`, which `backend/package.json` exports as `./router`), which a
client's layer may import beside `paths`; so a module importing the server's
app, the builders importing a module, `paths` importing anything of the
project, or a client file importing any file of the server but `router.ts` and
its own paths is a `forbidden-import`; `unmanaged` empty, its
comment saying it is for code the project brings that no module declares;
the server's security, `backend/src/wiring/server/security.ts` (CORS, and the
content-security policy, which it imports from `Csp`, with three more headers,
which `buildApp` mounts first; with auth the allowed origins are
`trustedOrigins()`, without it none until listed there) and its test
`security.test.ts`, both the module `Server`'s, and `@fastify/cors` 11.4.2 in
`backend/package.json`
([a project](../topics/project.md), [its auth](../topics/project-auth.md));
the project's one list of its modules
`backend/src/wiring/worker/registrations.ts`
(`export const registrations = [ … ]`, each module's registration listed at
`// psytogen:registrations` and imported at
`// psytogen:registration-imports`, importing nothing until a module registers),
the module `Worker`'s: the server and the worker it mounts are given it, and the
command runner reads it;
with auth, better-auth's four models `User`, `Session`, `Account` and
`Verification` in that schema after `// psytogen:models`, as `auth:generate`
writes them over better-auth 1.7.16, and their migration
`backend/prisma/migrations/00000000000001_auth/migration.sql`, as Prisma 7.10.1
renders it, better-auth over Prisma's client (`prismaAdapter`,
`authOptions(prisma)`) in the module `Auth` (`backend/src/modules/Auth/`:
`module.ts` owning `user`, `session`, `account` and `verification`,
`surfaces.ts` declaring the handler's `GET /api/auth/*` and `POST /api/auth/*`,
each read `anyone`, reading and writing the four tables through the library,
by its form ([readers](../topics/readers.md)),
`auth.ts` (`baseUrl()`, `trustedOrigins()`, the one list of trusted origins,
read when called, better-auth's options with one plugin, their database hooks
refusing a write of text the store cannot hold, and `authProblem`) with
its unit test `auth.test.ts`, `handler.ts` with `handler.test.ts`, `hooks.ts`,
the hooks read where they are used, with `hooks.test.ts`, `sessions.ts`, the
server's one session reader, decorated on the server as `sessions`, asked once
for each request (`@psytogen/runtime`'s `readOnce`), answering the signed-in
user's id and role alone, through which the tRPC context, both hooks, the MCP
provider and a server-rendered page's caller read the session and which honours
the session cookie on a write
only from a trusted origin
([access](../topics/access.md)), with its unit test `sessions.test.ts`,
`repository.ts`, `userOf`, the user an id names with the role the `user`
table holds for them, none for an id no user holds, and `roleOf`, that role
alone, each read when asked, where no session carries it (an agent's tool, a
step, the corpus's retrieval, a project command run `--as` a user),
`setRoleOf`, the one write of a role,
and `library.ts`, the sign-in library a command reaches, built by the command
runner when first asked;
better-auth refuses `role` in a request, `input: false`;
the briefing's Auth bullet names it and says email sign-up stays open and how
to close it, `emailAndPassword.disableSignUp`), and
`backend/src/modules/Auth/generate.ts`, the script `auth:generate` runs
(`NODE_ENV=development node src/modules/Auth/generate.ts && prisma format`),
which writes a field added under `additionalFields` into the schema, keeping
every field, relation and model added by hand;
`backend/package.json`'s `postinstall` (`prisma generate`, into the ignored
`backend/generated/`), `db:generate`, `db:migrate`
(`prisma generate`, then `backend/migrate.ts`, which writes the schema's change
as a migration that is undone whole, `--name <name>`, and applies it: [the add
commands](../topics/the-add-commands.md), *A migration of the database*) and
`db:deploy`;
each integrated test's database migrated by the helper through `pg`;
the agent briefing at the path its harness reads, `CLAUDE.md` by default, else
`AGENTS.md`, `GEMINI.md` or `.github/copilot-instructions.md`, its Runtime list
ending with the anchor `<!-- psytogen:runtime -->`);
Psytogen's packages, each named by its exact version, the command line's own or
that of the release `--psytogen` names: the root's `@psytogen/cli`, the server's
`@psytogen/mapper` and `@psytogen/runtime` (and with `--client` the client's,
whose chat page imports the run time's types) and the server's `@psytogen/flow`
beside `effect` at the engine's own pin, since every module's repository, read
rule and services import them;
`pnpm-workspace.yaml`'s `overrides:`, which alone say where each of the seven
comes from, in name order: its version, so from the registry, or with
`--psytogen` its tarball, `file:vendor/psytogen/psytogen-<name>.tgz`, a
package's own dependency on another of the seven among them; then
`@prisma/config`'s `effect` at a release past the known advisory on the one
Prisma's config pins, and `mysql2` at `3.25.0`, past the known advisory on the
one Prisma and better-auth reach, which a project on Postgres never loads,
until both require a patched release themselves; with `--psytogen`, after the
project's files and the client's, the release's seven tarballs copied into
`vendor/psytogen/`, each created while absent and never overwritten, as every
file is, and counted in `written N · skipped M` with them (a second run skips
the seven); ([a project](../topics/project.md) says what an install verifies and
how a project upgrades);
it creates what is absent, never overwrites, and prints `written N · skipped M`
and each skipped path (into a directory whose project's own Biome is
installed, `node_modules/.bin/biome`, a project adopted with
`new <name> --dir .`, the files it wrote formatted with it, as
[the add commands](../topics/the-add-commands.md) format theirs, a failure the
one line `not formatted: …`, exit 0 still), then, last, when the run created
the project's root `package.json` (not a second run, not a project adopted with
`--dir .`), `next:`
and, two spaces in, `cd <dir>` (the directory as given, in single quotes when it
holds a character outside `[A-Za-z0-9_./-]`, a quote within written `'\''`;
left out when it is the working directory) and the generator's `NEXT_STEPS`,
`cp .env.example .env` and `docker compose up -d --wait`, compose running the
whole project, the last followed by where it serves,
`(the server on http://127.0.0.1:3000)`, with an `spa` client
`(the server on http://127.0.0.1:3000, the client <name> on
http://localhost:5173<base>)`, the base left out at `/`,
with an `ssr` client `(the server and its pages on http://127.0.0.1:3000)`;
then the line
`or, the server on this machine (never both at once: they take the same ports):`
and, two spaces in, the generator's `HOST_STEPS`, `cp .env.example .env`,
`docker compose up -d --wait db`, `pnpm install`,
`pnpm --filter ./backend db:deploy` and `pnpm dev`;
the project's `README.md` (one template for both sets, written once, edited by
no `add`) holds the first steps in order under *First run*, with what compose
runs, where it serves and how it is followed, stopped and started again, the
others under *The server on this machine*, the five gates by their commands and
where they run, and where the briefing and `docs/` are; the briefing's install
bullet holds the first steps;
the server's `index.ts`, after `requireEnvironment()` (a `NODE_ENV` its shell
names none of `development`, `test` and `production` exactly refused, exit 1:
[a project](../topics/project.md)'s environment), `loadEnv()` and
`requireAddress(readConfig(DATABASE_URL))` (with auth the address read once,
asked, handed on, then `requireAuthConfig()`), its env import ending at
`// psytogen:env-imports`, holds
`// psytogen:start`, where the first `add agent-type` or `add corpus` inserts
the models' `announceModels()` (its import at `// psytogen:start-imports`, the
line above `./app.ts`'s import, where Biome's import order keeps it), and writes
`<name> server listening on <address>` to stdout once `listen` answers,
`<address>` the one its socket is bound to
(`listeningOn(app.server.address())`, `backend/src/providers/env/env.ts`, with
its test), so `HOST=0.0.0.0` reads `http://0.0.0.0:<port>`, every interface, not
the first address Fastify found, and with auth, before the app is built,
awaits `requireMigrations(pool, url)`
(`backend/src/modules/Journal/migrations.ts`, called from `index.ts` alone, so
`buildApp` and every test that builds the app read no migrations table): each
directory of `backend/prisma/migrations/` holding `migration.sql` for which
`_prisma_migrations` holds no row of its name finished and never rolled back (no
such table, `42P01`: none applied) is one stderr line,
`database: migration <name> is not applied`, then
`database: run pnpm --filter ./backend db:deploy`, and a database it cannot
reach one line naming it, its host and its port (never the URL or its password),
then `database: run docker compose up -d --wait`, either ending the pool and
exiting 1, no stack (its one statement a `SELECT`); then it builds
better-auth's instance and awaits `authProblem(auth)`, the first line of the
error better-auth's context settles with (a promise that would otherwise reject
after the listening line), and with one writes `auth: <that line>` to stderr,
ends the pool and exits 1, no stack and no listening line.

Its root `package.json` holds `dev` (`pnpm -r --parallel --if-present dev`,
the server's `NODE_ENV=development node --watch src/wiring/server/index.ts`),
`build` (`pnpm -r --if-present build`) and `start`
(`pnpm --filter @<name>/backend start`, the server's
`NODE_ENV=production node src/wiring/server/index.ts`);
under any `NODE_ENV` but `development` the server refuses to start without
`DATABASE_URL` (with auth, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` and
`AUTH_MAIL`), naming
the first unset value it reads, `DATABASE_URL` never falling back to the
compose database ([a project](../topics/project.md)'s environment), and
`.env.example` states that rule at its head and names the production variables
and every variable a generated file reads (with auth `BETTER_AUTH_SECRET`,
`BETTER_AUTH_URL` and `BETTER_AUTH_TRUSTED_ORIGINS` commented, none set,
`BETTER_AUTH_URL`'s development value `http://127.0.0.1:<PORT, else 3000>`, so
moving the port moves it), and says that a client's Vite config reads the root
`.env` too;
behind a proxy, `TRUST_PROXY` (`true`, or the proxies' addresses or CIDRs;
unset, the forwarded headers ignored) makes the forwarded address, host and
scheme the visitor's, and better-auth reads that address from the `x-client-ip`
header the auth handler sets.

`new` installs nothing and asks no registry. Without `--psytogen` it names the
version of the command line running it, so a project is started from npm by
`pnpm dlx @psytogen/cli@<version> new <name>`, the version named, since pnpm
holds back a release less than a day old that is not. Run from Psytogen's
checkout, whose version is on no registry, it is refused, exit 2, `new is
refused, nothing written: this is Psytogen's checkout, whose version is on no
registry; give --psytogen <directory>, a release packed from it (pnpm release
<version>)`. A command line packed on this machine and never published names a
version the registry does not hold, which the install says. With `--psytogen`,
before anything is written, after the directory's and the client's refusals
below, a release directory (resolved from the working directory) missing any of
the seven is refused, `new is refused, nothing written: <directory as given>
holds no <each absent, joined by ", ">`, and so is a release not packed from the
build running `new`: the command line's and the generator's tarballs, the two
whose code and templates write the project, are read (gzip, then each ustar
entry under `package/`) and compared, file by file and both ways, with what the
running packages would pack (each file under their `package.json`'s `files`,
less the compiled tests, their support files and the fixtures under `dist`;
`package.json`, `README.md`, `LICENSE` and `GENERATED-FILES.md` only looked
for, since the packer writes the first anew and adds the others itself),
`new is refused, nothing written: <directory as given> is not a release of this
build: psytogen-<name>.tgz differs at <the first path that differs, in code-unit
order>; pack one from this build (pnpm release <version>, in Psytogen's
checkout)`, `is not a tarball` in place of `differs at <path>` for a file that
is no gzipped archive. The flow engine's, the mapper's, the model adapter's, the
observatory's and the run time's tarballs are not compared: a release in which
one of those five was swapped by hand is taken. `pnpm release` refuses a version
already packed, so pack a new version from the build that will run `new`.

The directory must be the project's, or none's (`directoryProblem`): before
anything is written, a `--dir` that is a file, or the nearest of its ancestors
that exists being one, is refused, `new is refused, nothing written: <that path,
as --dir gave it> is a file`; a directory holding a `package.json` whose `name`
is another package's,
`new is refused, nothing written: <dir>/package.json is the package "<its
name>", not "<name>"; give an empty directory, or the directory of the project
<name>`, one naming no package (`… names no package; …`) and one that is not a
JSON object (`… does not parse; …`) the same, exit 2 each, so `new` never writes
a project around another package; a directory with no `package.json`, whatever
else it holds, is written into, and the project's own directory, its root
`package.json` named `<name>` as `new` writes it, is the same command again,
which `new <name> --dir .` adoption relies on. The project's name is never
`node_modules`, which npm refuses as a package name and the install writes:
`the project name "node_modules" is refused: the project's own layout uses it`.

On a terminal (stdout a TTY) every line `new` prints, a skipped path and the
next steps' `cd <dir>` among them, is cleaned, each control character U+FFFD
(the [design language](../topics/design-language.md)'s rule), as each `add`
cleans its own; piped, as written.

A `new` that writes a file appends its line to the project's recipe,
`psytogen-recipe.txt`, created where absent: the release it copied, then
`new <name>` and each option given but `--dir` and `--psytogen`, the file
counted as written ([the add commands](../topics/the-add-commands.md)).

See also: [the add commands](../topics/the-add-commands.md),
[exit codes](../topics/exit-codes.md).
