# Psytogen — agent briefing

**What Psytogen is.** A consolidated, opinionated stack for building agentic systems, and the
bird's-eye view that consolidation makes possible: because every project is built the same way,
its flows, surfaces, pages and facts can be read from the code and drawn on one map. An agent gets a
harness, commands that write and check the form; an engineer gets an observatory, the map to read.
It is not a system where everything must be declared twice. A fact the code states reliably is read
from the code and never also declared; the declaration holds only what code cannot say.

---

## Read in this order

| # | Document | What it gives you |
|---|---|---|
| 1 | [README.md](README.md) | What the repository holds, how to build it and start a project from it. |
| 2 | [packages/cli/reference/README.md](packages/cli/reference/README.md) | Every command and every topic the commands share, a file each, as `psytogen <command> --help --all` prints it. |
| 3 | [THE-CODE.md](packages/generator/templates/project/docs/ways-of-working/THE-CODE.md) | The defaults for code, the ones every generated project starts with. |

---

## Runtime

- **Node 24** (LTS line, pinned in `.node-version`). **pnpm 11.23.0**, pinned in `package.json`
  `packageManager`. All tools are local devDependencies.
- Install: `pnpm install` at the root.
- `pnpm typecheck` — `tsc -b` over the workspace's packages and test projects, then Vite builds the
  observatory's page. A gate; it builds the `dist/` the binary and the integrated run use
  ([scripts](packages/cli/reference/topics/scripts.md)).
- `pnpm test:unit` — `vitest run`, its module cache emptied first, over `packages/*/src/**/*.test.{ts,tsx}`; zero files collected is a failure.
  The browser tests are skipped unless `PSYTOGEN_CHROME` names Chrome; `pnpm gates` looks for it.
- `pnpm test:integrated` — the integrated tests, each on its own database on compose's `db` or
  `pgvector`, after `pnpm typecheck`; a gate `pnpm check` does not run
  ([scripts](packages/cli/reference/topics/scripts.md)).
- `pnpm test:generated` — the every-`add` projects' own gates and `psytogen check`
  ([scripts](packages/cli/reference/topics/scripts.md)).
- `pnpm test:live` — the model contract against Google's and xAI's APIs and the embedding
  contract against Google's, after `pnpm typecheck`, with each one's key exported; not a gate
  ([scripts](packages/cli/reference/topics/scripts.md)).
- `pnpm evals [<name>]` — each eval's recorded history run forward against its
  committed result. By hand only when asked; `pnpm gates` runs it, never accepting
  ([scripts](packages/cli/reference/topics/scripts.md)).
- `pnpm parity` — the guarantees Temporal documents, each case's verdict compared with its
  `guarantees.json`; `pnpm gates` runs it
  ([scripts](packages/cli/reference/topics/scripts.md)).
- `node packages/flow/test/bench/sweep.mjs <waiting> <facts> [<ended>]`, and beside it
  `instances.mjs <instances> <facts>`, `delivery.mjs <phase>` and
  `resume.mjs <agents> [<messages>]`: on the compose database after `pnpm typecheck`; by hand
  ([scripts](packages/cli/reference/topics/scripts.md)).
- `pnpm lint` — `biome check .`: lint, format and import organising.
- `pnpm check` — typecheck, `test:unit`, lint and `pnpm psytogen check packages/cli`, in order, stopping at the first failure.
- `pnpm gates` — `scripts/gates.sh`: `pnpm install --frozen-lockfile`, `pnpm check`,
  `test:integrated`, `test:generated`, `parity` and `evals`, in order, stopping at the first
  failure; it needs compose's `db`, `pgvector` and `storage` up and never accepts an eval
  ([scripts](packages/cli/reference/topics/scripts.md)).
- `pnpm release <version>` packs the seven packages into `releases/<version>/`; by hand, not a
  gate ([scripts](packages/cli/reference/topics/scripts.md)).
- `node scripts/publish.mjs <directory>` publishes a packed release to npm: run by a person at a
  terminal, never by an agent or a test ([scripts](packages/cli/reference/topics/scripts.md)).
