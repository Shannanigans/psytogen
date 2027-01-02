# A project

A generated project's database, schema, modules and scripts; its briefing
keeps a short bullet and points here.

- No server: a project `psytogen new --no-server` wrote has no server, database,
  compose, Prisma schema, sign-in, journal or worker: its one host is the
  command runner, `pnpm command <key>.<name> [args]`, which reads the root's
  `.env` and hands every command `noJournal`, a store that answers every read
  of the journal with nothing and refuses a service's staged write and a
  repository's table read (`query`) in one line, exit 1. Its
  root scripts are `typecheck`, `test:unit`, `lint`, `check`, `psytogen` and,
  with its first command, `command`; an add it cannot take refuses in one line
  ([the add commands](the-add-commands.md)). The parts below that name the
  database, the schema, the server or compose are a server's project's.
- Psytogen's packages: `@psytogen/cli`, `flow`, `generator`, `mapper`, `model`,
  `observatory` and `runtime`, all at one version, which `pnpm psytogen
  --version` prints. Each `package.json` names the ones it uses by that exact
  version, and the seven `overrides:` of `pnpm-workspace.yaml` say where each
  comes from,
  alone: its version, so the registry, npm's unless your own configuration names
  a mirror; or `file:vendor/psytogen/psytogen-<name>.tgz`, a tarball the project
  commits, where `psytogen new` was given `--psytogen <directory>`. Such a
  project installs with no registry asked for an `@psytogen` name, and each
  release is about 1.4 MB of binary files in its git history. The overrides hold
  a package's own dependency on another of the seven too, so the seven move
  together and the server holds one flow engine. To take the seven from npm
  instead, write the version in those lines, delete `vendor/psytogen/`, then
  `pnpm install`.
  What an install verifies: the first one takes the SHA-512 the registry gives
  for each package and refuses other bytes, and `pnpm-lock.yaml` keeps it, so
  every `pnpm install --frozen-lockfile` after it installs those bytes or fails.
  That first answer is the registry's word: it rests on npm, and on who may
  publish under `@psytogen`, or on the mirror your own configuration names.
  Commit the lockfile. Four files of the project can change where the seven come
  from or which bytes they are, and none is ignored by git, so read each change
  to them: `pnpm-workspace.yaml`, `pnpm-lock.yaml`, an `.npmrc` and a
  `.pnpmfile`. The map reads the overrides alone, and a line that names neither
  an exact version nor a tarball there takes that package off it. pnpm holds
  back a version published less than a day before, and takes one named exactly:
  it then writes its name under `minimumReleaseAgeExclude:` in
  `pnpm-workspace.yaml`, which `psytogen drift` lists as changed.
  The commands that wrote the project are its recipe, `psytogen-recipe.txt`, a
  line each ([the add commands](the-add-commands.md)). A later release is taken
  by replaying the recipe with that release's command line, carrying the
  project's own changes onto what it writes, then the gates: `pnpm psytogen
  project-upgrade --help` prints each step ([a project's
  upgrade](project-upgrade.md)). The version alone, changed in the overrides,
  would leave every file the commands wrote as the older release wrote it.
  Where the packages are tarballs, `rm -rf node_modules` comes before that
  install, because pnpm keeps, for each `file:` tarball,
  one record in its store under the tarball's path from the project's root,
  and that path is the same in every project holding Psytogen's packages: where
  another working copy on the machine (a second project, a worktree, a project
  `psytogen new` wrote from the same release) installed the same tarballs
  before, `pnpm install` over a `node_modules` already there finds them in the
  store and leaves in place each of Psytogen's packages no `package.json`
  of the project names (the generator and the observatory, and the flow
  engine and the run time until the server names them), with the lockfile and
  the command line updated and exit 0.
  So that such an install is never silent, the `package.json` of each of a
  release's seven packages names one build (`psytogenBuild`), and the command
  line, before any command but `--help`, compares its own with that of each
  package it loads (the flow
  engine, the generator, the mapper and the observatory): where one
  names another build or none it runs nothing, one line on stderr, exit 2,
  `psytogen: node_modules holds more than one build of Psytogen:
  @psytogen/generator <version>, @psytogen/observatory <version> are not of the
  build of @psytogen/cli <version>; remove node_modules, then pnpm install`.
  Where a package left behind lacks a name the command line imports from it,
  the command line cannot be loaded beside it, and the same line is the answer
  to every command, `--help` too.
  A command line whose own `package.json` names no build (Psytogen's checkout)
  compares nothing.
  A tarball replaced with no `pnpm install` after it fails a fresh
  `pnpm install --frozen-lockfile` on the integrity the lockfile holds (pnpm's
  line names `--update-checksums`), while a `node_modules` already there keeps
  the older package and says nothing: run `pnpm install` after every copy.

- The first run: `cp .env.example .env`, then `docker compose up -d --wait`,
  which runs the whole project in containers and returns once the server
  answers (the README's *First run*).
  Beside the database, `compose.yaml` holds two services on a head they share
  (`x-node`: the image `node:24.22.3-bookworm`, the project mounted at `/app`,
  the volumes and the environment below): `setup`, which waits on the database
  healthy, runs `corepack enable`, `pnpm install --no-frozen-lockfile` and
  `pnpm --filter ./backend db:deploy`, and ends; and `app`, which waits on
  `setup` ended with success and runs `pnpm dev`.
  `app` publishes its ports to this machine alone (`127.0.0.1`): `PORT`, 3000
  unless set, and each `spa` client's `<NAME>_PORT`, 5173 for the first, each
  as `.env` or the shell sets it, compose reading the same `.env`.
  The containers name the database by its service (`db:5432`) and read no
  `DATABASE_URL` or `HOST` from `.env`; the server and a client's dev server
  listen on every interface of their container (`HOST=0.0.0.0`).
  The lockfile is not frozen there, so a package an `add` names is installed at
  the next start; the container writes `pnpm-lock.yaml` and `backend/generated/`
  into the project, as an install on this machine writes them, and keeps pnpm
  and its store in the volume `pnpm` (`pnpm_config_store_dir=/pnpm/store`, so
  no store is written into the project).
  The containers keep packages of their own, built for their system: each
  `node_modules` (the root's, `backend/`'s and a client's) is a volume mounted
  over the directory this machine's install uses, so the two never share a
  file, and beside each is a bind of `node_modules/.compose`, a directory
  Docker makes inside this machine's, so that directory is never empty: pnpm
  replaces an empty `node_modules`, and a volume mounted over a directory that
  is replaced is lost to the running container. So `pnpm install` and the
  gates run on this machine beside the containers.
  `app`'s health check holds two things: `/health` is answered 200, and
  each `node_modules` is still mounted from the container's own volume, as the
  mount table (`/proc/mounts`) says. After `rm -rf node_modules` here it fails,
  its log (`docker inspect`) naming the directory and
  `no longer the container's own: docker compose restart app`;
  `docker compose up -d --wait` exits 1 on the unhealthy container, and
  `docker compose restart app` gives the mounts back.
  `docker compose logs -f app` follows the project; `docker compose logs setup`
  says why a start failed (a migration that fails leaves `app` not started on a
  first start, and running on the migrations applied before when it was);
  `docker compose down` stops everything and keeps the data; after a
  `package.json` or a migration changes,
  `docker compose up -d --wait --force-recreate`, which keeps the data too:
  without `--force-recreate` the migration is applied, but a server that ended
  for want of it is not started again, its container left running.
  The other way runs the server on this machine, with Node 24 and pnpm:
  `docker compose up -d --wait db`, then `pnpm install`,
  `pnpm --filter ./backend db:deploy` and `pnpm dev`; never both at once, since
  they take the same ports (`docker compose stop app` frees them).
  On a Linux host whose Docker runs as root, the directories Docker makes and
  the files the container writes are root's, where this machine's install may
  be refused: there, use one way at a time.
  `setup` and `app` are development's alone.

