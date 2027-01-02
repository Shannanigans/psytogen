# The add commands

What `new` and every `add` share.

## A module is the project's own

*From [new](../commands/new.md):*

a module `new` or an `add` writes is the project's own from then on: a command
recognises its own output on a second run and never regenerates a file the
project changed, each thing it writes known by its key (read by parsing
its file with `oxc-parser`, whatever its layout, comments or line width: a
property by its name in its object, a declaration by its exported identifier, an
import by each name it binds and its source, a list entry by the name or string
naming it, a schema model by its name;
one present is left alone, never rewritten, and an import is made only with a
block that uses it;
a key present without the command's own thing (`add flow`'s and `add
agent-type`'s `flows/<name>.ts`, `add module`'s `module.ts` holding `//
psytogen:module-tables` once, a surface's, a page's, a command's, an eval's or a
read model's declaration, `add agent`'s `configuration.ts`, `add corpus`'s
`retrieval.ts`, `add client`'s declaration of the client, a flow's `migrations`
entry with no file of `add migration`'s) is another's, refused, writing
nothing;
a service's file (`backend/src/modules/<Module>/services/<name>.ts`, which
`add service` writes and `add surface` writes while absent when it names none)
is the module's once written: a later `add service` of the name skips it and an
`add surface` offers it as it is, never rewriting it, and so is a gateway's
(`backend/src/modules/<Module>/gateways/<name>.ts`, which `add gateway` writes);
a declaration of its own naming another `name` or `module`, or kept another way
than the options give, refused naming both;
a file that does not parse refused, naming it);
once an `add` (or `new`) has written, with the project's own Biome
installed (`node_modules/.bin/biome` under the project root, never Psytogen's
copy, so a project is formatted only by the version and configuration it pins),
the files it created or inserted into, of the kinds Biome reads (JavaScript,
TypeScript, JSON, CSS), are formatted from the root by
`biome check --write --linter-enabled=false --no-errors-on-unmatched <files>`,
formatting and import organising under the project's `biome.json`, no lint fix,
its output not shown;
Biome failing (a file the engineer left unparsable) prints one line after the
others, `not formatted: run pnpm exec biome check --write <files>`, exit 0
still;
Biome is handed the environment whole;
before `pnpm install` nothing runs, the hand layout at 80 columns stands and
each name's limit for that layout holds (module 16, surface 32, page 12, flow
26, read model 3 to 18), its refusal ending
`; run pnpm install first and the name is taken`, every command taking a module
or a flow asking it with what the command line found of the formatter.

## A migration of the database

A migration `new` or an `add` writes opens with `BEGIN;` and ends with
`COMMIT;`, put there as the file is written. Prisma sends its statements one by
one, so without them one that fails leaves what those before it made; with them
it is undone whole, and [`psytogen plan --why-failed`](../commands/plan.md)
says why it failed. Its first statement, a `DO` block, ends Prisma's record of
the migration in the same transaction, by which `psytogen plan` knows whether
one that failed left anything (*What is left of a migration that failed*). It
does nothing in a database without Prisma's table, a test's among them, and
refuses to go on where Prisma has no record of that migration begun. It names
the migration's directory, so one renamed before any database has it is renamed
there too.

`pnpm --filter ./backend db:migrate --name <name>` writes an engineer's own the
same way. It is `backend/migrate.ts`: Prisma writes the migration by `prisma
migrate dev --create-only`, the script puts the lines round it, and Prisma
applies it. With `--create-only` it stops before that, for you to edit between
the lines, and `db:migrate` alone applies it; Prisma's own last words there,
which advise `prisma migrate dev`, are left out. Where the schema asks for
nothing new it leaves no file, and where it asks for a migration and no name was
given it says so and leaves none. One that fails is told, and marked, as in a
deploy. A migration that must run in no transaction, `CREATE INDEX CONCURRENTLY`
and its like, stands in a file of its own without any of the lines. `prisma
migrate dev` run by itself writes none, and `psytogen plan` names one to apply
that lacks them.

## A project with no server

In a project with no server (no `backend/src/wiring/server/app.ts`, as
`psytogen new --no-server` writes it) an add that needs a server or a journal is
refused before anything is written, in one line, exit 2:
`psytogen: add <kind> is refused, nothing written: this project has no server
and keeps no journal (no backend/src/wiring/server/app.ts); its one host is the
command runner`. Every add is refused so but `module`, `service`, `gateway`,
`surface` with `--binding command`, `port`, `adapter`, `template` and
`ways-of-working`; `add entity` is refused, an entity's facts being a journal's.
There `add module` writes no router, and the first command's runner hands every
command `noJournal`.

## Where an add runs from

