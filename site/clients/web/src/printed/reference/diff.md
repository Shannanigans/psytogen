# `psytogen diff`

## Usage

```text
  psytogen diff <ref-a> <ref-b> [root] [options]
                                   the manifest at two commits and the
                                   difference from a to b, drawn as a map

diff:
  <ref-a>, <ref-b>      a commit, branch or tag; or :worktree, the working tree
  --format <format>     json | text | html; default json
  root, --service, --include, --external, --reader, --out
                        as psytogen mapping-options --help prints them, applied
                        to both sides
  exit 0 written, whatever the differences; 2 refused; 130, 143, 129 a signal
```

## Reference

*Its "as above" names the [mapping options](../topics/mapping-options.md),
printed after this file by --help --all, and [map](map.md)'s.*

```text
diff:
  <ref-a>, <ref-b>      a commit, branch or tag; or :worktree, the root's
                        working tree as it stands, read in place and never
                        written (a git ref cannot hold a colon). Each commit is
                        checked out into a temporary worktree outside the root,
                        with git hooks disabled, and removed afterwards; the
                        caller's checkout, index, HEAD and stash are not
                        touched. A ref given twice is read once, its
                        difference empty. A commit with no psytogen.ts is the
                        empty map; two sides with none are refused, one line,
                        exit 2.
                        Ctrl-C, SIGTERM or SIGHUP removes the worktrees and
                        temporary directories the run holds, then exits 130,
                        143 or 129; what a killed run left on this machine is
                        removed by the next run that reads a commit
  --service <dir>       as above; without it, each side is searched the same
                        way, and two sides that find different directories are
                        an error
  --include, --external, --reader
                        as above, and apply to both sides; what is not given
                        is filled from each side's own settings. Each declared
                        side is extracted, read and checked; a side with no
                        psytogen.ts is not checked
  --format <format>     json | text | html; default json
                        json: both manifests and the differences, each declared
                        side's check output, and, when both sides are checked,
                        what was sighted or found on one side only
                        text: + added, - removed, ~ changed, one per line,
                        then a count line; then, when both sides are checked,
                        + or - per sighting difference and a count line with
                        each side's deviations
                        html: map's page of the newer side, opening on its
                        changes: each card, connector and lane that differs
                        marked, and the Changes panel listing the lines text
                        prints but the counts, of the sightings a deviation
                        or an excused write alone; no eval held (its files
                        are read in a checkout removed once mapped)
  --out <file>          as above
```

**A flow changed, its version the same.** A flow both sides hold at one version
whose *outline*, what [plan](plan.md) compares before a deploy, differs is one
line more, under a count of them, beside the lines of its steps:

```text
flows changed with their version the same: 1
~ Order.fulfil: version 1 on both sides · no longer: timer pause ·
  wait("pause", deps.pause) · new: step pack; an instance open at it goes on
  by the newer code
```

`diff` reads no journal, so it cannot say whether one is open; `plan` can, and
stops the deploy there. Where the version was raised there is no such line, nor
of what an outline leaves out, a step's options among them, nor of an agent
type. It is in the text and on the page, on the flow's card there; the JSON has
no field for it and holds both manifests.

An adapter's prices, as [readers](../topics/readers.md) read them, are compared
by model: each whose price moved is one line, `~ adapter xai (Models) rates:
<model> <before> -> <after>`, `none` for a model one side does not price. In the
JSON it is one difference under the adapter's `rates["<model>"]`. Where a side
states no table, its rate a function or none, the line is the whole:
`~ adapter xai (Models) rates: <before> -> <after>`.

What `diff` writes of each part of the map is said with that part: commands,
ports and templates in [declarations](../topics/declarations.md), entry points
(the files each exports among them, `± <specifier> exports <file>`) and an
opted-out file, its text's hash a change of its code, in
[readers](../topics/readers.md); what its page holds and leaves out, in
[map](map.md); its settings in
[settings](../topics/settings.md).

