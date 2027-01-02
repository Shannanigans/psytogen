# A project's commands

A generated project's commands; the briefing keeps a short bullet and points
here.

- Commands: each in `backend/src/modules/<Module>/commands/<name>.ts`, written
  by `psytogen add surface <Module>.<name> --binding command`: one exported
  `command`, its `name`,
  `<key>.<name>`, and its `run`, listed in the module's `commands/index.ts`
  (`COMMANDS`), where the map reads it; nothing declares it.
  `pnpm command <key>.<name> [args]` runs it through the command runner, the
  module `CommandRunner` in `backend/src/wiring/command-runner/`: the project
  root's `.env` read as the server reads it (a variable the shell sets wins,
  `NODE_ENV` never from it),
  the journal's store opened and the modules' flows registered as the worker
  registers them, so a command offering a service that begins a flow, the
  flow's start or a corpus's `add`, begins it (for the user `--as` names,
  else nobody), then
  `run` handed `io` (`io.args`, `io.stdout`, `io.stderr`,
  `io.user`), the process exiting with the code it answers;
  before it runs, one stderr line names the database the runner opened,
  `command: using the database <name> on <host>:<port>`, never its user or
  password, and `the database DATABASE_URL names` for an address the
  journal's store refuses (the Env provider's `describeDatabase`, by which
  the server's migration check names a database too); a command, or the read
  of the user `--as` names, that throws is one line,
  `command: <key>.<name>: <failure>`
  or `command: --as <id>: <failure>`, the failure's message and its causes',
  exit 1, never a stack, and so is what throws before the command runs, as the
  store is opened (a registration's `verify`): `command: <failure>`, exit 1;
  `<id>` here and below to its first 120 characters and `…` (`shown`); a name no
  module lists, or none, prints the names, exit 2.
  `pnpm command <key>.<name> --as <user id> [args]` runs it as that user:
  the runner takes `--as <id>` (or `--as=<id>`) out of the line wherever it
  stands, so `io.args` never holds it, reads the user and the role the `user`
  table holds for them now with Auth's `userOf`, and hands them in as
  `io.user`; an id no user holds, `--as` with no id or given twice, each one
  line and exit 2, the command not run. With no `--as`, `io.user` is absent:
  nobody. A project written `--no-auth` has no users, so its runner refuses
  `--as`, exit 2, before `.env` or the database is read. The user is read
  from the runner's own argument list alone, never from the environment or a
  command's input, and the role from the database alone.
  A command's type, `Command`, its `run` handed the engine's `CommandIo`, is
  the module `Command` in `backend/src/providers/command/`, below the
  modules, which import it.
  A command reads a config value with `readConfig(<export>)` of the Env
  provider.
  Its test, `<name>.test.ts` beside it, runs under `pnpm test:unit`.
  Each command offers a service of its module, the one `--offers` names or,
  with none, a service of its name written while absent: its run hands the
  engine's `perform` the service and the engine's `runService` called with
  it, so the service runs as the command's own caller (`source: "command"`,
  the user `--as` named with their role, else nobody signed in, so the
  service's rule decides what a command may do), its input the command's one
  argument as JSON, decoded by the service's schema; it writes the answer as
  one line of JSON, no line for a service that answers nothing, and exits 0,
  a refusal one line and its kind's code (1 for
  `forbidden`, none, `not found` and `conflict`, a write another landed first
  among them; 2 for `invalid`, as an input that does not decode; 75 for
  `unavailable`, sysexits' `EX_TEMPFAIL`, to be tried again later), an input
  that does not decode one line and 2. The runner opens the journal's store
  for every command with `openStore`, as the server opens it, its inline read
  models kept (`projected`), connecting only when a command first touches it.
  The runner builds the sign-in library when a command first asks for it
  (`signInLibrary`, or `credentials` through Auth's gateway `credential`),
  and ends its database client with the run.