- `pnpm comments` — each package's comment lines; `list`, `remove` and `prove`, which shows that
  nothing but comments differs from a commit ([scripts](packages/cli/reference/topics/scripts.md)).
- `pnpm fixtures` — rewrites the generator's add fixtures from what the commands write
  ([scripts](packages/cli/reference/topics/scripts.md)).
- `pnpm view:demo` — `psytogen view` on demo data ([scripts](packages/cli/reference/topics/scripts.md)).
- `pnpm psytogen <command>` — the built `psytogen` binary, after `pnpm typecheck`; `check`, `map`,
  `diff`, `view`, `versions`, `plan`, `resume`, `migrate`, `backfill`, `reprice` and `eval` run the project's `psytogen.ts` and
  declaration files, `versions`, `plan`, `migrate`, `backfill` and `reprice` its modules' code too: never on an untrusted branch outside a sandbox;
  `psytogen <command> --help` prints its usage and `--help --all` its whole reference, [packages/cli/reference/](packages/cli/reference/README.md), a file a command:
  - `check [root] [options]` — every deviation of the code from its declaration: [check](packages/cli/reference/commands/check.md)
  - `map [root] [options]` — the manifest, its text and site map, or its page: [map](packages/cli/reference/commands/map.md)
  - `diff <ref-a> <ref-b> [root] [options]` — the map at two commits and the difference: [diff](packages/cli/reference/commands/diff.md)
  - `drift [root] [options]` — the recipe replayed beside the project, each file it changed or lacks: [drift](packages/cli/reference/commands/drift.md)
  - `trace <flow id> [options]` — a flow instance's trace, read from its journal: [trace](packages/cli/reference/commands/trace.md)
  - `history <flow id> [options]` — a flow instance's recorded history, as an eval reads it: [history](packages/cli/reference/commands/history.md)
  - `versions [root] [--database <url>] [--format text|json]` — the journal's facts and open instances at each version, and the instances failed at an older one: [versions](packages/cli/reference/commands/versions.md)
  - `end <flow id> --reason <text> [options]` — a flow instance ended for good: [end](packages/cli/reference/commands/end.md)
  - `resume <flow id>|<Module>.<agent type> [options]` — held instances resumed: [resume](packages/cli/reference/commands/resume.md)
  - `migrate <flow id>|<Module>.<flow>|--every [--before <step>|--to <seq>] [--apply] [options]` — older instances crossed to the flow's version, dry unless `--apply`: [migrate](packages/cli/reference/commands/migrate.md)
  - `backfill [--database <url>]` — whose personal data the facts already recorded hold: [backfill](packages/cli/reference/commands/backfill.md)
  - `refold [--apply] [--database <url>] [--format text|json]` — each row found wrong, an instance's or a cost's, worked out again from the journals: [refold](packages/cli/reference/commands/refold.md)
  - `reprice [<flow id>] [options]` — recorded model calls priced again by today's rates, a wrong cost corrected: [reprice](packages/cli/reference/commands/reprice.md)
  - `plan [root] [--database <url>] [--leave-waiting <Module>.<flow>] [--safe-change <Module>.<flow>:<mark>] [--stay-paused <migration>] [--mark-undone] [--why-failed] [--format text|json]` — what a deploy of this code would meet, and whether it may go ahead: [plan](packages/cli/reference/commands/plan.md)
  - `eval <Module>.<eval>[/<case>][:<point>] [--change <name>] [--accept] [root]` — one eval, only when asked: [eval](packages/cli/reference/commands/eval.md)
  - `view [root] [--port <n>]` — the map as a page on this machine: [view](packages/cli/reference/commands/view.md)
  - `board [root]` — the board's rows, written from the open briefs: [board](packages/cli/reference/commands/board.md)
  - `new <name> [options]` — a new project: [new](packages/cli/reference/commands/new.md)
  - `add module <Name> [root]`, `add entity <Module> [root]` — a declared module; its entity: [add module](packages/cli/reference/commands/add-module.md), [add entity](packages/cli/reference/commands/add-entity.md)
  - `add service <Module>.<name> [--access role:<name>] [--stream] [root]` — a module's service, which any surface offers: [add service](packages/cli/reference/commands/add-service.md)
  - `add gateway <Module>.<name> [--delivers] [--receives] [root]` — a module's function reaching outside the project, delivering to it or called by it: [add gateway](packages/cli/reference/commands/add-gateway.md)
  - `add surface <Module>.<name> --binding trpc|http|mcp|agent|command [options] [root]` — a tRPC procedure, HTTP route, MCP tool, agent's tool or command, offering a service: [add surface](packages/cli/reference/commands/add-surface.md)
  - `add client <name> --kind <form> --base </p> [root]` — a client, `spa` or `ssr`: [add client](packages/cli/reference/commands/add-client.md)
  - `add page <name> --path </p> [options] [root]` — a page of a client: [add page](packages/cli/reference/commands/add-page.md)
  - `add ways-of-working [root]` — `docs/`, the way of working: [add ways-of-working](packages/cli/reference/commands/add-ways-of-working.md)
  - `add flow <Module>.<name> [--start-only] [--on <kind>] [root]` — a flow, its procedures and the worker, or a reaction to facts: [add flow](packages/cli/reference/commands/add-flow.md)
  - `add eval <Module>.<flow> [root]` — an eval of a flow: [add eval](packages/cli/reference/commands/add-eval.md)
  - `add migration <Module>.<flow> --from <version> [root]` — how a flow's older instances cross to its version: [add migration](packages/cli/reference/commands/add-migration.md)
  - `add read-model <Module>.<name> --from <Entity> --kept <way> [--tables <t>] [root]` — a read model of an entity: [add read-model](packages/cli/reference/commands/add-read-model.md)
  - `add seo <Module> [root]` — the `ssr` client's site map, `robots.txt` and feed: [add seo](packages/cli/reference/commands/add-seo.md)
  - `add agent [--access signed-in|role:<name>] [root]` — the agents an admin records: [add agent](packages/cli/reference/commands/add-agent.md)
  - `add corpus <Module> --read <form> --write <form> [--dims <n>] [root]` — a corpus, its index and retrieval, who may read and add to it: [add corpus](packages/cli/reference/commands/add-corpus.md)
  - `add agent-type <Module>.<name> [--model <name>] [root]` — an agent type: [add agent-type](packages/cli/reference/commands/add-agent-type.md)
  - `add provisioning [root]` — users and roles, from a shell: [add provisioning](packages/cli/reference/commands/add-provisioning.md)
  - `add files [root]` — a person's files: [add files](packages/cli/reference/commands/add-files.md)
  - `add policies [root]` — the policies anyone may read: [add policies](packages/cli/reference/commands/add-policies.md)
  - `add gdpr [root]` — GDPR support, who accepted which policy: [add gdpr](packages/cli/reference/commands/add-gdpr.md)
  - `add backup [root]` — copies of the database, restored: [add backup](packages/cli/reference/commands/add-backup.md)
  - `add deploy --target <provider> [root]` — the image and the port a provider deploys it by: [add deploy](packages/cli/reference/commands/add-deploy.md)
  - `add table <Module>.<name> [root]` — a table of rows with no history: [add table](packages/cli/reference/commands/add-table.md)
  - `add port <Module>.<name> [root]` — a port and its first adapter: [add port](packages/cli/reference/commands/add-port.md)
  - `add adapter <Module>.<port>.<name> [root]` — another adapter: [add adapter](packages/cli/reference/commands/add-adapter.md)
  - `add template <Module>.<name> [root]` — a template and its slots: [add template](packages/cli/reference/commands/add-template.md)
