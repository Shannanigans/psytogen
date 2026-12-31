# Scripts

Each script's bullet; `CLAUDE.md` keeps a short line for each.

- `pnpm typecheck` — `node scripts/typecheck.mjs`: `tsc -b` over the workspace,
  given the arguments `pnpm typecheck` is (root `tsconfig.json` references each
  package, the observatory's two (`packages/observatory/tsconfig.model.json`
  its model entry, `@psytogen/observatory/model`, with no DOM and no JSX, and
  its `tsconfig.json` the React components, `react-jsx` with the DOM library),
  and five test projects, which check without emitting
  them the files the packages' builds leave out:
  `packages/observatory/tsconfig.test.json` the map model's test, with Vite's
  client types for the fixtures it globs,
  `packages/flow/tsconfig.test.json` the flow package's `src` tests, typetests
  and guarantees and its `test/` (the integrated tests, the eval, `database.ts`,
  `setup.ts` and the TypeScript fixtures), `packages/cli/tsconfig.test.json` the
  CLI's `test/` (its integrated and generated tests),
  `packages/model/tsconfig.test.json` the model's `test/` (the live contract,
  checked though only `pnpm test:live` runs it) and
  `packages/runtime/tsconfig.test.json` the run time's `src` tests and its
  `test/`); its failure is the script's exit code, nothing built after it.
  Under `--watch` `tsc -b` never returns, so nothing after it runs.
  Then each output of `tsc -b` under the `dist` of a directory of `packages/`
  holding a `package.json`, a `.js` or `.d.ts` or a map of either, is deleted
  when its source, the `.ts` or `.tsx` at the same path under the package's
  `src`, is gone, printing nothing; the observatory's `dist/page/` and
  `dist/one-file/`, Vite's, are left to it. `tsc -b` deletes no output of a
  source since deleted or renamed, and `node scripts/pack.mjs` run alone, as
  the tests that pack a release run it, would pack it.
  Then Vite builds the observatory's page, `packages/observatory/vite.config.ts`
  from its `index.html`, into `packages/observatory/dist/page/` (`PAGE`, which
  the script reads from the built `frame.js`, as `psytogen view` serves it):
  `index.html`
  and its files under `_assets/` (`ASSETS`, stated in `src/frame.ts` and
  exported by the model entry); then, in the mode `written`, from its
  `written.html` into `packages/observatory/dist/one-file/` (`WRITTEN_PAGE`,
  read from the built `written.js`), the page `map` and `diff` write as one
  file: `written.html`, `written.js` and `written.css`. In each, the entry
  script opens with the name, version and licence of every package bundled into
  the page, as Vite's `build.license` reads them, Vite's own few lines that
  load a script aside. It prints only Vite's warnings; a build that fails
  prints `the page was not built:` and Vite's message, exit 1.
  The page is built only when its inputs (the package's `index.html` and
  `written.html`, `package.json`, two `tsconfig` files and `vite.config.ts`,
  every file under
  its `src` but the tests and those only Node reads, `NODE_ONLY`: `model.ts`,
  `map.ts`, `layout.ts`, `route.ts`, `layout-problems.ts`, `reads.ts` and
  `module.ts`, the mapper's built `dist`, the engine's built `separators.js`,
  the root's `tsconfig.base.json` and `pnpm-lock.yaml`, and the script) or its
  built files differ from those its
  last build recorded, a SHA-256 of each, in
  `packages/observatory/node_modules/.cache/page.json`, a record it cannot
  read counting as none. Under `--verbose` it
  then prints `the page packages/observatory/dist/page is up to date`, or
  `building the page packages/observatory/dist/page:` and why (`it was never
  built here`, `its inputs changed`, `its files changed`).

- `pnpm test:integrated` — `vitest run --config vitest.integrated.config.ts`
  over `packages/*/test/integrated/**/*.test.ts`, the generated project's form:
  it needs compose's `db` and `pgvector` (`docker compose up -d --wait db
  pgvector` at the root;
  `compose.yaml` is the generated project's template rendered for the database
  `postgres` on host port 5432, its `db` and `jaeger` services and its `db`
  volume alone, and two services of its own, `pgvector` and `storage`, which
  `pnpm test:generated` uses, `pgvector` also the runtime's `retrieval.test.ts`
  here (`GENERATED_DATABASE_URL`, else port 5433), each published to this
  machine alone: the
  root has no `pnpm dev` or `pnpm start` for the template's head, its
  `setup`, `app` and `production` services and their volumes to run; and
  `.env.example` three lines
  of its own, the compose database's `DATABASE_URL` under its comment, rendered
  the same), loads a root `.env` when there is one (a variable the
  shell sets wins), and each test creates a database of its own on that server,
  named `test_<the server's UTC time, YYYYMMDDHHMMSS>_<16 hex>`, and drops it
  after (`packages/flow/test/database.ts`);
  before any file, its global setup (`packages/flow/test/setup.ts`) drops, of
  the databases no session holds, each whose name's time is 30 minutes or more
  behind the server's clock and each named `test_<32 hex>`: a younger one may
  be another run's on that server and is never touched, nor is any other name.
  Without the database it fails; then a second global setup
  (`packages/cli/test/integrated/setup.ts`) asks for `pgvector` as
  `pnpm test:generated` does, and without it fails the run in one line naming
  it; it never skips. One test, `view-running.test.ts`' Instances in Chrome,
  drives a headless Chrome found as `pnpm gates` finds it (`chromeFound`,
  `chrome.support.ts`): `PSYTOGEN_CHROME`, else the first of the places and
  names below; with none it fails, saying where it looked.
  Its workers run `@psytogen/flow`'s built `dist/`, and `diff-self.test.ts` the
  CLI's built binary, with git and no database, on a copy of the working tree's
  files (`git ls-files -co --exclude-standard`) committed into a scratch
  repository,
  `diff HEAD HEAD` and `diff HEAD :worktree` exit 0 with no difference, and on
  scratch repositories a `diff` sent a signal, nothing of this repository
  written, so run `pnpm typecheck` first.
  `pnpm check` does not run it.

- `pnpm test:generated` — `vitest run --config vitest.generated.config.ts` over
  `packages/cli/test/generated/**/*.test.ts`: the projects every `add` writes,
  each passing its own gates.
  Before any file, its global setup (`packages/cli/test/generated/setup.ts`)
  asks the server `GENERATED_DATABASE_URL` names, else compose.yaml's `pgvector`
  service at `postgres://postgres:postgres@localhost:5433/postgres`, for the
  `vector` extension; a server it cannot reach, or one that offers none, ends
  the run there, exit 1, on one line naming the service: never a skip; so does
  an object store it cannot reach, `GENERATED_S3_ENDPOINT`, else compose.yaml's
  `storage` at `http://127.0.0.1:3910`, where each project's own integrated
  run keeps files, with the development key. Then it
  drops on that server the test databases an earlier run left, by the
  integrated run's rule (`dropIdleDatabases`, `packages/flow/test/setup.ts`).
  `generated.test.ts` first holds the recipe the projects are grown by
  (`packages/cli/test/recipe.ts`) to the command line's registry: every `add`
  is run, every option its record takes is given, and every value of
  `add surface`'s `--binding`, `--kind` and `--method`, `add client`'s
  `--kind`, `add read-model`'s `--kept` and `add page`'s `--render`, as the
  generator and the mapper list them, is given, each on some kind's line, or
  it fails naming what is left out. It packs a release of this build
  (`packages/cli/test/release.ts`, as each integrated test that runs `new`
  packs its own), writes with it by the recipe a `spa` project
  (`new --client web --kind spa --base /`), an `ssr` project (`new`, then
  `add client web --kind ssr --base /` and a second client,
  `add client admin --kind spa --base /admin`, with a page of its own) and a
  project with `--no-auth` (`new --no-auth`, then `add client web --kind spa
  --base /`) with every `add` it takes. Before the `spa` and `ssr` projects are
  installed, each one's recipe (`psytogen-recipe.txt`) is replayed in an empty
  directory as `psytogen drift` replays it, `new` given the release and
  `--dir .`, and must
  write the same tree, byte for byte but each migration's directory name, its
  recipe among them; every line names the release, and none a path of this
  machine. It installs
  each with `pnpm install --prefer-offline` from the release's tarballs and the
  machine's pnpm store (no `package.json` of it, nor its lockfile, then
  naming `link:` but its client's own server, or a path of this machine), whose
  `postinstall`
  generates Prisma's client (the schema engine fetched into `~/.cache/prisma`
  once per machine and version), and runs its typecheck, unit tests, lint
  (`pnpm lint`, the project's `biome check . --error-on-warnings`, so a
  warning a template writes exits 1)
  and `psytogen check`, asserting each exit 0 and every line the check prints
  at the margin; with auth,
  before them `auth:generate`, which must leave the schema byte-equal (`auth:
  the schema is up to date`), and Prisma's `migrate diff --from-schema` of
  the schema's head (its text through `// psytogen:models`) `--to-schema` the
  schema `--script`, which must equal `00000000000001_auth`'s SQL (trailing
  blank lines aside), so a bump of better-auth or Prisma that moves either fails
  it.
  Then each project's own `pnpm test:integrated`, every file it holds passed and
  none skipped, on a database the test creates on that server for the run
  (`withTestDatabase`, `packages/flow/test/database.ts`, its name
  `test_<the server's UTC time, YYYYMMDDHHMMSS>_<16 hex>`) and drops after; and,
  on the `spa` project, under each of the corpus's read forms but `owner`, the
  one the recipe writes (`anyone`, `signed-in`, `agents`, `role:staff`, its
  `rule.ts` rewritten by the generator's `corpusRule` and `STAFF` named in its
  `roles.ts`, then both restored), the corpus's four readers' unit files in
  memory and its Postgres
  readers' test, `Document.reads.test.ts`, on a database of its own the same
  way.
  No other command it runs is given `DATABASE_URL`, so nothing reaches the `db`
  service; on that server each project's own global setup drops only that
  project's test databases an earlier run left.
  Run `pnpm typecheck` first. A gate of the Gates table that `pnpm check` does
  not run; `pnpm gates`, and so the workflow, does.

