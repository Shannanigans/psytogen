# Tables

With a reader whose list holds the server unit and a service whose
`package.json` lists `@psytogen/flow` among its `dependencies` (read, never
declared), and a schema file read or a server
(`<service.path>/src/wiring/server/app.ts`), `check` compares the shape the
engine requires, every table of `@psytogen/flow/schema`'s `requiredTables` and
`derivedTable(<t>)` for each
table of each declared read model kept `inline`, `after` or `snapshot` but a
child table, one another of its tables relates to by a key in the schema as read
(a relation a column holds alone makes no child), with the schema file
`<service.path>/prisma/schema.prisma` as the server unit reads it (a table by
its `@@map`, else its model's name;
a column by its `@map`, else its field's;
the primary key `@id` or `@@id`;
each `@unique`, `@@unique` and `@@index` by its columns in order and its name,
`map:` else Prisma's default `<table>_<columns>_key` or `_idx`;
a column's type as the Postgres `data_type` its Prisma type and `@db` attribute
migrate to;
`?` nullable): each piece absent or otherwise is one `table-shape-missing` at
the schema file, `<table>[.<column>| primary key| unique <name>|
index <name>]: <expected> expected, <found, else none> found; the engine
requires it`, the store's `verify` rule (a schema file absent beside a server
lacks the table; anything extra passes).

