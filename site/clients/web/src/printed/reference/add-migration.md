# `psytogen add migration`

## Usage

```text
  psytogen add migration <Module>.<flow> --from <version> [root]
                                   add how an instance started at an older
                                   version of a flow crosses to its own: the
                                   function, its entry in the flow's
                                   migrations, and a test that shows it dry
                                   over the history of a real instance

add migration:
  <Module>.<flow>       the module and the flow or the agent type; its file
                        backend/src/modules/<Module>/flows/<flow>.ts must exist
  --from <version>      the older version, as the instance's journal and the
                        line that says it is left name it
  root                  as add module; default "."
  psytogen migrate runs it, never this command, a worker or a run
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

`add migration <Module>.<flow> --from <version> [root]` writes beside the
flow's file, `backend/src/modules/<Module>/flows/`, creating what is absent and
never overwriting:

- `<flow>.from-<version>.ts`, the migration, `from<Version>`:
  `migration()`, which carries every answer and the input as they stand;
  `psytogen migrate` refuses, dry too, an instance whose input the flow's
  `input` does not read, and a `transform` is then stated
  ([a project's upgrade](../topics/project-upgrade.md));
- `<flow>.from-<version>.test.ts`, which `pnpm test:unit` runs: it reads the
  history `<flow>.from-<version>.history.json` beside it, of an instance that
  version started, and, for each fact the instance stood at, shows the
  migration as `psytogen migrate` does without `--apply`, failing at the first
  where the flow's body cannot take what it is given, and where the history
  is another version's.

It inserts the entry, `"<version>": from<Version>,`, at `//
psytogen:migrations` in the `migrations` of the flow's call, and its import at
`// psytogen:imports`; a flow's file that lacks either is refused.

The older body is no longer in the code, so no history of it can be made from
the code: it is written from an instance that version started,
`pnpm psytogen history <flow id> --out <the file>`
([history](history.md)), and committed. Until the file is there the test is
skipped, shown as `skipped` with that command beside it, never as passed: a
skipped one says nothing of the migration.

Two lines by hand are printed on the run that writes the test: what the
function states, and how to write the history.

Refused with one line on stderr, exit 2, nothing written:

- no `--from`, or one that holds a character other than a letter, a digit,
  `.`, `_` and `-`, since it names the files;
- a module not added, or a flow whose file is absent;
- the version the flow's call states: change it first. An agent type's version
  is worked out as it is made, its loop's and what its options add
  (`11-memory`), and not written in its file, so naming the one it is at is not
  refused here: the files and the entry are written, `pnpm typecheck` passes,
  and `pnpm test:unit` fails wherever the agent type is made, `flow
  <Module>.<name>: migrations names its own version "11-memory"`. Take out the
  two files, the entry and its import;
- an entry for that version with no file of this command's.

The same command again writes nothing. `psytogen drift` does not replay this
command's line ([drift](drift.md)).

See also: [migrate](migrate.md), [history](history.md),
[a project's flows](../topics/project-flows.md),
[the add commands](../topics/the-add-commands.md),
[exit codes](../topics/exit-codes.md).