- A deployment: an image, which [`add deploy`](../commands/add-deploy.md)
  writes with what a provider deploys it by: [its
  deployment](project-deploy.md). `compose.yaml` is development's alone.

- The server's health: `GET /health`, open to anyone, counted against no cap,
  for a host to ask whether to send a new version its visitors, and for a
  monitor to read that something is wrong; `HEAD` gives the status alone. Its
  states, `HealthState` in `@psytogen/runtime`'s `health.ts`, moved in its
  `stateAfter` alone, each time it is asked:
  - `starting`: 503, `{ "message": "the server is starting and serves nobody
    yet; next: ask again in a few seconds" }`, until the database has answered
    and the worker, where the project has one, has run for 2 s
    (`SWEEP_INTERVAL`), so that one which dies as it begins never counts as
    running. Before it the server listens on no port: it opens its store first,
    and ends, exit 1, where the database is away or its tables are not those
    this version requires.
  - `ready`: 200, `{ "state": "ready" }`.
  - `paused`: 200, a deploy changes the database: what writes is refused for a
    moment, or until the operator ends it ([a project's
    deployment](project-deploy.md), *The pause*).
  - `degraded`: 200, `{ "state": "degraded" }`, it has served and something is
    wrong. It is `ready` again once nothing is.

  **What is wrong is in the server's log alone**, since anyone may ask: the
  answer is the state and nothing else, one thing wrong or several, whichever
  they are. The log says each in one form, `troubleOf` in `@psytogen/runtime`'s
  `trouble.ts`: `<what>: since <when>: <why>` as it is found, for each new
  reason, one already told waiting for the hour, and each hour while it lasts by
  its last reason; then, once, `<what>: well again, after a trouble since
  <when>`. The time is UTC, and when this server found it:
  - the database failed, or did not answer within 2 s: `health: the database:
    since 2026-01-01T10:00:00.000Z: it did not answer within 2 s`;
  - the worker is down or cannot read the journal, so no flow goes on: `health:
    the worker: since <when>: it failed: <why>`, or `the sweep cannot read the
    journal: <why>`;
  - a flow the worker starts as it boots, whose start the database has not
    answered for 30 s: `health: the start of <flow id>: since <when>: the
    database has not answered it`, and in the end `waited for no more, after a
    trouble since <when>` ([the flow at run time](the-flow-at-run-time.md));
  - what a module's own check found: `health: <Module>.<name>: since <when>:
    <why>`.

  A pause is told by the same form, `pause: since <when>: a deploy (<by>)
  changes the database`, the time being the pause's own, then `pause: over; this
  server serves whole again, after a pause since <when>`. That one is under way
  is no secret: `/health` says `paused` to a stranger, and each page says as
  much to whoever presses something. For the 2 s in which the worker begins
  again after it, `/health` is `degraded` and the log names nothing.

  A module has a check of its own by naming it in its `registration.ts`:
  `health: { "<Module>.<name>": <gateway> }`, a gateway of its own that answers
  why something is wrong, or `undefined` while all is well. `psytogen check`
  names any other way of writing it ([readers](readers.md), *Outside the form*).
  `add backup` writes one, for a missing copy ([backups](project-backup.md)).
  Each server asks each check every 5 minutes (`CHECKED_EVERY`), the first time
  once it has served that long, and never for a request, so a check may call an
  outside service. One that is refused, dies or does not answer in a minute
  counts as wrong. Its words go to the log, so they name no person.

  Nothing turns a server that was once ready to 503. A host that restarts on a
  failing check, as many do, would restart it over and over through a
  database's outage, and a start with the database away ends at once, so
  nothing would be served even where no database is needed. A server first
  asked during an outage has not been seen ready: it answers 503 until the
  outage ends, so a host asks from its start. What is wrong is tried again by
  the server itself: the database each second, the worker and a start for as
  long as the server runs, a module's check every 5 minutes. The one failure of
  the worker's that is not, a database whose tables are no longer those the
  version requires, found as the worker is begun again, ends the server itself,
  exit 1, which a host sees without asking. So a host's check says when to let a
  version in; what stays `degraded` is for a monitor that reads the `state` to
  tell somebody. Where a server is stuck in a way only a restart mends, its
  connections all held for good, `/health` cannot tell it from an outage, and
  the restart is somebody's to make.
  The database is asked by one statement on the server's own connections, one at
  a time and once a second (`ASKED_EVERY`), whether or not anyone asks
  `/health`, which answers at once by what was last found. So its time tells
  nobody more than its words, and a database fallen silent is `degraded` within
  3 s, 2 of them its time to answer (`ANSWERED_WITHIN`).

- The server's stop: at a `SIGTERM` it takes no new connection and its worker
  no more work, answers the requests it has, each connection closed after its
  answer, and lets the flows' steps running end, then closes its worker and its
  store and exits 0 (`stopOnSignal` in `@psytogen/runtime`'s `stop.ts`, called
  by `wiring/server/index.ts`).
  - A follow is cut once no other request is left and no step runs; its page
    opens it again from the last event it had, on the server that is there by
    then.
  - A step in flight ends and is recorded, and the flow's next is left to the
    next worker ([the flow at run time](the-flow-at-run-time.md)). One that does
    not end within 57 s is cut, nothing of it recorded but its start and the
    model calls known to be billed, one cut as it streams with the counts told
    by then, one that does not stream leaving nothing, and the next worker
    begins it again from its top. One line of the log counts the flows cut, one
    whose step was recorded in that same moment among them: `stop: 1 flow still
    ran after 57 s and was cut; the next worker takes up what it left, a step
    not recorded from its top`. So a step is safe to repeat, as a crash asks of
    it already: what it did outside before it was cut, it does twice.
  - A request in flight, a stream or a download too, has the whole 60 s, since
    a server that still answers one cannot close.
  - Not done within 60 s (`STOPPED_WITHIN`), it exits 1, one line of the log
    saying what was still open: `stop: not done within 60 s, so it ends at
    once; still open: 2 requests`. A host is to wait longer than that before it
    kills the server.
  - A database that does not answer holds a stop for the whole 60 s, a step
    running or none. That line alone tells it, ending `still open: the worker
    or the store, whose database has not answered`; a step whose end was not
    recorded is begun again.
  - Another `SIGTERM` meanwhile changes nothing, since a host may send a second
    before it kills. A `SIGINT`, Ctrl-C, ends the server at once, as ever; the
    first process of a container ignores it. Under `pnpm dev`, once Vite has
    served a page of an `ssr` client, a `SIGTERM` ends the server at once too.
  - `/health` has no state for it: no new connection is taken, and a request
    already in is answered as before.

- What the server counts and times goes to the collector
  `OTEL_EXPORTER_OTLP_ENDPOINT` names, and nowhere while it is unset
  ([its telemetry](project-telemetry.md)).

- The database: `docker compose up -d --wait db` starts the Postgres service in
  `compose.yaml` alone, its database `<database>` on host port <port>, the
  project's own, derived from its name, published to this machine alone
  (`127.0.0.1`), started again when Docker starts unless it was stopped, its
  password `postgres` but where a deployment sets its own (above);
  `DATABASE_URL` names it (`.env.example`) as this machine reaches it.
  `docker compose --profile tracing up -d --wait` adds the trace viewer, Jaeger,
  its page at `http://localhost:16686`, each flow under its name, its two ports
  published to this machine alone.
  `pnpm psytogen trace <flow id> --out trace.json` (the database from
  `--database`, else `DATABASE_URL` in the shell, else the root `.env`, as the
  server reads it) writes a trace and `curl -X POST
  http://localhost:4318/v1/traces -H 'content-type:
  application/json' --data-binary @trace.json` sends it (without the
  `content-type` header Jaeger answers 415).
  The server's own [live traces](project-telemetry.md#live-traces) reach it with
  `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://localhost:4318/v1/traces`.
  `docker compose up -d --wait`, the README's second step, starts it with the
  rest.
  Every integrated test applies every migration, so that run needs each Postgres
  extension a migration creates: its global setup asks the server for each and
  fails once, naming one it does not offer.