- `pnpm test:live` — `vitest run --config vitest.live.config.ts` over
  `packages/*/test/live/**/*.test.ts`: the model contract against Google's API
  (`google.test.ts`) and xAI's (`xai.test.ts`), each adapter's default model
  through `@psytogen/model`, and the embedding contract, `gemini-embedding-2`
  through `googleEmbedding` at 768 dimensions, each answer of values counted
  above zero (`packages/model/test/live/embedding.test.ts`).
  It needs `GOOGLE_GENERATIVE_AI_API_KEY` and `XAI_API_KEY` in the shell,
  exported for that one command and never written to a file;
  its config loads no `.env`. To run one provider's alone, name its file:
  `pnpm test:live xai`.
  Without its key a file fails with `pnpm test:live needs <NAME> in the shell;
  it is not set, so the live contract was not run`, reported not run, never
  skipped.
  Run `pnpm typecheck` first.
  It is not a gate and `pnpm check` does not run it.
  A generated project's own, `pnpm --filter ./backend test:live`, holds that
  project's bindings ([a project's agent types](project-agent-types.md)).

- `pnpm evals [<name>]` — `vitest run --config vitest.evals.config.ts` over
  `packages/*/test/evals/**/*.eval.ts`: each eval replays a flow's recorded
  history (each case's `cases/<case>.history.json` beside it: the flow's
  facts and those of each
  entity a step wrote, its `step_completed.entities`, or named as read, its
  answer's `reads`, recorded as `step_completed.reads` and absent when none;
  the run forward reads another entity's facts only as they stood at the cut, so
  an edit made after the cut is not reproduced), cut at each of its named points
  (`after` a step or wait, optionally `until` a later one) and run forward under
  each of its named changes (`none` the flow as recorded;
  a change builds the changed flow or gives `{ flow, cut }`, and the fork's
  first fact records the changed flow's version and listing and the change's
  `cut` when given, else the recorded one, so the run forward runs at the
  change's version, whatever version the history recorded, and its asks list
  and narrow by them;
  a change that no longer offers a tool a choice recorded before the cut names
  dies `DefinitionDiffers`, a case that did not finish;
  a history recorded across a crash, a failed run or a worker's retry delay
  compares as one recorded without), each verdict by its `pass` rule, and
  compares each case with the committed result beside it (`<name>.json`, one
  entry per point and change, for version control): a verdict that differs from
  the committed one fails the case, its line naming the `psytogen eval …
  --accept` that takes it in a project, and with none committed the verdict
  must be `pass`.
  Each case writes a run file under `.psytogen/evals/`, which `.gitignore`
  ignores, and never the result;
  the first run records a history that is absent.
  A name runs only the files whose path holds it.
  By hand, run only when asked; not in the Gates table: `pnpm check` does not
  run it, and `test:unit` and `test:integrated` exclude `evals/`. `pnpm gates`,
  and so the workflow, runs it and never accepts.
  It needs no `pnpm typecheck` (Vitest reads the sources).
  Psytogen's one eval, `refund` in `packages/flow/test/evals/`, replays the
  engine's fixture flow of that name; it lies outside every module, so
  `psytogen eval` ([eval](../commands/eval.md)) does not find it and the map
  does not draw it: `PSYTOGEN_EVAL_ACCEPT=1 pnpm evals refund` writes its cases
  into the committed result, to review and commit like a migration.
  CI runs `pnpm evals` and never accepts.

