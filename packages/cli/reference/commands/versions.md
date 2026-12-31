# `psytogen versions`

## Usage

```text
  psytogen versions [root] [--database <url>] [--format text|json]
                                   each module's fact kinds with the count of
                                   the journal's facts at each version, and
                                   each flow's open instances at each, with
                                   those that failed at an older one; exit 1
                                   when the upcasters cannot read a fact

versions:
  root                  as check's: the repository root; default "."; a root
                        inside the service is re-based to its project root
  --database <url>      as trace, the root's .env read where the project has
                        a journal
  --format <format>     text | json; default text
                        text: one line per kind of each module whose facts.ts
                        the check read, <Module>.<kind> · current <N> ·
                        version <v>: <n> facts[, unreadable] · ..., then the
                        counts; one line per flow, <Module>.<flow> · current
                        <v> · version <v>: <n> open[, <n> failed][, not run
                        by this code, a migration <how>] · ..., under it the
                        failed of each version but the current by id, then
                        the counts; json: the same tables, keys sorted
  a version is unreadable when it is above the kind's current version or an
  upcast["<kind>@<v>"] is missing on the way to it; a kind no module's
  facts.ts names is not listed. The other options do not apply to versions
  exit 0 every version readable; 1 one its upcasters cannot read; 2 refused
```

## Reference

`versions [root] [--database <url>] [--format text|json]` reads the journal's
facts once (`@psytogen/flow`'s `factVersions`, `GROUP BY kind, version`) and
writes, for each declared module whose `facts.ts` the check read, each kind it
names (its entity's `Fact` kinds as read and its `versions`' keys) with the
count of facts at each version, a version the module's chain cannot read to the
current one (above it, or an `upcast["<kind>@<v>"]` missing on the way) marked
`unreadable`:
text one line per kind,
`<Module>.<kind> · current <N> · version <v>: <n> facts[, unreadable] · …`, then
`kinds: K · facts: F · unreadable: U`, or canonical JSON;
exit 0, 1 when one is `unreadable`, 2 with no database or one that cannot be
read;
the database as `trace`'s, the project mapped first and its `.env` read only
where the map holds the engine's facts table (`hasJournal`), never printed;
a kind no module's `facts.ts` names, the engine's among them, is not listed.

After the facts, each flow of the code, an agent type's and a delivery's among
them, is a line: the version its code states, then each version an instance open
there started at, or one failed at another version than the current did, or a
migration is stated from. The open are those that have not ended, a held one
among them and a failed one not, counted by one query on the instances' own
columns (`openVersions`, `GROUP BY flow, version`). The failed are those that
failed for good at another version than the current and have not been brought
back, one ended from outside, its state `ended`, not among them: no worker runs
one again, and [migrate](migrate.md) given its id brings it back. The last ten
to fail at each version are named, newest first, on a line of their own, the
rest counted there and listed by [view](view.md)'s Instances screen. Each flow's
are counted by one query of its rows, all of them (`failedVersions`; 100,000
failed at 200 versions: 0.9 s, one in ten of them erased). Those an erasure took
text from ([the store](../topics/the-store.md)) are counted apart, `<n> failed
and erased`, on a line that advises nothing, `failed at version <v> and erased,
which no migration takes: <ids>`, the last line then ending ` · and erased:
<n>`; the facts are read for those alone that hold a `person_erased`, or whose
inbox does. One is erased by the rule `migrate` refuses it by: its journal, or a
message to it that it has not read. The first two lines are folded here:

```text
Order.fulfil · current 2 · version 1: 12 open, 1 failed, not run by this
  code, a migration with no transform (a dry run checks its input) · version 2:
  3 open
  failed at version 1: Order.fulfil:1036; next: psytogen migrate <flow id>,
  one at a time
flows: 1 · open: 15 · not run by this code: 12 · failed at another version: 1
```

To drain version 1 is to run the command until it says `version 1: none open`,
or names version 1 no more, no migration stated from it and none failed there
([its upgrade](../topics/project-upgrade.md)). *Not run by this code* is said of
every version but the current one: a server of the older code still runs its
own. Failed instances do not keep a version from being drained. What follows is
the migration the code states from it: `with no transform (a dry run checks its
input)`, the old input handed to the new version as it stands, and whether that
takes it in no code, so `psytogen migrate <Module>.<flow>`, dry, says it
([migrate](migrate.md)); `by a transform`; or, outside the reader's form, `in a
form not read`; else `no migration stated`. A flow with an open instance that no
module holds is a line `not in the code: restore the flow, or end each`, no
worker running it: put its file back and drain it, or end each with
[end](end.md), its id on the Instances screen of [view](view.md); one outside
the reader's form is `current not read`, and no more is said of its versions
than their count. The failed of neither are read, and a flow no module holds
whose instances have all ended is not listed. In JSON they are `flows`, each
`flow`, its `module` and `current` where known, and its `versions`, each
`version`, `open`, its `failed` (`count` and the ids of `newest`) and its
`erased`, the same of those erased, where one is counted, and its `migration`
(`no-transform`, `transform`, `unread`) where one is stated. No instance changes
the exit code. A flow's version and migrations are the map's; an agent type's
version and a delivery's, with its migrations, are their packages', so for these
the module's `registration.ts` is imported, as [migrate](migrate.md) imports it,
and with it the module's `deps.ts` and everything they import; one that cannot
be is refused, exit 2. A project with neither has no such file imported. A
database without this release's own migrations is refused too, as every command
that reads the journal refuses it, exit 2, on one line:

```text
psytogen: versions: cannot read the journal: the database is not migrated to
  this release (instances.version: text expected, none found, and 1
  more); next: migrate it, in a generated project with pnpm --filter ./backend
  db:deploy, or name another database with --database
```

It is what the worker requires, `requiredTables` ([the
store](../topics/the-store.md)), each piece the database lacks or holds
otherwise counted, an index too.

The command runs the project's code, so do not run it on an untrusted branch
outside a sandbox.

On a terminal (stdout a TTY) each line of the text is cleaned, each control
character U+FFFD, and the JSON has each character a terminal would act on and
JSON leaves as it is written as its `\u` escape, the value the same (the
[design language](../topics/design-language.md)'s rule); piped, the data's
bytes.

See also: [declarations](../topics/declarations.md),
[exit codes](../topics/exit-codes.md).