- What several commands share is a topic of the reference:
  - [vocabulary](packages/cli/reference/topics/vocabulary.md): what each word of the reference means
  - [readers](packages/cli/reference/topics/readers.md): the readers, their units and lists, unread text
  - [the walk](packages/cli/reference/topics/the-walk.md): a flow in its one form, and a command's needs
  - [declarations](packages/cli/reference/topics/declarations.md): what is declared, what is read, and what `check` reports of each
  - [access](packages/cli/reference/topics/access.md): access as the reader reads it; a read's rule at run time
  - [tables](packages/cli/reference/topics/tables.md): tables, their owners and relations, inline projections
  - [asks, tools and cost](packages/cli/reference/topics/asks-tools-and-cost.md): asks, offers, listings, approval, cost, the embedding contract
  - [the flow at run time](packages/cli/reference/topics/the-flow-at-run-time.md): fences, child flows, closes, signals, keys and waits; the worker's failures
  - [the store](packages/cli/reference/topics/the-store.md): the shape the engine requires of a database; a fact's version
  - [the service layer](packages/cli/reference/topics/the-service-layer.md): a module's services, what they may reach, their runners, a staged write, start and signal
  - [design language](packages/cli/reference/topics/design-language.md): Low Observable, the one look of the pages and the painted commands
  - [scripts](packages/cli/reference/topics/scripts.md): each script's whole text
  - [the add commands](packages/cli/reference/topics/the-add-commands.md): what `new` and every `add` share
  - [mapping options](packages/cli/reference/topics/mapping-options.md): the options of `check`, `map` and `diff`
  - [settings](packages/cli/reference/topics/settings.md): a service's `settings`
  - [exit codes](packages/cli/reference/topics/exit-codes.md): every command's exit codes
  - [a project](packages/cli/reference/topics/project.md), [its auth](packages/cli/reference/topics/project-auth.md), [its clients](packages/cli/reference/topics/project-client.md), [its MCP provider](packages/cli/reference/topics/project-mcp.md), [its flows](packages/cli/reference/topics/project-flows.md), [its read models](packages/cli/reference/topics/project-read-models.md), [its evals](packages/cli/reference/topics/project-evals.md), [its commands](packages/cli/reference/topics/project-commands.md), [its agents](packages/cli/reference/topics/project-agents.md), [its agent types](packages/cli/reference/topics/project-agent-types.md), [its limits](packages/cli/reference/topics/project-limits.md), [its retrieval](packages/cli/reference/topics/project-retrieval.md), [its policies](packages/cli/reference/topics/project-policies.md), [its GDPR support](packages/cli/reference/topics/project-gdpr.md), [its backups](packages/cli/reference/topics/project-backup.md), [its SEO](packages/cli/reference/topics/project-seo.md), [its deployment](packages/cli/reference/topics/project-deploy.md), [its upgrade](packages/cli/reference/topics/project-upgrade.md): a generated project's parts
  - [its telemetry](packages/cli/reference/topics/project-telemetry.md): what a server counts and traces, and where it sends it