The server unit names every table, relation end, cascade, write and read by its
database name (`@@map`), a declaration naming a model's name resolved to
it too, and the manifest `map` writes carries every such name as the table's
database name: a module's, an entity's and a read model's `tables`, each list
in its order, a table it names twice once, so the page, the diff and the
engine's shape (a read model's child table) read the table the check found, a
table two modules reach listed by both (a table two modules, or two read
models, list by one name in the declaration as written is refused);
with `--reader none`, or no schema read, as written;
a table is a model of the schema, never declared: its kind read, derived when
a read model's `tables` names it, else facts when an entity's does, else
stateful, so `new`'s `facts` reads facts and better-auth's four stateful, its
`columns` its model's fields in order, a field whose type is a model none, each
`{ name, type, optional?, list? }`, `name` its column (`@map`, else the field's
name), `type` the Prisma type as written, `optional` and `list` where it is
written with `?` or `[]`, its
relations the schema's, a relation a column holds alone, with no key, stated
beside the column by a note, a line `/// relation: <Name>` directly above it
in its model, `<Name>` a model's name, else a table's: recorded on that table
as `{ to: <the column's table>, cardinality, held: "column" }` (`held` absent
for a key's relation), its
cardinality read from the column's keys, `1-1` when the column alone is its
model's primary key or a unique key, else `1-n`, and drawn dotted
(`stroke-dasharray="1 3"`, `data-held="column"`, the title
`held by a column, no key`), moved one text line beside a key's line between the
same two tables, counted in the caption as `N relations, M by column` and marked
`<to> (<cardinality>, by column)` in a table's `relations`;
a note naming no model or table, in another form (a cardinality written after
the name among them), above a list field, a field whose type is a model or that
carries `@relation`, or a column a relation's `fields: [..]` names, with no
field after it in its model, outside a model, or one of two or more above one
field, and a line `// relation: …`, is one unread-text line each, its own line,
and draws nothing; a note on a table no declared read model keeps is
`relation-noted`, once per noted table and the table it names, at the schema
file: a read model's table alone holds a relation by a note, any other states it
with `@relation`;
a `model` block never closed (the file ends inside it) is its opening line, one
unread-text line, and no model: no table, no column, no delegate and no owner's
concern;
every entity `add entity` writes is kept in `facts`, and a declared table name
no model of the schema matches (a module's, an entity's or a read model's
`tables`, an exception's `table`) is `table-not-found` at
its file, a deviation under the check `declared`, exit 1, compared only when the
server unit looked for the schema;
every model of the schema belongs to exactly one declared module, named in that
module's `tables`: an entity's `tables` says where its facts are kept and owns
nothing, and a read model's tables are its own module's `tables` (a read model
listing a table its module does not list is refused);
each name a module's `tables` lists resolves to one table, the table of that
database name, else the table of the model of that name, as the kind rule reads
it: a table no module's names resolve to is `table-unowned` at the schema
file, `<schema file>: table "<name>"
belongs to no module; list it in the tables of the module that owns it`, and a
table two or more modules' names resolve to is `table-owned-twice` there,
`<schema file>: table "<name>" is owned by modules "<A>" and "<B>"; a table
belongs to one module` (the modules sorted;
three `"<A>", "<B>" and "<C>"`), each a deviation under the check `declared`,
exit 1, once per table, compared when the server unit looked for the schema
(`--reader none` compares none), and a table two modules list by one name, or
one module twice, is one line, exit 2, naming the second's `module.ts`;
a write read (not a `cascade`, the schema's) in a file a declared module covers,
against a table exactly one other declared module owns, the table resolved as
the owner rule resolves it, is `write-outside-owner` at the write's file,
`write-outside-owner <file>: module "<A>" calls <op> on <table>, which module
"<B>" owns`, a deviation under the check `declared`, exit 1, compared when the
server unit looked for the schema; a write in the file its table's
read model declares as its `rebuild` needs no excuse, a table no module owns or
two do is `table-unowned` or `table-owned-twice` and not compared here, and a
write in a file no declared module covers (unmanaged code, a client's file, a
file nothing covers) is no deviation but counted by `check` as
`writes from unmanaged code: N`, each named under it, `<file>: <op> on <table>`
([check](../commands/check.md));
`settings.exceptions` (`{ table, op, file, why }[]`) holds an excused write on a
table of any kind, its `op` one the reader reads (`create`, `update`,
`upsert`, `delete` or `cascade`): a write that is `facts-mutated` or
`write-outside-owner`, or both, is excused by an exception of its table naming
its op and file, one entry excusing both, counted under `excused writes` with
its `why`; an exception is used only when it excused one, so one that matches a
write needing no excuse (a statement its repository function stages, a
projection's) is `exception-unused`, on a table of any kind.
A second exception for one op and file of a table is refused, exit 2, by every
command that maps the project, `<psytogen.ts>: settings.exceptions[<n>]: table
"<table>" declares a second exception for <op> in <file>`; so is a schema whose
datasource is no declared store's name, `<schema file>: the datasource "<name>"
names no store <psytogen.ts> declares; declare it with defineStore`.

In a project with `add gdpr`, a table with a field marked `person(…)`
([declarations](declarations.md)) whose rows no entry of `holdings` erases is
`table-unheld` at `modules/Erasure/holdings.ts`, once per table, naming its
marked fields and the entry to add, a deviation under the check `declared`, exit
1: no export shows its rows, and they outlive an erasure unless a cascade takes
them, so a table emptied by a cascade alone is told of too
([a project's GDPR support](project-gdpr.md)). An entry holds each table its
`erase`, a repository function, deletes from or updates, as the reader reads it,
whatever the entry's name; one it only inserts into is not held. Which rows it
takes is not read: an `erase` deleting by another column, or every row, holds
the table too. The map says which, `heldBy` on the table, in its JSON, on its
panel and in `diff`. No line is told of what an erasure reaches without an entry
of its own: a read model's table, folded again from its emptied facts, and what
a stream holds; nor of a person's rows no mark tells of. No table is told of
where `holdings` is outside its form or an entry's `erase` is not read whole,
each a line of the `holdings` form instead ([readers](readers.md)), nor in a
project with no such file. No opt-out silences any of these lines; a table whose
rows are nobody's has its mark taken off.

A write neither `facts-mutated` nor `write-outside-owner`, in a file a declared
module covers, compared when the server unit looked for the schema, is in its
one place or one deviation under the
check `declared` naming it: on a read model's table, its projection,
`<module path>/readModels/<name>.ts`, or a `delete` in its `rebuild`, else
``write-misplaced <file>: <op> on <table> is made outside its read model's
projection; write it in <projection>``; on a facts table none,
``write-misplaced <file>: <op> on <table> is made outside the engine; append
it in a repository function with stage(…)``; on any other, a statement a
repository function stages, ``stageStatement((sql) => sql`…`)``, else, when a
repository function's walk makes it, ``write-at-once <file>: the repository
function <name> makes <op> on <table> at once; stage it: stageStatement((sql)
=> sql`…`), its parameter unannotated``, and otherwise ``write-misplaced
<file>: <op> on <table> is made outside a repository function; stage it in
one: stageStatement((sql) => sql`…`)``. An exception of its table, op and file
excuses either. A statement under a tag the reader does not read (a store cast
inline) stays one line of unread text, naming the form ([readers](readers.md)).
A write made on the database client itself, `prisma.<model>.create(…)` or
`pool.query(…)`, outside a repository function's walk is no write read: the file
that takes the client is counted under `files taking the database client`
([readers](readers.md), *Files taking the database client*).

## Inline projections

A write reached from a function a module's registration lists in `inline`
(`export const registration = { inline: [projectX] }`) is `inline`, and any
other is written after, which the checker compares with each read model's
`kept`. A projection listed in an append's own call, a member `append` given an
object literal whose `inline` array holds anything but a spread, is one line of
unread text naming the registration's list.

A statement is a tagged template under the tag of `@psytogen/flow`'s store,
whatever its name (a value annotated `PostgresStore["sql"]` or a same-file
alias of it, the member `sql` of a value annotated `PostgresStore`, the
unannotated parameter of the function given to `stageStatement`, its write
`staged`, or that of the function given to `query`); any other tag is no
statement, and a write or a read of a table of the schema under it is one line
([readers](readers.md)) and, in a repository function's reach, a stop. A
database client's call (Prisma's delegate calls and
raw SQL) and a statement given as text to `.query(…)`, `.execute(…)` or
`.unsafe(…)` are no statement: read by spelling, each is a stop in a repository
function's reach and nothing anywhere else, never a write or a read
([readers](readers.md));
the reader reads a statement's `INSERT INTO`, `UPDATE` or `DELETE FROM` naming a
table of the schema as a write on it, and a
statement starting `SELECT`, or
starting `WITH` and holding none of `INSERT`, `UPDATE`, `DELETE`, `MERGE`,
`TRUNCATE` and `COPY`, as a read of each table of the schema a `FROM` or a
`JOIN` names, its strings (`'…'`, `E'…'`, `$tag$…$tag$`) and comments blanked
first, a quoted name as written and a bare one lower-cased, `ONLY` and a
schema's prefix dropped, a CTE's name, a name no table holds, a call, a
subquery's parenthesis (the subquery read through its own `FROM`), a hole and
the `FROM` of `IS DISTINCT FROM`, `EXTRACT`, `SUBSTRING`, `TRIM` and `OVERLAY`
passed over, a later name of a comma-separated `FROM` list not read, and
`INSERT … SELECT`, `UPDATE … FROM` and `DELETE … USING` writes of their target
alone. A write it cannot read under the store's tag is a form's line
([readers](readers.md), *Outside the form*): naming no table of the schema, or a
table qualified by a schema not `public`, `table` (add the table to the schema,
or opt the place out where another system owns it, the map then drawing the
place opaque and its table nowhere); qualified by `public`, or starting `WITH`
that writes (a row lock's `FOR UPDATE` no write), `MERGE`, `TRUNCATE` or `COPY`,
`statement` (write it as single `INSERT INTO`, `UPDATE` or `DELETE FROM`
statements staged in one run, which commit together: a `MERGE`'s upsert `INSERT
INTO … ON CONFLICT … DO UPDATE`, a `TRUNCATE` a `DELETE FROM` with no `WHERE`, a
`COPY` a multi-row insert), which no opt-out marks; a hole for its verb or
table, one line naming no form. The reads: `check --format json` writes each as
`reading.tableReads`, `{ table, file }` and `handed` when the statement is under
the tag `query` or `stageStatement` hands its function, by file, table, then
`handed` (absent first), each once, absent when none (the check output, never
the manifest); the service a surface offers reaching one
gives the surface a `TableRead` in `reading.reads` at the statement's file, and
the page draws a table's `reads sighted`, the files, each once, after its
`writes sighted`, only when one reads it, then its `functions` and `services`,
each `<Module>.<name> (reads)`, `(writes)` or `(reads, writes)` whose map entry
names the table, only when one does; a statement's read, in a file a declared
module covers, the schema looked for, is in its one place or one deviation under
the check `declared`: in any read model's projection, whatever its table; on a
facts table, ``read-misplaced <file>: a read of <table> is made outside the
engine; read it in a repository function with load(…) or in a read model's
projection``; in place when `handed` and any declared module's repository
function's walk reads that table at that file, nothing declared; otherwise
``read-misplaced <file>: a read of <table> is made outside a repository
function's query; read it in one: query((sql) => sql`SELECT …`)``; no exception
excuses a read, and a read in a file no declared module covers is not compared;
with a schema read, each service is walked from the repository functions its
steps call ([the service layer](the-service-layer.md)), and no surface's handler
is: `check --format json` writes `reading.handlers`, one entry per surface
offering a service, its service's walk, and for the MCP endpoint and the sign-in
mount ([readers](readers.md)), `{ surface, binding, file, services?, writes,
reads, stops? }`, by surface, binding and file, absent when there is none,
which the supplier turns into each declared
surface's `writes` and `reads` ([declarations](declarations.md)); a repository
function is read in its one form, its reach its function and each top-level
function or object literal of the project its code names, called or not, in its
file or through a named relative import, and that no local binds where it stands
(a name a local binds is that local, read where it stands), each once per walk,
a call of a repository function of its own file and a name bound to a
`Context.Reference` of `effect` whose `defaultValue` returns one followed into
that function; `writes` `[]` for a walk that wrote nothing, each a statement
under the store's tag on a table of the schema, `{ table, op, file }` at its
call's file (`staged: true` under `stageStatement`'s
tag), better-auth's mount, `{ library: "better-auth", file }` at the call's file
([readers](readers.md)), or an append, `{ append: true, file }`: a call of
`stage`, `stageStart`, `stageSignal` or `stageRead` imported from
`@psytogen/flow`, a service's `deliver` step at its file, or a call of
`erasePersonStreams` imported from `@psytogen/runtime`, each of these two
`message: true`, by file,
an append first, then a library's, then table and op, each once; `reads` `[]`
for a walk that read nothing, each a statement's read of a table of the schema,
`{ table, file }` at its call's file, better-auth's mount,
`{ library: "better-auth", file }`, or a read of the engine's journal, `{
journal: true, file }`: a call of the member `load`, `subscribe`, `highest`,
`highestOfKind`, `noLaterThan`, `instance`, `instances`, `waitingFor` or
`waitingCount` of the store: a
value annotated `Store`, `PostgresStore` or `StoreReads` of `@psytogen/flow` (or
a same-file alias of one), a call of a function of the project so annotated,
or `yield* JournalStore`, or a call of
`rebuildReadModel` imported by name from `@psytogen/flow`, or of `outboxOf`
or a person's inbox read, `inboxPage`, `readUpTo` or `unread`,
`message: true`, by file, a journal
read first, then a library's, then table, each once; `stops`, absent when none,
each `{ file, text }`, the first line of where the reach met a name leading to
the project's own code it does not read: a top-level class, a namespace, a name
bound to `new` of a class of the project or to a call of a function of the
project, and, through a named relative import, a service, gateway or repository
function of another file, or a name its file declares read the same way; a
default or namespace import of a relative file, a named one of a file the reader
does not read, or of a name that file neither declares nor re-exports from a
package; or of a call that writes outside the form: a call of `.query(…)`,
`.execute(…)` or `.unsafe(…)`, whatever its receiver, a database client's call
([readers](readers.md)), or a call of `append` or `fork`, the store's
writes, on any receiver but a package's import (`Array.append` of `effect`),
read by spelling as `.query(…)` is, so a store the reader does not follow
(another file's value or alias, a function's return not annotated, a parameter
not annotated) never writes unseen; or of a tagged statement under a tag that
is not the store's that starts as a write or reads a table of the schema. A
repository function its reach stops in
is outside its one form: its reads and writes unread, and its file one line of
the `repository` form, `outside-the-form <file>: the repository function <name>
reaches <first line>`, at the first such function of the file
([readers](readers.md)). A package's name, a name its file declares as data or
another value (a schema such as `Fact`, a constant), a parameter, a local and a
global are no stop; a read model kept `inline`, `after` or `snapshot` none of
whose tables has a write read is counted by `check` as `read models unwritten:
N` and named under it, a warning that leaves the exit code alone;