- `pnpm parity` — `vitest run --config vitest.parity.config.ts` over
  `packages/*/src/**/guarantees/**/*.parity.ts`: the guarantees Temporal, the
  runtimes' leader, documents, each a case named by its code and the leader's
  sentence and run on the memory store (no database, no `.env`, no key).
  Each case's verdict, `PASS`, `PART` (held only by a convention or with a named
  loss, its reason given) or `FAIL`, is computed from what its run observed and
  compared with the committed result beside it (`guarantees.json`: one entry per
  case in the file's order, its `code`, its `verdict` and a PART's `reason`,
  read at collection, where an entry missing, added or out of order fails the
  file): a verdict or reason that differs fails the case, naming its entry.
  A change that moves a verdict rewrites its case and its entry by hand, the
  diff reviewed like an eval's accept.
  Not in the Gates table: `pnpm check` does not run it, and `test:unit`,
  `test:integrated` and `pnpm evals` never collect it. `pnpm gates`, and so
  the workflow, runs it.
  It needs no `pnpm typecheck` (Vitest reads the sources).

- `node packages/flow/test/bench/sweep.mjs <waiting> <facts> [<ended>]` — the
  worker's sweep and a signal's latency, measured by hand on the compose
  database, or the server `DATABASE_URL` names, after `pnpm typecheck`, since it
  runs the built `dist/`; not a gate, and no script of `package.json` runs it.
  On a database of its own, dropped after (`packages/flow/test/database.ts`), it
  seeds `<waiting>` open flows of `<facts>` facts each (an even number of at
  least 2: `flow_started`, a step started and completed for each pair, then an
  open signal wait) and `<ended>` completed ones (0 when not given) of as many
  facts, the last `flow_completed`, appended through the store fifty at a time,
  and runs one worker over them at the default interval on a store wrapped to
  count and time each statement the worker issues: each call of the store's
  client (its read of the due rows), the store's clock, and each `load` and
  `highest`.
  It prints the first sweep after the start, its time and statements (no bound:
  it may read every flow); nine steady sweeps after it, each one's time,
  statements and loads; the queries run in ten seconds while one new entity's
  first fact is written every 20 ms beside the waiting flows, and their mean
  time (no bound; about one a gathering of the wakes); and twenty signals sent
  one at a time, each to a flow of its own, each timed from its
  `message_received` to its flow's `flow_completed` on the database's clock, the
  pauses between them spread over the default interval.
  It exits 1 when a bound is missed: the median steady sweep at most 150 ms, and
  each signal under 200 ms; the third, the median steady sweep at `2000 200` at
  most one and a half times the one at `2000 20`, is read across the two runs.
  A sweep is a run of statements holding a query, each begun within 10 ms of
  the end of those before it, with the runs holding none after it, its time
  from the first one's start to the last one's end.
  Its figures are one machine's.

