# {{name}}

Psytogen generated this project with `psytogen new --no-server`: modules of
services and gateways, run by commands, and its declaration for Psytogen's map.
It has no server, no database and no sign-in, and keeps no journal. `psytogen new`
wrote this file once and no `psytogen add` changes it.

## First run

From this directory, with Node 24 and pnpm:

```sh
pnpm install
pnpm check
```

`pnpm command <key>.<name> [args]` runs a command, once `psytogen add surface
<Module>.<name> --binding command` has written one.

## Gates

```sh
pnpm typecheck
pnpm test:unit
pnpm lint
pnpm psytogen check
```

`pnpm check` runs the four in that order.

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