- The schema: `backend/prisma/schema.prisma` states the project's tables, read
  by Prisma 7.10.1 (`prisma`, `@prisma/client` and `@prisma/adapter-pg` in
  `backend/package.json`).
  Its model `Fact` (`@@map("facts")`) and a model of each other table
  `@psytogen/flow` requires are rendered by `psytogen new` from the engine's
  `requiredTables` and owned by the module `Journal`: add to them if you must,
  never drop or change what is there.
  `pnpm --filter @<name>/backend db:deploy` applies `backend/prisma/migrations/`
  (committed; the first, `00000000000000_psytogen`, creates the engine's tables)
  to `DATABASE_URL`'s database.
  A column, a relation or a model is added by editing the schema, then
  `pnpm --filter @<name>/backend db:migrate --name <name>`, which writes its
  migration and regenerates the client;
  `db:generate`, and every `pnpm install`, writes the client into
  `backend/generated/` (ignored by git and Biome), and `prismaClient()`
  (`backend/src/providers/database/client.ts`, the provider `Database`) is the
  typed client, which every side that reads the database imports;
  `databasePool()` there is the one `pg` pool a process makes itself (the
  server's, with auth), an idle connection the database ends (a restart, a
  failover) one stderr line, `database: an idle connection ended: <message>`,
  never the process's end.
  The first `prisma` command of a version on a machine fetches Prisma's schema
  engine into `~/.cache/prisma`, once.
  The integrated tests' helper applies the migrations to each test database
  through `pg`.
  With a flow, the worker verifies the database before it runs one: a piece
  absent or differing is one stderr line, `database: <piece>`, then `database:
  run pnpm --filter ./backend db:deploy; a piece a migration removed is restored
  in backend/prisma/schema.prisma first (pnpm db:migrate); then start the server
  again`, and the server closes, exit code 1.
  `psytogen check` compares the schema file with the same shape before anything
  runs: each piece absent or differing is one `table-shape-missing` at
  `backend/prisma/schema.prisma`.

- Modules and tables: every table of the schema belongs to one module, named in
  its `tables` (`backend/src/modules/<Module>/module.ts`): a model no module
  lists is `table-unowned` at the schema file, and a table two modules list is
  refused.
  `psytogen new` wrote `Journal` (`backend/src/modules/Journal/`: the facts
  table, the repository functions a service begins a flow and reads its
  starter by, `registry.ts`, and, from the first flow, what the worker runs
  on) and the provider
  `Offers` (`backend/src/providers/offers/offers.ts`: the offers every surface
  runs its service through, the store every service runs on and the
  registered flows, and `request.ts`, the URL a request names, its headers as
  Fetch's and a Fetch `Response` copied to its reply, below the modules so
  every module and host reaches them).
  The back end is `backend/`, the package `@<name>/backend`: its modules, the
  service layer, sit beside the hosts that offer them, never inside one.
  A module `psytogen new` or a `psytogen add` writes is the project's own from
  then on, to change as it needs: a command recognises its own output on a
  second run and never regenerates a file the project changed.
  The plumbing `new` and the `add` commands write is modules too, owning no
  table, in four layers beside `modules`, each module in a directory of
  `backend/src` named by its layer: below them `providers`, what the modules
  build on (`Env`, the environment; `Csp`, the content-security policy;
  `Database`, the Prisma client;
  `Procedures`, the tRPC builders; with a client or a flow `Pages`, the pages'
  declarations, which the back end's code may import, and with a flow beside
  them `declared.ts`, every declared page at its client's url of its name
  (`urls.ts`), and `navigate.ts`, the tool whose answer the journal's follow
  reads; with an `ssr` client `Purge`; with a command `Command`, a command's
  types), which imports no
  module; at the bottom `paths`, with a client `Paths`, each client's page
  paths (`backend/src/paths/<client>.ts`, the back end's
  `./paths/<client>`), which imports nothing and which every layer and every
  client may import; above them `wiring`, the hosts that offer them and what
  gathers them
  (`Server`, the server's own files in `backend/src/wiring/server/`; `Worker`,
  the worker and, in `registrations.ts`, the one list of the modules'
  registrations, each giving a module's facts, flows and read models, in
  `backend/src/wiring/worker/`; `Trpc`, the composed router; with a client
  `Web`, the web provider; with a tool `Mcp`, the MCP server; with a command
  `CommandRunner`, the command runner), which no module may import;
  above that `api`, the composed router's type alone (`Router`,
  `backend/src/api/router/router.ts`, the back end's `./router`), which with
  `paths` is all the client's layer may import, so a client file importing any
  other file of the server is a `forbidden-import`.
  Each provider and wiring part says what it does in one sentence, Psytogen's,
  drawn on the map's Platform block; one the project adds declares its own
  ([declarations](declarations.md)).
  `unmanaged` lists code the project brings that no module declares.

- The server's security: `backend/src/wiring/server/security.ts`, the project's
  own to change, which `buildApp` (`backend/src/wiring/server/app.ts`) mounts
  first, so every route answers under it; its test, `security.test.ts`, needs
  no database and, alone among the generated tests, writes that file's values
  out itself, where the others read a value from the file that states it: a
  security default changed by accident fails it, and a deliberate change edits
  the test with the file. CORS, through `@fastify/cors` 11.4.2 (in
  `backend/package.json`): a page on another origin may call the server from a
  browser and read its answers only when `corsAllows(origin)` admits that
  origin, one of `ALLOWED` in that file, empty as written, so no other origin is
  allowed until one is listed there, each a whole origin
  (`https://app.example.com`). An allowed origin is answered with `credentials:
  true` (the session cookie), the methods `GET`, `HEAD`, `POST`, `PUT`, `PATCH`
  and `DELETE` (every method a route of the project may use), the request
  headers `content-type` and `authorization` (a JSON body, a bearer token) and
  no `maxAge` (each browser keeps its own): its preflight is answered 204 naming
  it, and an `OPTIONS` from it with no `Access-Control-Request-Method` 400.
  A preflight or a call from any other origin is answered naming no origin, so
  the browser hands its page nothing.
  A request with no `Origin` (a caller that is not a browser: an MCP client,
  `curl`, another server) is answered with no CORS header.
  The plugin answers a preflight in its own hook, before any route runs: a hook
  of the project's own written to do it would make `psytogen check` read every
  route without a hook of its own as access unread.
  Every answer carries the content-security policy `default-src 'self';
  script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline';
  object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors
  'none'`: everything from the server's own origin alone, no `<object>` or
  `<embed>`, no `<base>`, forms posted to the server alone, and no page of any
  origin may frame it.
  The policy is `contentSecurityPolicy()` of `backend/src/providers/csp/csp.ts`,
  the provider `Csp`, which `security.ts` imports for the headers and an `ssr`
  client's web provider for its pages, so neither imports the other; its test,
  `csp.test.ts`, writes the policy out as `security.test.ts` writes the headers.
  `contentSecurityPolicy({ nonce, hashes })` adds `'nonce-<nonce>'` and each
  `'<hash>'` to `script-src` and `style-src`, for a page whose inline scripts
  and styles carry the nonce or are named by their digests (a server-rendered
  client's pages: the nonce for a page no shared cache may keep, the digests
  for one rendered at build or one a shared cache may keep).
  An inline `<script>` or `<style>` element, or a script or stylesheet from
  another origin, is refused until a source admits it, so markup an attacker
  manages to write into a page does not run as the user; a source added to
  `script-src` or `style-src` (another origin, `'unsafe-inline'`) admits it for
  whatever an attacker can write into a page as well.
  `style-src-attr 'unsafe-inline'` admits a `style` attribute (React's
  `style={…}`), which can restyle an element but never run code; deleting that
  line refuses them, and every server-rendered `style={…}` with them.
  Three more headers go beside it: `x-content-type-options: nosniff`, so a
  browser takes a response's type as sent and never runs a text it guessed was a
  script; `referrer-policy: same-origin`, so a link to another site sends it no
  address of this one's pages, which may hold an entity's id; and
  `x-frame-options: DENY`, the frame refusal of a browser that reads no
  `frame-ancestors`.
  A route's own value of any of the four wins over the file's (a server-rendered
  page's policy, naming its nonce or its digests).
  A tRPC answer's own `Vary: trpc-accept, accept` replaces the `Vary: Origin`
  CORS sets: harmless as written, since no tRPC answer carries a cache header; a
  project adding cache headers to a tRPC `GET` answered to more than one origin
  adds `Origin` to its `Vary` there.
  Left out on purpose: `upgrade-insecure-requests` (a browser may upgrade the
  development server's `http://` requests), a report endpoint (the project has
  none) and `Strict-Transport-Security` (it commits a domain to HTTPS; the
  host's TLS front sets it).

- The server's hooks: `backend/src/wiring/server/hooks.ts`,
  `mountHooks(app)`, which `buildApp` mounts after the policies and before
  every route, so a hook or plugin registered there runs on every request;
  `new` writes it empty and no command writes it again, so what the project
  registers there is its own and kept. The map's request stack lists the
  mount and never what it registers ([readers](readers.md)).

- The server's errors: a request that fails on the server is one stderr line,
  written by `buildApp`
  (`backend/src/wiring/server/app.ts`, the project's own to change).
  A tRPC call whose error's status is 500 or more, each call of a batch its own
  and a subscription's stream after it opened too:
  `trpc: <query|mutation|subscription> <path> failed <CODE>: "<error>"`.
  A route that threw and is answered 500 or more:
  `http: <METHOD> <path> failed <status>: "<error>"`, the path without its
  query.
  `<error>` is the error's message, or its name where it has none, then its
  causes' the same way, five deep, the first line alone, at most 300
  characters, written as a JSON string (`errorLine`,
  `backend/src/providers/procedures/trpc.ts`, which the MCP server's line
  shares); no input, body, query, header or stack is written.
  An error answered below 500 (an unknown procedure or route) and a service's
  refusal, whatever its status (`RefusalError`), write nothing.
  A tool's call over `/mcp` whose procedure fails with a status of 500 or
  more, as tRPC states it:
  `mcp: tool <name> (<query|mutation> <path>) failed <CODE>: "<error>"`,
  written by the MCP server (`mcpErrorLine`,
  `backend/src/wiring/mcp/mcp.ts`).
  The lines are the same in production.
  Under every `NODE_ENV` but `development` (the environment, below) an error
  answered 500 or more is answered without its message, which may name a file,
  a query or a host: a route's
  answer keeps Fastify's shape with the status, its name and an empty
  `message` (`hidden`, `backend/src/wiring/server/app.ts`), a tRPC call's keeps
  its shape with an empty `message` (`answered`,
  `backend/src/providers/procedures/trpc.ts`), but for a service's refusal
  (`RefusalError`), whose words are kept whatever its code, and a tool's failed
  call, answered inside a 200 and marked `isError`, holds the message
  `answered` gives for the
  same error, so none of one answered 500 or more;
  an error answered below 500, and every error under `NODE_ENV=development`,
  keeps its message. Both functions are the project's own to change, and the
  two cases of `backend/src/wiring/server/app.test.ts` that hold them expect
  what each function gives, whatever it gives; a third holds the rule itself,
  a 500's message kept under `development` alone and under `test` or a
  misspelt `NODE_ENV` never.

- The environment: one rule, in `backend/src/providers/env/env.ts`,
  its values config (the mapping options of `psytogen.ts` keep settings).
  `environment()` reads `NODE_ENV` as one of three: `development` or `test`
  only when it names one exactly, and `production` for anything else, unset,
  empty, `staging` or misspelt among them.
  `NODE_ENV` is the shell's alone: `loadEnv()` never takes it from `.env`.
  `loadEnv()` sets a key the environment holds no value for, empty or only
  spaces none.
  Each value the hosts read is one exported `Config` of Effect's named as its
  variable, `DATABASE_URL` (`Config.Redacted`: it prints `<redacted>` and is
  unwrapped only where `pg` or Prisma is handed it and where the migration
  check names its database, host and port),
  `PORT` (`Config.Port`: an integer from 1 to 65535, 3000 unless set), `HOST`
  (`127.0.0.1` unless set, and for `localhost`) and `TRUST_PROXY`, and with
  auth `BETTER_AUTH_SECRET`
  (`Redacted`, an `Option`: none under `development` when unset or empty),
  `BETTER_AUTH_URL`, `BETTER_AUTH_TRUSTED_ORIGINS` and each client's
  `<NAME>_PORT` (`Config.Port`, as `PORT`), and, once written, `SITE_ORIGIN`
  (`add seo`, `BETTER_AUTH_URL`'s form), `WORKER` (`add flow`,
  `server-<pid>` unless set), each model provider's key and each gateway's
  secret
  (`add gateway`: a webhook's, an MCP server's URL and token), read with
  `readConfig(<value>)` through `@psytogen/flow`'s
  `environmentConfigProvider` (a value empty or of spaces is none).
  The map draws each of that file's values, its secrecy and who reads it.
  `secret` is `Config.Redacted`; anything else is `plain`. An export in
  another form is one line, `a config value is exported as export const
  <NAME> = Config.<Kind>("<NAME>"): <line>`, the name in either quote. Any
  other read is one line a file, `config is read with readConfig(<export>), an
  export of the Env provider's env.ts: <line>`: `process.env`,
  `import.meta.env`, a value `Config` from `effect`, a namespace or default
  import of that file, or an `@ai-sdk/*` provider that would read its key from
  the environment itself: any import but its `create…` (`google`, ready-made),
  and any use of that but a call whose object names `apiKey`. Neither a test nor
  a client's file is read: a
  client reads Vite's `import.meta.env` and imports `api` and `paths`
  alone, so a `process.env` there is not read either. With no such file,
  nothing is drawn.
  A variable unset, empty or whitespace has no value, and
  takes its development value under `development` alone (`inDevelopment`):
  `DATABASE_URL` the compose database, and with auth the rest of
  [its auth](project-auth.md)'s; under `test` and `production` a process
  refuses to start without it, in one line naming every unset value that has
  a development value (`inDevelopment` notes each), in the order `env.ts`
  exports them, then the value read where it has none, and under `test` the
  value read alone: `<NAMES> are not set. Set each in .env (.env.example
  names each). To run on development values instead, set
  NODE_ENV=development in the shell, as pnpm dev does; .env does not set
  it.`, `is` and `it` for one name; the last sentence only where every name
  has a development value, and never under `test`, which Vitest's config
  sets whatever the shell says; never a value.
  A value set but not of its kind is refused alike, `<NAME> is set but not
  read: <what was expected>; next: correct it (.env.example names each)`,
  never quoting it: an integer outside 1 to 65535 in `PORT` or a
  `<NAME>_PORT` reads `Expected a value between 1 and 65535`.
  The models ask the same function ([its agent types](project-agent-types.md)).
  What sets it: the server's `dev` script `NODE_ENV=development` (so `pnpm
  dev` and compose's `app`), as do `db:migrate` and, with auth,
  `auth:generate`, which only development runs; its `start` script
  `NODE_ENV=production`; each Vitest config (unit, integrated, evals) `test`,
  whatever the shell exports, through `backend/test/environment.ts`, which
  with auth also gives the run a sign-in secret of its own and an address.
  Nothing else sets it: `pnpm command`, `db:deploy`,
  `prisma generate` at install and compose's `setup` run as the shell
  says, so a host's, unset or misspelt, is `production`.
  The server alone refuses at its start, before it reads `.env`, a `NODE_ENV`
  its shell does not name exactly `development`, `test` or `production`, unset
  included (`requireEnvironment()`): `NODE_ENV is <it>: a server starts only
  under NODE_ENV=development, test or production, named exactly by its shell
  and never by .env, …`, exit 1, since React's server renderer and other
  libraries read it as they are imported and load their development builds
  under anything but `production`.
  The server's start checks and the command runner's refuse in one line on
  stderr, exit 1, never a stack (`checkStart`), the first unset value read
  naming with it every other unset one that has a development value.
  `requireAddress` of `DATABASE_URL`, read once, and, with
  auth, `requireAuthConfig()` stand above `// psytogen:start`, and
  refuse an address the journal's store refuses (no URL, an `@` after its
  host, a password or a key the store does not read in its query): `database:
  DATABASE_URL is refused: <the store's reason>`, naming nothing of it
  (`requireAddress`), with auth before its migration check.
  `prisma.config.ts` and the integrated setup call `requireAddress` too, so
  `db:deploy` and the integrated run refuse a refused address before they
  connect. What each needs set outside development: the server `DATABASE_URL`
  (with auth, [its auth](project-auth.md)'s two), every one unset named as
  the first is read, before it is built; the command runner `DATABASE_URL`
  at its start, the runner's store connecting only when a command touches it;
  the integrated tests `DATABASE_URL`, from the shell or `.env`; `prisma
  generate` nothing (`prisma.config.ts` hands Prisma none when
  `DATABASE_URL` is unset outside development), a migrate command
  `DATABASE_URL`.
  A client's build is Vite's `production` mode whatever `NODE_ENV` says.

- `pnpm dev` — every package's `dev` at once
  (`pnpm -r --parallel --if-present dev`): the server's, under
  `NODE_ENV=development`, the one place a development value is taken (the
  development model among them, with no key), and each client's that has its
  own.
  `pnpm build` — every package's `build` (`pnpm -r --if-present build`): each
  client's.
  `pnpm start` — the server for a host, `NODE_ENV=production`
  (`pnpm --filter @<name>/backend start`), serving each client's build under its
  base;
  as under any `NODE_ENV` but `development`, it refuses to start without
  `DATABASE_URL`, never falling back to the compose database, and, once an agent
  type or a corpus wrote the project's models, without the key of each provider
  a model or the embedder is bound to (`GOOGLE_GENERATIVE_AI_API_KEY` as
  written), never falling back to the development model
  ([a project's agent types](project-agent-types.md)); it listens on `PORT` and
  `HOST` (3000 on `127.0.0.1` unless set);
  behind a proxy, `TRUST_PROXY` makes the forwarded address, host and scheme the
  visitor's; without it every visitor has the proxy's address, and a count
  kept by address (the journal's `ADDRESS_STARTS` and `ADDRESS_SIGNALS`, of a
  caller who is not signed in) holds them all to one allowance.
  A request whose target is a whole URL (`GET http://host/path`, the form a
  proxy is sent) is routed, and read by every handler, at its path and query
  alone (`originForm`, `backend/src/wiring/server/app.ts`, the server's
  `rewriteUrl`), so no host a target names reaches a page or the sign-in
  library; the host each reads is the `Host` header's, or the trusted proxy's.
  A handler passing the request on (the sign-in library's mount, the MCP
  endpoint, an `ssr` client's pages) builds its URL with `requestUrl`
  (`backend/src/providers/offers/request.ts`); a `Host` that is not a host
  alone (a space, a path, a user, a port out of range), or under
  `TRUST_PROXY` a forwarded scheme that is not `http` or `https`, is answered
  400 with one line, `NO_URL`, and the handler does not run.
  `.env.example` names each.

- `pnpm test:integrated` — the tests under `**/test/integrated/`, each run on a
  database of its own (`backend/test/database.ts` creates it, named
  `<PREFIX>_<the server's UTC time, YYYYMMDDHHMMSS>_<16 hex>`, `PREFIX` the
  project's own, `test_` and the compose database's name, and drops it after;
  before any file, the global setup `backend/test/setup.ts` drops, of the
  project's own test databases no session holds, each whose name's time is 30
  minutes or more behind the server's clock: a younger one may be another
  run's on that server and is never touched, nor is another project's, nor any
  other name).
  It fails without the database;
  it never skips.

- `pnpm psytogen check` — the map: the declaration in `backend/psytogen.ts` read
  back and compared with the code: code with no declaration is a deviation, and
  so is a declared surface, flow or page the reader did not find
  (`surface-not-found`, `flow-not-found`, `page-not-found`);
  a reader that finds no `backend/src` is an error, exit 2, never a clean pass.
  Its defaults live in the `settings` export there.
  Its first line names the reader that ran (`reader: fastify-trpc`);
  a `settings` stating no `reader` is refused, exit 2, since the server depends
  on `fastify`.
  Code the reader passes over where it looks (a route on a value it cannot
  follow to Fastify, a router it cannot follow to tRPC, a statement under a tag
  it cannot read) is a line of unread text. Where it does not look, nothing says
  so. A write made on the database client itself is not read: the file that
  takes the client is named instead, under `files taking the database client`,
  0 in a project as generated ([readers](readers.md), *Files taking the
  database client*).
  `check`, `map` and `diff`, and every command that maps the project (`view`,
  `versions`, `resume`, `migrate`, `eval`), import the project's declaration
  files and so run its code, as `backfill` does its modules': do not run them on
  an untrusted branch outside a sandbox.

## Where things live

Where `psytogen new` and each `add` write a project's files: a place a line,
under the place it sits in, then what it holds. `<x>` stands for a name, one
segment holding no `.`; a directory marked `*` also holds the project's own
files beside those named; a test sits beside the file it tests, and so does the
history a migration's test reads.

```text
<project>/*                                     workspace, CLAUDE.md, compose
├── vendor/psytogen/*                           Psytogen's packages, as tarballs
├── docs/*                                      the way of working
│   └── <part>/*                                its briefs, arcs, specs, guides
├── backend/*                                   the back end: package, config
│   ├── psytogen.ts                             the project's declaration
│   ├── prisma/schema.prisma                    the database's schema
│   ├── prisma/migrations/*                     the migrations and their lock
│   │   └── <migration>/migration.sql           a migration, by stamp and name
│   ├── test/*                                  the integrated tests' support
│   │   ├── integrated/*                        the integrated tests
│   │   └── live/*                              the live contract tests
│   └── src/                                    the source root
│       ├── modules/                            the modules layer
│       │   ├── <Module>/*                      a module (add module)
│       │   │   ├── module.ts                   its declaration
│       │   │   ├── entities.ts                 its entities
│       │   │   ├── surfaces.ts                 its surfaces
│       │   │   ├── flows.ts                    its flows' declarations
│       │   │   ├── readModels.ts               its read models' declarations
│       │   │   ├── evals.ts                    its evals' declarations
│       │   │   ├── facts.ts                    its facts
│       │   │   ├── state.ts                    its state, from its facts
│       │   │   ├── decide.ts                   its decisions
│       │   │   ├── rule.ts                     its rules: who may
│       │   │   ├── router.ts                   its tRPC router
│       │   │   ├── routes.ts                   its HTTP routes
│       │   │   ├── repository.ts               its reads and writes
│       │   │   ├── services/<name>.ts          a service
│       │   │   ├── gateways/<name>.ts          a gateway, reaching outside
│       │   │   ├── ports/<name>.ts             a port
│       │   │   ├── adapters/<port>/<name>/*    an adapter of a port
│       │   │   │   └── index.ts                the adapter
│       │   │   ├── templates/<name>/<name>.ts  a template and its slots
│       │   │   ├── policies/<name>/<n>.md      a policy's text at a version
│       │   │   ├── registration.ts             its flows, read models and facts
│       │   │   ├── flows/<name>.ts             a flow
│       │   │   ├── flows/<name>.tools.ts       an agent's tools
│       │   │   ├── flows/<name>.from-<v>.ts    a flow's migration
│       │   │   ├── flows/biome.json            the lint rules flow code keeps
│       │   │   ├── evals/<flow>/*              an eval's cases and result
│       │   │   │   └── <flow>.eval.ts          the eval
│       │   │   ├── readModels/<name>.ts        a read model's projection
│       │   │   ├── tables/<name>.ts            a table of rows, no history
│       │   │   ├── commands/index.ts           its commands' registry
│       │   │   └── commands/<name>.ts          a command (add surface)
│       │   ├── Auth/handler.ts                 the sign-in library's mount
│       │   ├── Auth/hooks.ts                   requireSession, a route's hook
│       │   ├── Erasure/holdings.ts             what is held of a person
│       │   ├── Erasure/retentions.ts           how long each kind is kept
│       │   └── Journal/limits.ts               the project's and flows' caps
│       ├── providers/                          the providers layer
│       │   ├── <provider>/*                    a provider modules build on
│       │   ├── procedures/trpc.ts              tRPC and its procedures
│       │   ├── procedures/roles.ts             the roles
│       │   ├── pages/pages.ts                  every client's pages, declared
│       │   ├── env/env.ts                      the environment
│       │   ├── offers/offers.ts                how a surface runs its service
│       │   ├── models/names.ts                 the models' names
│       │   ├── models/models.ts                the models
│       │   ├── models/keys.ts                  the models' keys
│       │   ├── models/rates.ts                 a bound model's rate
│       │   ├── models/ports/<port>.ts          a port of the models
│       │   ├── models/adapters/<port>/*        its providers' adapters
│       │   │   └── <name>/index.ts             an adapter of the port
│       │   └── models/gateways/embed.ts        the project's one embedder
│       ├── paths/                              the paths layer
│       │   ├── module.ts                       its declaration
│       │   └── <client>.ts                     a client's page paths
│       ├── wiring/                             the wiring layer
│       │   ├── <host>/*                        a host: server, worker, …
│       │   ├── worker/registrations.ts         the modules' registrations
│       │   ├── trpc/appRouter.ts               the composed tRPC router
│       │   ├── server/app.ts                   the server, buildApp
│       │   ├── server/hooks.ts                 the project's hooks, mountHooks
│       │   ├── server/index.ts                 the server's start
│       │   ├── server/telemetry.ts             what is measured, mountTelemetry
│       │   ├── mcp/mcp.ts                      the MCP endpoint
│       │   ├── mcp/tools.ts                    the MCP tools
│       │   └── clients/                        the clients' web providers
│       │       └── <client>/*                  a client's web provider
│       │           └── web.ts                  its base, served
│       └── api/router/*                        the api layer: the router's type
└── clients/                                    the clients
    └── <client>/*                              a client: its package, build
        ├── react-router.config.ts              an ssr client's prerender list
        ├── public/*                            its files served as they are
        └── src/*                               its source root
            ├── trpc.ts                         the tRPC client
            ├── context.ts                      an ssr client's server caller
            ├── auth.ts                         the sign-in library's client
            ├── routes.ts                       an ssr client's routes
            ├── pages/<Page>Page.tsx            a page
            ├── pages/<Page>Page.server.ts      an ssr page's server loader
            ├── components/*                    its components
            └── seo/*                           its site map, robots and feed
```

`check` reports a service, gateway, port or adapter sighted outside its row
here, under its module's declared `path`, as `out-of-place`
([declarations](declarations.md)); no opt-out excuses one, and a file the
declaration's `unmanaged` lists is not compared.