- `node packages/flow/test/bench/instances.mjs <instances> <facts> [<failed>
  [<open> [<completed> [<closed>]]]]` — the engine's reads of its instances'
  rows and the cost of an append, measured by hand on the compose database, or
  the server `DATABASE_URL` names, after `pnpm typecheck`, since it runs the
  built `dist/`; not a gate, and no script of `package.json` runs it.
  On a database of its own, dropped after (`packages/flow/test/database.ts`), it
  appends `<instances>` journals of `<facts>` facts each (an even number of at
  least 6) through the store, fifty an append: one in twenty open, of five of
  them two at a signal wait, one held, one failing and one at a timer, one in a
  hundred failed, the rest completed, each started by one of a tenth as many
  users, every hundredth inbox holding a signal; then `<failed>` failed,
  `<open>` open, `<completed>` completed and `<closed>` closed ones more (0 when
  not given), each its start and its end alone, the open ones in six courses,
  two at a signal wait with no due, one at a timer due within a day, one running
  a step, one failing and one held, three in ten of these more of a second flow
  and one in a thousand of a third; then moves each
  start back to an instant of the last 30 days, in its facts and its row, and
  compacts both tables. A failure keeps the time it was written, the fifty of
  an append sharing one.
  It prints the rows by state, then each read the engine makes of the rows
  (`dueFlows`, `startedInTheLastDay`, `instancesOf`, a person's newest twenty
  starts and the page after its fifth, `flowCounts`' first page to 1,000, its
  counts printed,
  `statePage` of the open rows, after its fiftieth and after the last held row,
  of the held, waiting and running rows, of each flow's open rows and of a
  flow's waiting rows after its fiftieth, `endedPage` of every ended state and
  of each, and the page after its fiftieth, `endedCount` of each to 1,000,
  `comingUp`, `dueCounts` in ten spans from now to a day and on, each to
  500, a tenth of `DUE_COUNT_MOST`, `latestFacts` and
  `latestOfKind`'s newest twenty messages, each after a cursor too), its
  statement captured as the engine issues it, each timed by
  `EXPLAIN (ANALYZE, BUFFERS)` three times, as issued and prepared with its plan
  generic (`plan_cache_mode` `force_generic_plan`), as the engine's prepared
  statement may be once cached, `statePage`, `comingUp` and `dueCounts` issued
  unprepared: its median, rows, the plan's top node, what it scans with each
  scan's rows
  and those its filter removed, its buffers and any time compiling it (JIT);
  then an append's time over 2,000 appends of one fact, each fenced at an open
  flow's head or a signal on its inbox, one at a time and eight at once on flows
  of their own: the median and the 95th percentile, and the appends a second;
  then a failing transition's, a `flow_failed` at the head of each of up to 500
  of those flows, one at a time, and a completing transition's, a
  `flow_completed` at the head of each of up to 500 of the open ones more
  waiting on a signal: the median and the 95th percentile.
  It bounds nothing; its figures are one machine's.

- `node packages/flow/test/bench/delivery.mjs <phase>` — a delivery to an
  outside party, measured by hand as the two above are, on a database of its own
  through a stub gateway: `latency`, from a message's commit to the gateway's
  call; `history`, one party of 10,000 messages, and its outbox read; `parties`,
  a message to each of 10,000 parties, the send's commit early and late; `fail`,
  a gateway that fails three times and then accepts; `kill`, 20 messages, the
  worker killed as it delivers the seventh and a second one begun; `two`, 300
  messages and two workers. Each line it prints begins with its phase. The last
  two count the gateway's calls, those made again, and the messages recorded
  delivered more than once. It bounds nothing; its figures are one machine's.

- `node packages/flow/test/bench/resume.mjs <agents> [<messages>]` — the price
  of resuming at once every agent held for its budget, measured by hand as those
  above are: 10, then 100, then `<agents>` agents are each sent a `retry`, then
  run once, eight at a time, and it prints for each number the wall time of the
  sends and of the runs, each agent's share and the facts written; then, on one
  agent's inbox holding `<messages>` messages (10,000 when not given) from a
  hundred senders, the median and the 95th percentile of 500 appends counted a
  sender a day and of 500 not counted, and the count's plan, then its plan once
  the messages it began with are two days old.
  It bounds nothing; its figures are one machine's.

- `pnpm gates` — `sh scripts/gates.sh`: every gate, then the parity cases and
  the evals, in order, as a developer runs them before a push and as the
  workflow `.github/workflows/gates.yml` runs them when it is started by hand.
  From the repository root, wherever it is started, it runs
  `pnpm install --frozen-lockfile`, `pnpm check`, `pnpm test:integrated`,
  `pnpm test:generated`, `pnpm parity` and `pnpm evals`, each after a line
  `gates: <command>`, none of
  their output piped or captured, so each prints its own pass lines and counts
  and its own exit code is the one read.
  The first that fails stops it: `gates: failed at <command> (exit <n>)` on
  stderr, that exit code, nothing after it run.
  After the sixth it prints `gates: passed · 6 commands`, exit 0.
  It starts no database: compose.yaml's `db`, `pgvector` and `storage` must be
  up (`docker compose up -d --wait db pgvector storage`), or the servers
  `DATABASE_URL`, `GENERATED_DATABASE_URL` and `GENERATED_S3_ENDPOINT` name,
  else the integrated run fails with
  `ECONNREFUSED` for `db`, and it and `pnpm test:generated` each name the
  other service it cannot reach.
  It never passes `--accept` and never runs `pnpm test:live`, which needs a key.
  Once `pnpm evals` passes it removes the run files under `.psytogen/evals/`
  written since it started that command: each regular `*.json` file there
  newer than a file `mktemp` made then, removed on every exit; never a
  directory, no link followed, nothing where `.psytogen` or `.psytogen/evals` is
  a link; every older one kept; a failing `pnpm evals` leaves its own.
  When `PSYTOGEN_CHROME` is not set it sets it, before the gates, to the first
  of `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`,
  `/Applications/Chromium.app/Contents/MacOS/Chromium` and `google-chrome`,
  `google-chrome-stable`, `chromium` and `chromium-browser` on the `PATH` that
  is an executable file, printing `gates: PSYTOGEN_CHROME=<path>` (as it does
  for a value the caller gives), so the browser tests run (the
  observatory's); with none found it prints `gates: no Chrome found;
  the browser tests will be skipped`.
  It is `gates`, not `ci`, since pnpm reads some bare words as its own commands.
  The workflow runs on `ubuntu-24.04`, reading the repository's contents alone
  and holding no secret: pnpm at `packageManager`'s version, Node at
  `.node-version`'s, pnpm's store cached by Node's setup, the two databases
  and the object store started from `compose.yaml` by
  `docker compose up -d --wait db pgvector storage`, then
  `pnpm gates`;
  a newer run on the same ref cancels an older one, each action is pinned by
  its commit, and the job is stopped after 60 minutes.

- `pnpm release <version>` — `rm -rf packages/*/dist packages/*/*.tsbuildinfo
  && pnpm typecheck && node scripts/pack.mjs`, pnpm appending `<version>`:
  the build, from every
  package's `dist` and build information deleted, so that a release holds
  only what this build emits: `pnpm typecheck` deletes an output whose source
  is gone, not one whose source stays but that no `tsconfig` emits any more,
  nor one whose source was renamed in case alone on a file system that
  ignores case; then each directory of
  `packages/` holding a `package.json`, in name order, packed into a tarball
  a package manager installs, the seven written to `releases/<version>/`
  under the repository root;
  `node scripts/pack.mjs <version> <directory>` writes them to another
  directory, a relative one read from the working directory.
  `<version>` is `MAJOR.MINOR.PATCH`, each a number with no leading zero,
  optionally `-` and a pre-release of letters, digits, dots and hyphens.
  Each tarball is `psytogen-<the package's directory>.tgz`: `psytogen-cli.tgz`,
  `psytogen-flow.tgz`, `psytogen-generator.tgz`, `psytogen-mapper.tgz`,
  `psytogen-model.tgz`, `psytogen-observatory.tgz` and `psytogen-runtime.tgz`.
  The file name carries no
  version: the version is the directory's name and in each tarball's
  `package.json`.
  A tarball holds, under `package/`, every regular file under each entry of
  the package's `files` (`dist`, the generator's `templates` and the command
  line's `reference`, the help's files), dotfiles included, so the templates'
  two `.gitignore`s travel, less the compiled unit tests and the support files
  and fixtures only they import, under `dist` (`*.test.js`, `*.test.d.ts`,
  `*.support.js`, `*.support.d.ts`, `fixtures/`); the root's `LICENSE` and
  `GENERATED-FILES.md`, the one copy the repository holds of each; the
  package's own `README.md`, its page on npm, without which the pack is
  refused, each `@psytogen/cli@<version>` in it at the version given; and its
  `package.json`: the package's own less `devDependencies`, its `version` the
  one given (straight after `name` where it has none), each `workspace:`
  dependency on another of the seven that exact version, `private` left out and
  `publishConfig`'s `access` `public` in its place, so that a pack is published
  and a checkout never is, and last
  `psytogenBuild`, the release's build: the SHA-256, in hexadecimal, of every
  file of the seven tarballs (each `package.json` as it is before this field),
  each with its package's directory, its path and its length, in the
  directories' and the paths' order. The seven of one release name one build; a
  release holding one other byte, or packed at another version, names
  another. The packed command line refuses to run beside a package of another
  build ([a project](project.md)).
  The script writes the archives itself, in Node, and runs neither `tar` nor
  `pnpm pack`, which leaves out every `.gitignore` whatever `files` says: each
  entry a ustar header with uid and gid 0, no user or group name, mode 644 and
  one fixed time, the entries sorted by path with no directory entry, the whole
  gzipped at level 9.
  Two packs of one build with one Node are byte for byte the same.
  Tarballs packed of one version on two machines, or with two versions of
  Node, may differ in their compressed bytes; that matters only to someone who
  packs one version twice in two places, since a project keeps its tarballs and
  its lockfile holds their integrity.
  It prints each tarball's path, a line each, then `packed <n> · <version> ·
  <directory>`, `<n>` the tarballs written, the directory as given, else
  `releases/<version>`; exit 0.
  It refuses, one line on stderr starting `pack:`, exit 2, nothing written,
  each checked before the first tarball: no version, a malformed one or a
  third argument (`pack: usage: node scripts/pack.mjs <version>
  [<directory>]`); a directory that exists and holds anything (`pack:
  <directory> holds a release already; a version is packed once`); a package
  with no `files` (`pack: packages/<name>/package.json has no files`); a
  `files` entry that is not there (`pack: packages/<name>/<entry> is not there;
  run pnpm typecheck`).
  A symbolic link under `files`, a path too long for a tar header, or a write
  that fails is exit 1, its line naming it.
  It edits no file of the tree and writes nothing outside the directory.
  `releases/` is in `.gitignore` and left out of the lint (`biome.json`).
  A project installs them from its `vendor/psytogen/`
  ([new](../commands/new.md)), or from the registry once they are published,
  below.
  The packed `psytogen --version` prints `psytogen <version>` and no commit.
  By hand, not a gate.

- `node scripts/publish.mjs <directory> [--dry-run] [--registry <url>]` — the
  seven tarballs of a release, `releases/<version>`, published to npm as they
  are, by hand, by whoever may publish under `@psytogen`. Never a gate, and run
  by no test but to a registry of its own.
  In order, from a fresh clone at the release's tag:

  ```sh
  pnpm install --frozen-lockfile
  pnpm release <version>
  node scripts/publish.mjs releases/<version> --dry-run
  pnpm login --registry https://registry.npmjs.org/
  node scripts/publish.mjs releases/<version>
  node scripts/publish.mjs releases/<version>
  ```

  It needs a terminal: npm may ask for each of the seven to be approved. Each
  goes after those it depends on, by `pnpm publish <tarball>`, and the command
  line last, so nobody starts a project the registry cannot complete. It stops
  at the first that fails, exit 1, naming it, and the same command run again
  goes on from there.
  Before it sends anything it asks the registry what it holds of each: one there
  with the same SHA-512 is passed over, `there already, the same bytes`, and one
  with another stops it, since a published version is spent for good. So the
  last line above, sending nothing, is the proof that what is published is the
  pack's own. A version just sent may not be shown for some minutes: the
  registry then refuses it as held, and the line says to wait.
  Keep `releases/<version>` until all seven are there: packed again by another
  version of Node, its compressed bytes may differ.
  With `--dry-run` it asks the registry the same, and `pnpm publish --dry-run`
  sends nothing. `--registry` is npm's unless given, and each package goes there
  whatever registry your own configuration names for `@psytogen`.
  Refused, exit 2, nothing asked: a directory that does not hold the seven
  tarballs alone, one of another build than the rest, one whose `package.json`
  is `private` or names a registry of its own, and a version with a pre-release.

- `pnpm comments` — `node scripts/comments.mjs`: prints, for the source, the
  tests, the templates and the fixtures of each package, for `scripts/`, and
  for the root's own files and `.github/`, its comment lines, its lines of code
  and how many in 100 are comment. A comment line is a line that holds text of
  a comment, beside code or not. A comment a tool reads (`@ts-expect-error`,
  `biome-ignore`, `/// <reference`, a licence's and the like) and an anchor
  (`psytogen:<name>` alone) are not counted. Of a package's `fixtures/` the
  code files alone are counted; `list` and `remove` take them by their path.
  `comments.test.ts` holds each number exactly.
  `pnpm comments list [<path>...]` prints each comment as an id, its line, its
  text and, after `>`, the code it stands by; a run of `//` lines is one.
  `pnpm comments remove <keep.json> <path>...` removes each comment but those
  `<keep.json>` names, an object of ids, each `{ "why": "…" }`, and with a
  `"text"` the comment is replaced by that; an id is of the comment as it was
  listed, so a list serves once and is not kept here. Each file is proved before
  any is written, and one that fails, or an id no comment has, writes none, exit
  1.
  `pnpm comments prove <ref> [<path>...]` compares the working tree with the
  commit: of each file changed, the tokens TypeScript's scanner reads, the
  comments a tool reads, each before the same token, and the syntax tree without
  its positions are the same, else exit 1, naming the first difference. It does
  not see a line that moved from under an `@ts-ignore`, which `pnpm typecheck`
  does, nor a test that reads a source file as text. CSS, HTML, SQL, Prisma,
  YAML, TOML, shell and ignore files are counted and listed; `remove` leaves
  them as they are, and `prove` refuses a change to one, since their tokens are
  not read.

- `pnpm fixtures` — `node scripts/fixtures.mjs`: runs the generator's
  `add-agent`, `add-command`, `add-flow`, `add-agent-type`, `add-eval`,
  `add-page`, `add-read-model`, `add-surface` and `add-table` tests, one file
  at a time, with `PSYTOGEN_FIXTURES=write`,
  which makes each test's byte-for-byte comparison first rewrite every file
  its fixture under `packages/generator/fixtures/` holds from the generated
  project, so an edit to what a command writes is retaken by one command and
  read in the diff. A fixture file that is a byte copy of a template is not
  held: the rewrite deletes it and names it, with its template, in
  `packages/generator/fixtures/template-copies.json`, and holds again a file
  named there that no longer equals a template; `fixtureTree`
  (`fixtures.support.ts` of the generator's `src`) reads the template where
  the fixture would be. A file new to a fixture is added by hand.

- `pnpm view:demo [--port <n>]` — `node scripts/view-demo.mjs`: creates
  `view_demo_<the server's UTC time>_<pid>` on the compose server
  (`DATABASE_URL`'s, else `postgres` on port 5432), seeds it with `demo`
  (`packages/cli/test/running-system.ts`, beside the seeds
  `view-running.test.ts` takes: instances in every open state, held for five
  reasons, retrying, failing, failed, completed and closed into a next
  segment, timers due in seconds, minutes and hours, an always-on agent of
  three segments with its messages, an outside party's delivery held and an
  order completed after taking two messages and an answer of a person),
  copies `packages/mapper/fixtures/diagrams` into a run directory of its own
  under the system's temporary directory, the workspace's `vitest`, `effect`,
  `@psytogen/flow` and `@psytogen/mapper` linked into the copy's `node_modules`,
  writes two more cases of its eval `Order.fulfil` into the copy, `late-pay`
  and `declined`, recorded from a failure and holding an outcome, and runs the
  eval forward six times into the copy's `.psytogen/evals/`
  (`packages/cli/test/eval-runs.ts`; one with a step added, differing from the
  committed result, one ruled by the outcome, its person and judge models
  answered by the seed and priced by its rates, so no model is asked; the eval
  runs too, by `psytogen eval` or the page's `R`), and runs the built `psytogen
  view` on the copy's `backend` against it on `--port`, 39001 by default,
  until it stops; the database is dropped then and the copy removed, on
  `Ctrl-C`, `SIGTERM` or `SIGHUP` as when the view exits by itself. Nothing is
  written into the repository; a demo killed outright leaves its copy and its
  database behind. After `pnpm typecheck`; by hand, not a gate.
