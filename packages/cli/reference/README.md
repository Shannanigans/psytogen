# Reference

Each command of the `psytogen` binary has its reference here, a file of its own,
and what several commands share is a topic. They live in the command line's
package, `packages/cli/reference/`: the binary reads them as it runs and the
pack ships them. The binary's own opening, as its help prints it:

```text
psytogen: check a codebase against its declaration, map it and diff two commits,
read a flow instance's journal, and write a new project or add to one.

Usage:
```

`pnpm psytogen <command>` — the built `psytogen` binary (`check`, `map`,
`diff <ref-a> <ref-b>`, `drift`, `trace <flow id>`, `history <flow id>`,
`versions [root]`, `end <flow id>`, `resume <flow id>`, `migrate <flow id>`,
`backfill`, `refold`, `reprice [<flow id>]`, `plan [root]`,
`eval <Module>.<eval>`, `view [root]`, `board [root]`,
`new <name>`, `add module <Name>`, `add entity <Module>`,
`add service <Module>.<name>`, `add gateway
<Module>.<name>`, `add surface <Module>.<name>`, `add client <name>`,
`add page <name>`, `add ways-of-working`, `add flow <Module>.<name>`,
`add eval <Module>.<flow>`, `add migration <Module>.<flow>`,
`add read-model <Module>.<name>`, `add seo
<Module>`, `add agent`, `add corpus <Module>`,
`add agent-type <Module>.<name>`, `add provisioning`, `add files`,
`add policies`, `add gdpr`, `add backup`, `add deploy`, `add
table <Module>.<name>`, `add port <Module>.<name>`, `add adapter
<Module>.<port>.<name>`, `add template <Module>.<name>`;
`psytogen --help` for options);
build it with `pnpm typecheck` first.
`psytogen --version` prints the version, then, when the binary sits in a git
checkout that tracks it, the checkout's short commit,
`psytogen 0.0.0 (checkout <commit>)`: the commit `git` names when it runs, not
the one the build was made from, so a `dist/` built before the checkout moved
prints the newer commit.

Its commands are one registry, `packages/cli/src/commands/index.ts`, which `run`
dispatches from and the help's command lines equal, where the map reads each as
a command of the module `cli`; none is declared. `psytogen --help` gives each
command its synopsis and summary but the `add` commands, which are one entry
naming every kind, `psytogen add --help` printing each one's synopsis and
summary.

Each command's file opens with `## Usage`, one `text` block: the usage line,
what the command does, its options, a line of exit codes. `psytogen <command>
--help` prints that block, its usage, and `psytogen <command> --help --all` the
whole file, then the topics the command names; `psytogen <topic> --help` prints
the topic's file. What does not fit the usage is under `## Reference`.

## Commands

- [check](commands/check.md): every deviation of the code
- [map](commands/map.md): the manifest, its text, site map or page
- [diff](commands/diff.md): the map at two commits and the difference
- [drift](commands/drift.md): the recipe replayed beside the project
- [trace](commands/trace.md): a flow instance's trace
- [history](commands/history.md): a flow instance's recorded history
- [versions](commands/versions.md): the journal's facts at each version
- [end](commands/end.md): a flow instance ended for good
- [resume](commands/resume.md): a held flow instance resumed
- [migrate](commands/migrate.md): older instances crossed to a new version
- [backfill](commands/backfill.md): whose data the older facts hold
- [refold](commands/refold.md): instances' rows worked out from their journals
- [reprice](commands/reprice.md): recorded model calls priced again
- [plan](commands/plan.md): what a deploy would meet, before it
- [eval](commands/eval.md): one eval, only when asked
- [view](commands/view.md): the map as a page on this machine
- [board](commands/board.md): the board's rows, written from the briefs
- [new](commands/new.md): a new project
- [add module](commands/add-module.md): a declared module
- [add entity](commands/add-entity.md): a module's entity
- [add service](commands/add-service.md): a service of a module
- [add gateway](commands/add-gateway.md): a gateway of a module, reaching
  outside