Every `add` but `ways-of-working` runs from the project root or from inside the
service, as `check` and `map` do: with no root given, or a root given that holds
a `psytogen.ts` whose `service.path` it ends with, the root is that service and
its project root is found, so `psytogen add module Stock` from inside `backend/`
writes exactly what it writes from the root, and prints its paths as from the
root. On a terminal (stdout a TTY) every line an add prints is cleaned, each
control character U+FFFD (the [design language](design-language.md)'s rule);
piped, as written. The service's `psytogen.ts` is read as text for its
`service.path`, as an add reads every file it finds by its keys, so from inside
a service not yet installed an add writes exactly what it writes from the root;
a service whose `path` is not a string written in an exported `service` object
(the form `new` writes) is imported for it, as `check` imports it, and when that
will not load the add is refused in one line naming the file
(`psytogen: Cannot find package '@psytogen/mapper' imported from
./psytogen.ts`), exit 2. `check` and `map`, which read the declaration whole,
still need the install from anywhere. `add ways-of-working` needs no service and
is never re-based.

## Anchors, briefing bullets and line endings

*From [add module](../commands/add-module.md):*

an anchor is a whole line the generator wrote, its trimmed text
`// psytogen:<name>`, or in Markdown `<!-- psytogen:<name> -->`, or as a child
in JSX `{/* psytogen:<name> */}`, or in YAML (`compose.yaml`, whose comments
start with `#`) `# psytogen:<name>`, the four forms counted together, and a
refusal or a line to add by hand names the anchor in its file's form;
every anchor a command inserts at is checked before it writes anything, and one
absent (the file missing, or the marker there zero times or more than once)
refuses it, exit 2, `psytogen: add <kind> is refused, nothing written: <file>
holds no single <mark>`, each such marker named;
only a briefing bullet, when no briefing holds `<!-- psytogen:runtime -->` once,
and a client's lines in `compose.yaml`, when the file holds no
`# psytogen:client-volumes` or `# psytogen:client-ports` once
([add client](../commands/add-client.md)), are printed to add by hand, and in a
project deployed on Railway a setting `.railway/railway.ts` cannot be given;
a variable an add names in `.env.example` is named in that file too, at its
`// psytogen:settings` ([add deploy](../commands/add-deploy.md));
a file a line was inserted into counts as written, never skipped;
a bullet inserted at the briefing's `<!-- psytogen:runtime -->` is known by its
lead, its first line's `- <lead>:`, and one the list above the anchor holds in
other words, or more than once, is replaced where the first stands, its lines
and all, the file counted as written and
`replaced in <file>, its words changed: <lead>` printed;
each line inserted takes the file's own line ending, read from its first line
break (`\r\n` or `\n`;
a file with none, `\n`), and the file is written with that one ending on every
line, so a CRLF briefing stays CRLF and one an earlier insertion left mixed is
made whole;
`backend/package.json`, when a command writes into it, keeps its own line ending
the same way, and a file a command reads for a line (`.gitignore` under
`add eval`, a briefing's `## Read in this order` under `add ways-of-working`) is
read by its lines whatever their breaks.

Each bullet a command inserts is short and ends with its `Detail:` line, two
spaces in, which names the topic of this reference holding the rest of its part
as `pnpm psytogen <topic> --help` (a project's flows, evals, read models,
commands, agents, agent types, retrieval, SEO, MCP provider or client).

## A project formatted its own way

An add edits a file whatever trailing commas, quotes and semicolons the
project's formatter keeps. Where the item above an anchor ends in no comma, the
insertion gives it one, a comment after it left where it is. What an add reads
of a file (a key, an import, a client's base, a rule's form, a service still as
an add wrote it) it reads in either quote. Each line goes in as Psytogen writes
it, and the project's own Biome then puts the file in the project's format; so a
project with another formatter, or before its install, holds the new lines in
Psytogen's format until it is formatted.

No add writes a file that does not parse. An insertion a file would not parse
with, its anchor moved to where the lines do not belong, is refused before
anything is written, exit 2: `psytogen: add <kind> is refused, nothing written:
<file> holds no place at its psytogen:<name> for the lines to insert there: the
file would not parse with them`.

## The recipe

`new` and every `add` that writes a file append one line to the project's
recipe, `psytogen-recipe.txt` at its root: the release that ran the command,
then the command. It holds the commands run, not what the project is. The file's
first line, written when it is created, is a `#` line saying what it holds and
naming this topic; a project written before the recipe was kept gains the file
at its next command, without the commands before it. The release is the version,
`+` and the first 12 characters of `psytogenBuild`, as the map names a tarball
of `vendor/psytogen/`: `new` names the release it copies or its own, an add the
command line running it; Psytogen's checkout, holding no build, names the
release the project holds where its command line and generator are that
release's files, as `new` tells a release of its build, and its version alone
elsewhere. The command is the words typed but the root, then each option given,
in one order whatever the order typed, every value of one given more than once,
but `--dir` and `--psytogen`, so no line names a place on the machine; an option
not given is not written, nor its default. A word holding a character outside
`[A-Za-z0-9_./-]` is in single quotes, a quote within written `'\''`, as `new`
writes its `cd`, so a shell reading the line hands the command each word as
typed. The line counts as written and takes the file's own line ending. A
command refused or failing, or one that writes nothing (a second run, or `add
ways-of-working` on a project `new` wrote), adds none.

The recipe is the project's own, committed and edited by hand like any file;
`check` and `map` do not read it. `psytogen drift` replays it beside the
project, `new` then each `add`, no shell, by the command line running it, and
lists each file the replay writes that the project changed or lacks
([drift](../commands/drift.md)). Replayed by the release it names, it writes
the project as the commands wrote it on a project nobody edited between them,
byte for byte but each migration's directory, named by the second it was
written: kept (`--keep`), the old tree of an upgrade
([a project's upgrade](project-upgrade.md)). A line naming a name past the
hand layout's limit was taken after the project's install, and replays after
`pnpm install`.