- Under Vitest a package reads `@psytogen/mapper`'s built `dist/`: run `pnpm typecheck` before `pnpm test:unit` (`pnpm check` does).

---

## Gates

| Gate | Command | Where it runs | What a pass looks like |
|---|---|---|---|
| typecheck | `pnpm typecheck` | locally | `$ node scripts/typecheck.mjs` and nothing else, exit 0 (zero errors). For the project count, `pnpm typecheck --verbose` prints `Projects in this build:` with one line per project; quote that count. |
| test:unit | `pnpm test:unit` | locally | `Test Files  N passed (N)` and `Tests  N passed (N)`, exit 0, with every file named above them (the verbose reporter); a skipped file or test is shown as `\| 1 skipped`. Quote both counts and what moved since the baseline. |
| test:integrated | `pnpm test:integrated` | locally, compose's `db` and `pgvector` up, after `pnpm typecheck` | `Test Files  N passed (N)` and `Tests  N passed (N)`, exit 0, every file named (the verbose reporter); no `skipped`. `db` down, exit 1 with `ECONNREFUSED`; `pgvector` down, one line naming it. Quote both counts. |
| test:generated | `pnpm test:generated` | locally, compose's `pgvector` and `storage` up, after `pnpm typecheck` | as test:integrated's; down, one line naming it, exit 1. |
| lint | `pnpm lint` | locally | `Checked N files in <n>ms. No fixes applied.` with no `Found … error`/`warning` lines, exit 0. Quote the file count. |
| map | `pnpm psytogen check packages/cli` (the piped form; on a TTY the same lines carry the [design language](packages/cli/reference/topics/design-language.md)'s marks and colours) | locally, after `pnpm typecheck` (the built binary) | `reader: fastify-trpc` first (Psytogen's declaration, `packages/cli/psytogen.ts`: the map holds cli's commands, services, gateways and libraries, and every package's module, layer and imports), `deviations: 0`, `unresolved: 0`, `unread text: 0`, `undeclared in unmanaged code: 0`, `access unread: 0`, `imports into unmanaged code: 0`, `excused writes: 0`, `writes from unmanaged code: 0`, `callers written in code: 1` (`resume`'s `--by`) and `files taking the database client: 3` (the commands that open a store, and a deploy's), facts and never failures, `read models unwritten: 0` (the computed imports are opt-outs in that declaration, [readers](packages/cli/reference/topics/readers.md)), `coverage: T/T = 1.0000` (T the files under a declared module), then `coverage, opted-out files not counted: (T−O)/T = x` (O the opted-out files), exit 0. Quote T and O. |