- [add surface](commands/add-surface.md): a procedure, a route, an MCP tool
  or an agent's tool
- [add client](commands/add-client.md): a client of the project, named
- [add page](commands/add-page.md): a page of the client
- [add ways-of-working](commands/add-ways-of-working.md): `docs/`
- [add flow](commands/add-flow.md): a flow and the worker
- [add eval](commands/add-eval.md): an eval of a flow
- [add migration](commands/add-migration.md): how a flow's older instances cross
- [add read-model](commands/add-read-model.md): a read model
- [add seo](commands/add-seo.md): an `ssr` client's site map and feed
- [add agent](commands/add-agent.md): the agents an admin records
- [add corpus](commands/add-corpus.md): a corpus and its retrieval
- [add agent-type](commands/add-agent-type.md): an agent type
- [add provisioning](commands/add-provisioning.md): a user and a role,
  from a shell or by an admin
- [add files](commands/add-files.md): a person's files, kept through the S3
  API and erased
- [add policies](commands/add-policies.md): the policies anyone may read
- [add gdpr](commands/add-gdpr.md): GDPR support, who accepted which policy
- [add backup](commands/add-backup.md): copies of the database, restored
- [add deploy](commands/add-deploy.md): the image and what a provider
  deploys it by
- [add table](commands/add-table.md): an ordinary table of a module
- [add port](commands/add-port.md): a port, its first adapter and its binding
- [add adapter](commands/add-adapter.md): one more adapter of a port
- [add template](commands/add-template.md): a template, its text and slots

## Topics

- [vocabulary](topics/vocabulary.md): what each word of the reference means
- [readers](topics/readers.md): the readers, their units and lists
- [the walk](topics/the-walk.md): a flow in its one form, and a command's needs
- [declarations](topics/declarations.md): what is declared and what read
- [access](topics/access.md): access as read, and a read's rule
- [tables](topics/tables.md): tables, their owners and relations
- [asks, tools and cost](topics/asks-tools-and-cost.md)
- [the flow at run time](topics/the-flow-at-run-time.md)
- [the store](topics/the-store.md): the shape the engine requires
- [the service layer](topics/the-service-layer.md): a module's services
- [design language](topics/design-language.md): Low Observable, the one look of
  the pages and the painted commands
- [scripts](topics/scripts.md): each script's whole text
- [the add commands](topics/the-add-commands.md): what every add shares
- [mapping options](topics/mapping-options.md): check, map and diff
- [settings](topics/settings.md): a service's `settings`
- [exit codes](topics/exit-codes.md): every command's exit codes
- [a project](topics/project.md): a generated project's database and scripts
- [a project's auth](topics/project-auth.md): a project's parts with auth
- [a project's client](topics/project-client.md): its clients, `spa` or `ssr`
- [a project's MCP provider](topics/project-mcp.md): its MCP tools' endpoint
- [a project's flows](topics/project-flows.md): its flows and their worker
- [a project's read models](topics/project-read-models.md): its read models
- [a project's evals](topics/project-evals.md): its evals and their results
- [a project's commands](topics/project-commands.md): its commands and runner
- [a project's agents](topics/project-agents.md): the agents an admin records
- [a project's agent types](topics/project-agent-types.md): its agent types
- [a project's limits](topics/project-limits.md): every cap and its default
- [a project's retrieval](topics/project-retrieval.md): its corpus and index
- [a project's policies](topics/project-policies.md): what it puts to its
  people, each version dated
- [a project's GDPR support](topics/project-gdpr.md): who accepted which
  policy, and what a person still owes
- [a project's telemetry](topics/project-telemetry.md): what a server counts,
  times and traces, where it sends it, and what may be said in it
- [a project's backups](topics/project-backup.md): what a copy holds, its
  schedule, a restore
- [a project's deployment](topics/project-deploy.md): its image, the steps
  before a version goes live, a provider's blueprint
- [a project's upgrade](topics/project-upgrade.md): a flow changed while its
  instances run, a newer Psytogen under a project
- [a project's SEO](topics/project-seo.md): its site map, robots.txt and feed
