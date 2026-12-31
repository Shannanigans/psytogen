# `psytogen drift`

## Usage

```text
  psytogen drift [root] [options]  the project's recipe replayed beside it;
                                   each file the replay writes that the
                                   project changed or lacks

drift:
  root                  the project's root; default "."; a root inside the
                        service is re-based to its project root
  --psytogen <directory>
                        the release new is given in the replay; default the
                        project's vendor/psytogen/, where its overrides name
                        the tarballs there, else none
  --keep                keep the replay's directory and print its path
  --format <format>     text | json; default text
  it writes nothing into the project, and reads there only the paths the
  replay writes
  exit 0 compared, whatever it lists; 2 refused; 130, 143, 129 a signal
```

## Reference

`drift [root]` reads the project's recipe, `psytogen-recipe.txt` ([the add
commands](../topics/the-add-commands.md)), and runs each of its commands in
order, as typed, in a new directory under the system's temporary directory, each
by this command line's own binary, a process a line: `new` given `--dir .` and,
with a release, `--psytogen <release>`, each `add` given `.`, the directory, as
its root. `--psytogen` names only the tarballs `new` copies into
`vendor/psytogen/`: each line runs this build's code, and `new` refuses a
release another build packed. Where the project has its own Biome installed
(`node_modules/.bin/biome` under its root), the directory's `node_modules` links
the project's after `new`, so each add formats with that Biome as the project's
did; the replay needs no database and no network. A line is read as a shell
reads it: plain words, single quotes and `\` taking the next character; any
other shell text (`"`, `$`, a glob, an operator) or a NUL refuses the recipe.

Then each file the replay wrote is compared, byte for byte, with the project's
at the same path: **same**, **changed** (the project's differs, or is no file),
or **absent** (the project has none). Two things the replay writes are not
compared: `vendor/psytogen/`, the release it was handed, and the recipe itself.
A migration under `backend/prisma/migrations/` is matched by its directory's
name after its stamp (`<stamp>_<name>`), so the project's own stamp stands, and
is the same where the two differ alone by the lines put round it, `BEGIN;`,
`COMMIT;` and the end of Prisma's record; an absent one is named as the replay
wrote it, its stamp the second the replay ran it unless the generator fixes it.
Nothing else of the project is read: its lockfile, `node_modules`, `.env`,
Prisma's output and every file of its own never are.

The text form:

```text
recipe: <n> commands, written by <releases> · replayed by <release>
compared <C> · same <S> · changed <X> · absent <A>
changed: <X>
  <path>
absent: <A>
  <path>
kept: <directory>                (with --keep)
```

each path from the project's root, sorted. On a terminal (stdout a TTY) the
labels and counts are painted, a changed path in the changed tone and an absent
one in the removed tone, each path cleaned (the
[design language](../topics/design-language.md)'s rule); piped, plain.
`--format json` writes the same as one object, its keys `recipe` (`commands`,
`writtenBy`), `replayedBy`, `compared`, `same`, `changed`, `absent` and, with
`--keep`, `kept`.

The replay's directory, `psytogen-drift-…` under the system's temporary
directory, is removed by the same run, whether it compared or was refused,
unless `--keep`, which keeps it only where the run prints `kept:`: a run that
fails otherwise removes it, and `SIGINT`, `SIGTERM` and `SIGHUP` remove it too,
once the line running returns, then exit 130, 143 or 129; `SIGKILL` leaves it.

Where the recipe's releases are the release replaying it, every file listed is
the project's own change. Where they are older, a listed file is the project's
change or the newer release's: the old tree, replayed by the release the recipe
names, tells which ([a project's upgrade](../topics/project-upgrade.md)).

Each of these is one line on stderr, `psytogen: drift: <why>`, exit 2:

- no `psytogen-recipe.txt` at the root;
- a line of it that is no command as the recipe writes one (a release, then
  the command's words), named `psytogen-recipe.txt:<line>`;
- a recipe whose first command is not `new`: it was begun after the project
  was written, and the commands before it are written above it by hand;
- a line after the first that is no `add`, quoted as the recipe writes it:
  the recipe is a file of the project's, so no other command of it is ever run;
- a line the command line refuses, quoted as the recipe writes it, with the
  refusal, `new` refused among them where the release is not this build's,
  and an `add` naming a root of its own (`unexpected argument "."`): the
  recipe is the project's own, so the line is edited, or `--psytogen` given,
  and drift run again; with `--keep`, a second line `kept: <directory>`.

An `add migration` is never replayed: it is run once the flow's `version` is
changed by hand, and a replay holds the flow as `add flow` wrote it. The flow's
file is then listed as changed, for its version and its entry in `migrations`,
and the files `add migration` wrote are not listed.

See also: [exit codes](../topics/exit-codes.md).