The workflow `.github/workflows/gates.yml` runs `pnpm gates`, and so every gate above, only when
started by hand; the gates run locally are the proof.

The counts themselves are never written here: they drift with every change.

Standing rules about gates, whatever ends up in the table:

- **Quote the counts, never "green".** A run that quietly stops collecting files also prints green.
  Report *files and tests*, and say what moved and why.
- **A gate that could not run is reported as not run.** Never claim a pass you did not observe.
- **Baselines are taken live**, before the change, from the real gate — not quoted from a document.

---

## Standing rules

- **A command's reference is its file.** A change to what a command or a rule of the reader, the
  checker or the engine does edits its file under `packages/cli/reference/`, read as `--help` runs;
  *Runtime* gains a line only for a new command, script or topic. An edit under
  `packages/cli/reference/` is held by `packages/cli/src/reference.test.ts` under the unit gate:
  `--help` prints the block under the file's `## Usage`, held to a page by that test, and
  `--help --all` the whole file.
- **Almost no comments.** The default is no comment; one exists only where it is absolutely
  necessary, where a careful reader of the code would otherwise make a mistake, and it says what the
  code does: it names no document of the way of working (a brief, an arc, a decision) and no date
  ([THE-CODE.md](packages/generator/templates/project/docs/ways-of-working/THE-CODE.md), the default
  every generated project starts with). Code edited under a comment takes it through that test.
  `packages/cli/src/comments.test.ts` holds each package's number of comment lines, and fails on a
  comment, a test's title or a line of this file that holds a form it knows of these: a brief's name,
  a decision's code or record, a model's file or a statement of one by its number, a numbered phase or
  acceptance item, one of a brief's falsifiers, an owner's words; on a date in a comment or in this file;
  and on a title that opens with a list's number or letter.
- **What is shared lives where every side reaches it.** A change that gives anything a second user
  names where it lives, and if it lives with its first user, moving it is the change's first step or
  a change before it; every check of a change asks *who else uses this?* and corrects a workaround
  into that first step.
- **A check warns only where the engineer must act.** A project generated with every `add`,
  unchanged, checks with no deviation, no line of unread text, nothing unchecked; a line on correct
  generated code is a gap fixed in Psytogen, never opted out.
- **Somebody looks at the whole.** Every change, and every review of one, asks whether it leaves two
  places, two names or two forms for one kind of thing, and a thing already in place with no stated
  reason is open to question; the small refactor that makes it consistent is made then.
- **Implicit state machines are made explicit.** A state worked out from flags, nullable fields or a
  pattern of records is named once
  ([THE-CODE.md](packages/generator/templates/project/docs/ways-of-working/THE-CODE.md)); a second
  derivation of an existing lifecycle is a blocking finding at review.
- **Report honestly.** If a gate could not run, say so. If a verification was the first time a fact
  was established, say that too.