A commit is read by the running build, its worktree holding no build of its own:
a declaration file resolves `@psytogen/mapper` through a link
`<tmp>/node_modules/@psytogen/mapper` above the worktree, and each workspace
package of the worktree named `@psytogen/mapper` (Psytogen's own
`packages/mapper`, whose declaration file resolves the name to its own package)
has each directory its `exports` point into (`dist`) linked to the running
build's when absent, so `diff` runs on Psytogen's own repository;
nothing is built and no file the commit tracks is touched, the links removed
with the worktree. Psytogen's declaration lies two levels under its root, where
no side's search looks, so its diff names it: `--service packages/cli` (without
it neither side finds one, and `diff` refuses).
The temporary directory is taken by its real path and a side's error names its
root, as given and as its real path, `.`, so a root reached through a link
(macOS's `/var`) reads `./…`.

A run that reads a commit records `run.json` (`{ host, pid, root }`) in its
temporary directory `<tmp>/psytogen-diff-<x>/` first, and first removes what a
killed run left: each `psytogen-diff-*` directory directly under the system's
temporary directory whose record names this machine and a process that is gone
has its worktree removed from the repository its record names and is deleted,
its record last: the killed run's `git worktree add` outlives it, so a removal
that fails while it still writes keeps the record for the next run and the
sweep goes on (one with no record, one that does not parse, another machine's
or a live process's is left alone);
then, only when the repository diffed lists a worktree whose path ends
`/psytogen-diff-<x>/tree` and is gone, `git worktree prune`, which drops every
registration whose directory is missing.
`SIGINT`, `SIGTERM` and `SIGHUP` while a side is read remove every temporary
worktree and directory the run holds, by the code its `finally` runs, then exit
130, 143 or 129;
Node hears a signal when its event loop turns, which a git call or a side's
mapping does not, so the run turns it after each, and a signal is heard once the
stretch it fell in returns.

`diff` never fails on what it finds: it exits 0 when its output is written, 2
on a refusal. Every difference is printed, a surface's or a page's access, what
a service admits, an approval mark, who answers a wait and who may answer an
agent type's request among them, each under its path
(`modules.<M>.surfaces.<name>.access`, an agent type's
`modules.<M>.flows["<M>.<agent type>"].approvers["<Module>.<svc>"]`); a pipeline
that wants a gate reads the JSON's `differences`.

On a terminal (`--format text`, stdout a TTY, no `--out`) each line's text is
cleaned after the lines are built and before they are painted, each control
character U+FFFD (the [design language](../topics/design-language.md)'s rule);
the sign and the indent are the command's own. `--format json` on a terminal
has each character a terminal would act on and JSON leaves as it is written as
its `\u` escape, the value the same; `--format html` on a terminal has each
such character U+FFFD, its line feeds and tabs kept. Piped and under `--out`
every byte is the data's.

A service's `libraries` is compared by name: a library its service starts or
stops using is one line, `+ modules.<M>.services.<s>.libraries.<name>` (or
`-`), its first or last one the whole list's line. Its `services` and
`gateways` are compared the same way, each by its `<Module>.<name>`: a gateway
it starts or stops reaching is one line,
`+ modules.<M>.services.<s>.gateways.<Module>.<name>` (or `-`). A module's
`imports` are compared by value and its `takes` by file, then by value: a file
that starts or stops importing another module's is one difference, added or
removed at `modules.<M>.takes["<file>"]`, and a file it takes at
`modules.<M>.takes["<file>"]["<taken>"]`.

A table's `columns` are compared by name: a column added or dropped is one
line, `+ stores.<s>.tables.<t>.columns.<name>` (or `-`), its type, `optional`
or `list` changed one line under it.

An entity's `facts` are compared by name, and each fact's `fields` by name: a
fact added or removed is one line, `+ modules.<M>.entities.<E>.facts.<F>` (or
`-`), a field the same under its `fields`, its `type` or `optional` changed one
line under it, and a version moved `~ <path>.version: <a> -> <b>`, one first
read or no longer read `+ <path>.version: <n>` (or `-`)
([declarations](../topics/declarations.md)).

A flow's `input` is compared by field: one more or one less is
`+ modules.<M>.flows["<Module>.<name>"].input.<field>: <schema>` (or `-`), one
of another schema `~ <path>.input.<field>: <schema> -> <schema>`, and an input
first or no longer read, or of another kind, one line with the whole of it. A
schema named inside a field's schema is compared by its name
([the walk](../topics/the-walk.md)).

A mark, `person(…)` or `personal(…)`, is compared by its field's path, one line
each: `+ <path>.marks.<field>: <whose>` (or `-`), under the fact, the flow, the
wait or the table holding it, `personal, of the person in by` or `names the
person`; one whose person moved `~ <path>.marks.<field>: <whose> -> <whose>`;
and whose a step's result is, `± <path>.steps.<n>.whose: <whose>`, the step's
own line unmoved ([declarations](../topics/declarations.md)).

A flow's `migrations` are compared by the version each is from: the first
stated or the last removed is one line,
`+ modules.<M>.flows["<Module>.<name>"].migrations: from <v> <how>` (or `-`),
one more or one less `+ <path>.migrations.<v>: <how>` (or `-`), and one that
crosses another way `~ <path>.migrations.<v>: <how> -> <how>`. An agent type's
drawn step, its call's text, leaves its `migrations` out.

The `requestStack` is compared line by line as `steps` are, each entry without
its `line`: an entry inserted is one `+ requestStack.<n>: <kind> <name>`, a
mount's file after it, two swapped one `-` and one `+`, an entry whose line
alone moved no difference, and a stack only one side holds one
`± requestStack: <n> entries`.

The `callers` the code writes in place are compared the same way, each one side
alone holds one `± callers.<n>: <file>: <source> as <who>`, the first a project
writes too; and so are the `databaseTakers`,
`± databaseTakers.<n>: <file>: <what> of <where>`.

The `policies` are compared by name and their versions by number: one more or
one less is `± policies.<name>: asks <asks>; version <n> from <day> (<text>)`,
its versions joined by `; `, a version
`± policies.<name>.versions.<n>: from <day> (<text>)`, and a text edited under
its old number `~ policies.<name>.versions.<n>.hash: <before> -> <after>`
([readers](../topics/readers.md), *Policies*).

The `retentions`, how long each kind of a person's data is kept, are compared by
kind, a line each: a period stated or taken off where the map listed the kind
already, or changed, is `~ retentions.<kind>.kept: <before> -> <after>`, and a
kind it did not list `+ retentions["<Module>.<flow>"]: <kept>` (or `-`)
([declarations](../topics/declarations.md)).

A service's or a flow's `steps` are compared line by line, a step inserted one
`+` and one taken out one `-`, each `<path>: <kind> <text>`; a body only one
side holds, `<path>: <n> step(s)`
([the service layer](../topics/the-service-layer.md);
[the walk](../topics/the-walk.md)).

A client's base, read from its web provider ([map](map.md)), is a difference
as any field is: moved, `~ clients.<name>.base: "<a>" -> "<b>"`; a client added
or removed whole names it, `+ clients.<name>: base "<b>"` (or `-`), one with no
base read its path alone, each a line of the page's Changes panel. A base is
where a client is served, not who may open its pages.

A page's `calls`, read ([map](map.md)), are compared by surface: a call it
starts or stops making is one line,
`+ clients.<name>.pages.<page>.calls["<surface>"]` (or `-`).

See also: [mapping options](../topics/mapping-options.md),
[settings](../topics/settings.md), [exit codes](../topics/exit-codes.md).
