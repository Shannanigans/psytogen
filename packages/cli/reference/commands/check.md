# `psytogen check`

## Usage

```text
  psytogen check [root] [options]  run the extractor, the reader and the
                                   checker; print every deviation with its
                                   detail

check:
  --format <format>     text | json; default text
  root, --service, --include, --external, --reader, --out
                        as psytogen mapping-options --help prints them
  the text opens with the reader that ran, the code's form (reader: <name>)
  exit 0 no deviation; 1 a deviation; 2 refused, one line on stderr
```

## Reference

`check` and `map` run from the project root or from inside the service: with no
`--service`, a root holding a `psytogen.ts` whose `service.path` it ends with is
taken as that service and its project root is found;
where they do not agree, the error adds
`run it from the project root, the directory holding <path>`;
a `psytogen.ts` in the root given that will not load is refused in one line
naming it relative to the working directory, `<file>: <its first line>` (unless
that line names it already), as `versions`, `eval`, `view`, `trace` and
`history` refuse one, and a declaration file the extractor loads that will not
load (a generated project's `backend/psytogen.ts`, a module's convention file)
is refused the same way, named relative to the project root.

Whatever the reader, two or more declared modules that import one another in a
loop, two (`A` imports `B`, `B` imports `A`) or more (`A`, `B`, `C`, `A`), are
one `module-cycle` a loop, naming its modules and each import between them with
its files, at the first of those files, exit 1; a module's imports of its own
files are never one ([declarations](../topics/declarations.md), *The
manifest's read fields, imports and facts*).

Whatever the reader, a declared eval whose cases `readEvalCases` will not list
(a file under its `cases/` that is no case, a link or a directory among them,
an outcome of no case or an empty one, a `cases` that is no directory) is one
`eval-cases-refused` at its `cases/`, its message the line `psytogen eval`
refuses it with, its paths from the root, under the check `evals-declared`,
exit 1 ([declarations](../topics/declarations.md), *Evals, a fact's
evolution and templates*).

With a reader, an agent type's escalation path that it throws at start on, of a
tool it does not offer or of no rung, and a rung of one that a request for its
tool cannot notify, by who may answer it as the map draws it, or that is
neither `user:<id>` nor `role:<name>`, are each one `rung-unreachable` at the
agent type's flow file, its line naming what to write, under the check
`surfaces-declared`, exit 1 ([declarations](../topics/declarations.md), *What
`check` looks for*); a rung is never refused at start, only when a person asks.

The text counts four lines no deviation holds, each always printed and
each line under it named: after `undeclared in unmanaged code`,
`access unread: N`, each
sighting and page a reader read for which it read no access (the reader being
honest, [access](../topics/access.md)), `<file>: <name> (<binding>)` with
` · builder: <name>` when the reader kept the guard's name, a page
`<client root>: <name> (page)`, then `: ` and the binding's one form of a gate
([access](../topics/access.md)), counted only when a reader ran; after
`excused writes`, `writes from unmanaged code: N`, each write (not a `cascade`)
read in a file no declared module covers, unmanaged code, a client's file or a
file nothing covers, `<file>: <op> on <table>`: unmanaged code is counted, never
checked ([tables](../topics/tables.md)); and after it
`callers written in code: N`, each caller the project's code writes in place
instead of taking one from a surface, `<file>:<line>: <source> as <who>`, a fact
to know and no fault, so no opt-out silences one
([readers](../topics/readers.md), *Callers written in code*); and after it
`files taking the database client: N`, each file that takes the client itself
and so reaches any table, `<file>: <what> of <where>`, or `pg`, the driver,
as much a fact ([readers](../topics/readers.md), *Files taking the database
client*).
`--format json` writes them as the
report's `accessUnread` (`{ file, name, binding, builder? }`, `binding` a
surface's or `page`), `unmanagedWrites` (`{ file, table, op }`), `callers`
(`{ file, line, source, as }`, or `{ file, line, unread }`),
`databaseTakers` (`{ file, takes }`, `takes` a list), and
`excusedLines` (`{ file, form, text }`), each line an opt-out excuses
([readers](../topics/readers.md), *Outside the form*), each absent when empty;
the output still version 1.

With a reader that sights a service
([the service layer](../topics/the-service-layer.md)), `--format json` writes
the reading's `services`, each with its body's `steps`, each
dependency by its name and file, and what it admits, `admits`, each
flow's `steps` the same way, each sighting's and each command's `offers`,
each flow's offered services, `{ name, file }` beside its tools' names, an
agent type's `rules`, the tools its `RULES` names, and each handler's `services`
and `via`, and the reading's `repositories`, each repository function a
non-test file defines with its own walk's `writes`, `reads` and `stops` (a
staged statement's write carrying
`staged: true`), carry what was read. The reading's `clients` are the declared
clients' paths whose code the reader read the pages of, absent when none: a
page declared by another client is neither found nor missed.

With the reader none, `--format json` writes the report's `notRun`: the checks
that compare what a reader reads (`surfaces-declared`, `facts-not-mutated`,
`read-models-kept`, `flows-declared`, `page-tools-resolved`,
`templates-declared`, `ports-contracted`), absent when a
reader ran. `map` and its page draw each as not run unless a deviation fails
it, and `diff` compares no port's `ports-contracted` mark on a side that
did not run it. The text output's first line, `reader: none · imports and layers
checked, no other code read`, already says so; the exit code is as ever.

A form deviation (`outside-the-form`) fails unless an opt-out lists its file
([readers](../topics/readers.md), *Outside the form*). The unread text, the
unresolved imports, the sightings undeclared in unmanaged code, the sightings
and pages read with no access, the writes from unmanaged code, the callers
written in code and the files taking the database client are printed and
counted; they change no exit code.

The text ends with coverage twice: `coverage: M/T = x`, the tree's T files
and the M of them under a declared module or client, then `coverage,
opted-out files not counted: (M − O)/T = y`, O the managed files an opt-out
lists. `--format json`'s `coverage` holds `managed`, `total` and `optedOut`;
`modules` and `clients`, each declared one by name with its `managed` files and
the `optedOut` among them, a file counted once, in its most specific
declaration; and, only where the manifest lists an unmanaged module,
`unmanaged`: each such module's name and the files it covers, every file of
the tree whose most specific declaration it is, a sighting in it or not,
sorted, so the view counts what each holds; never an empty list, the output
still version 1. The counts are the check's, not the manifest's, so `diff`
prints no line for a file added; an opt-out's line is in
[readers](../topics/readers.md).

On a terminal (stdout a TTY, no `--out`, the text form) the lines are painted
([design language](../topics/design-language.md)) and every string of the
project they print (a name, a path, a message, an unread text)
is cleaned first, each control character U+FFFD, an unread text cut to its first
line before;
JSON on a terminal has each character a terminal would act on and JSON leaves
as it is (U+007F, a C1 control, a bidirectional or zero-width character)
written as its `\u` escape, the value the same;
piped and under `--out` every byte is the data's, as is the exit code.
Stderr is never painted; on a terminal each line written to it is cleaned.

See also: [mapping options](../topics/mapping-options.md),
[settings](../topics/settings.md), [readers](../topics/readers.md),
[declarations](../topics/declarations.md), [tables](../topics/tables.md),
[access](../topics/access.md), [the walk](../topics/the-walk.md),
[exit codes](../topics/exit-codes.md).
