# `psytogen add read-model`

## Usage

```text
  psytogen add read-model <Module>.<name> --from <Entity>
      --kept inline|after|on-read|snapshot [--tables <t>] [root]
                                   add a read model of a module's entity,
                                   declared with its derived table, its
                                   projector and its test

add read-model:
  <Module>.<name>       the module, as add module took it, and the read model's
                        name: a lower-case letter, then letters and digits,
                        at least 3 and at most 18 before pnpm install (its
                        generated lines are as the project's lint formats
                        them at 80 columns), any length after it
  --from <Entity>       required: the module's entity the read model derives
                        from, as its entities.ts declares it; a module with
                        no entities.ts is refused, naming add entity
  --kept inline|after|on-read|snapshot
                        required, once: inline, projected inside every
                        append's transaction; after, folded after the commit
                        by a follower the feeder hands what was written since;
                        snapshot, resumed from its saved row when asked;
                        on-read, computed from the module's load when
                        asked, no table. A second way of keeping one is a
                        hand edit of its kept
  --tables <t>          the one table; default the name in snake case
                        (orderSummary: order_summary). A lower-case letter or
                        "_", then lower-case letters, digits and "_", at most
                        63; not a table the engine requires, nor with auth
                        user, session, account or verification; not on-read
  root                  as add module; default "."
  needs the flow worker (add flow writes it), but for inline, which the
  append itself keeps
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

```text
  needs the flow worker (backend/src/wiring/worker/worker.ts, written by add
  flow), but for inline. Writes, creating what is absent and never
  overwriting: the module's
  readModels.ts and samples.ts while absent;
  backend/src/modules/<Module>/readModels/<name>.ts and <name>.test.ts (on the
  memory store); for a stored kind, the module's
  registration.ts, Journal's rebuild.ts and the module's service
  services/rebuild.ts (with auth its test) while absent, then its command
  rebuild offering it, as add surface --binding command writes one; for one
  kept inline or after, services/<name>List.ts (with auth its test) and
  surfaces.ts while absent. Inserts the
  declaration (defineReadModel; its table a model of the schema) at
  // psytogen:read-model-declarations in the module's readModels.ts; for a
  stored kind, the table at // psytogen:module-tables in its module.ts, the
  import, the table, the projection (inline) or the follower (after) and
  the rebuild entry and, once, rebuildOf in the module's registration.ts,
  mayRebuild once in its rule.ts, Held and next once at // psytogen:repository
  in its repository.ts, for one kept inline or after mayListAll once
  there and the query <name>List in its router.ts and surfaces.ts, the
  module's line in
  backend/src/wiring/worker/registrations.ts once; and the read
  models bullet at the briefing's <!-- psytogen:runtime -->, once (see new
  --harness). A read model declared, found by its identifier, is the same
  command again, each piece present left alone; one kept another way or in
  another table than the options give is refused, naming both. A name another
  module declares a read model under, or its own module in another case, is
  refused, naming that module: read model names are one namespace on the map,
  and two differing in case collide on a case-insensitive file system. Prints
  as add module
```

`add read-model <Module>.<name> --from <Entity> --kept <way> [--tables <t>]
[root]` adds a read model to a module, whose project has the flow worker
unless it is kept inline: its
declaration in the module's `readModels.ts`, the table at `//
psytogen:module-tables`, its projector and test under `readModels/` (a fact of
the module's kinds that no longer parses failing the fold, naming its `seq` and
kind), its lines in its module's `registration.ts` (written while absent: an
inline one's projection `project<Name>` at `// psytogen:projections`, in the
registration's `inline` list, which the map follows, so it reads what the
projection writes as written inline;
an after one's `follow<Name>`, a follower the worker's feeder hands the facts
of its module's kinds written since it last read, at `// psytogen:followers`;
its functions imported in one line at `// psytogen:registration-imports`, one
name a line when it passes 80 columns, as Biome prints it;
refused, writing nothing, when a name it imports is already imported there from
another file), the module's two lines in
`backend/src/wiring/worker/registrations.ts` once (refused, writing nothing,
when the read model is declared, found by its identifier, kept another way
or in another root table than the options give, naming both, or when another
module's declaration files declare a read model of its name, or of its name in
another case, as its own module's may, since read model names are one
namespace on the map and two differing in case collide on a case-insensitive
file system, `the module <Other> already has a read model "<held>" (<file>);
choose another name`), and the bullet once;
on a stored kind it prints `run pnpm --filter ./backend db:generate, then
pnpm --filter ./backend db:deploy, for the model <Name> written into
backend/prisma/schema.prisma: …`, since the client holds the model and the table
exists only once the project's own scripts run (an installed project's typecheck
fails on the projector's `Row` until then);
for a kind that keeps a table, also its model
`<Name>` (`id String @id`, `seq Int`, `state Json`, `@@map("<table>")`) at the
schema's `// psytogen:models`, its migration
`backend/prisma/migrations/<UTC YYYYMMDDHHMMSS>_<table>/migration.sql` as Prisma
renders the model, the table's name at `// psytogen:derived-tables` in its
module's `registration.ts` (the worker verifies `derivedTable(<table>)` of each
registration's tables with every table the engine requires,
`required(registrations)`, and
closes on a mismatch), and its integrated test
`backend/test/integrated/<Module>.<name>.test.ts`;
its projector creates no table and writes `row(held)`, typed
`Prisma.<Name>UncheckedCreateInput`, every column through the store's `sql` tag,
forward only (`WHERE "<table>".seq < EXCLUDED.seq`);
every statement the projector, its tests and its delete line write names the
table quoted, `"<table>"`, so a table named by a word SQL reserves (`select`,
`order`) is read as a table, and the map still reads each write;
the model and its migration are written once (a schema holding `model <Name>`
with the read model declared is the same command again, whatever its columns;
another holder of the name, or a model mapping the table, refused, writing
nothing);
a table is at most 58 characters, so `<table>_pkey` fits Postgres's 63;
a child table is the engineer's, never written by the command: a model whose
foreign key is the root's `id` with `onDelete: Cascade`, keyed by that id and
one its facts give, listed in the read model's `tables` and the module's, so
derived, its rows replaced wholesale in `save` (`DELETE` then `INSERT` through
the same `sql`, in the append's transaction) only when the root's row moves
forward (`RETURNING id`), with no `seq` of its own, the root's `seq` the read
model's one cursor;
a kind that keeps a table is rebuilt from its facts: `add read-model` writes,
while absent,
`backend/src/modules/Journal/rebuild.ts` (`rebuildIn(rebuilds, name)`, which
hands the entry to `rebuildReadModel`, given a module's `rebuilds`), the
module's service
`services/rebuild.ts`, whose run asks `mayRebuild` (inserted at the module's
`rule.ts`'s `// psytogen:rules`: with auth `rule(hasRole(ADMIN))`, else
`rule(anyone)`) and calls `rebuildOf(name)`, the repository function inserted
once at its registration's `// psytogen:repositories`, and, with auth, its test,
and then the module's command `rebuild` offering it (`add surface
<Module>.rebuild --binding command`), and for each such read model `rebuild:
"backend/src/modules/<Module>/registration.ts"` on its declaration (the file its
delete is written in: the check excuses a write on its tables there alone), its
projector's `rebuild<Name>` (its declaration, the module's kinds and, but for a
snapshot, its `refold`) imported at the registration's `//
psytogen:registration-imports`, its entry, its delete `DELETE FROM "<table>"
WHERE …` written there through the batch's `sql`, typed
`PostgresStore["sql"]` (imported once, with `repository`), by its name at
`// psytogen:rebuilds` in its module's `registration.ts`'s `rebuilds`, so the
module that owns the table deletes from it, and its integrated test
`backend/test/integrated/<Module>.<name>.rebuild.test.ts`, beside the module's
one `<Module>.erased.test.ts` with its helper `backend/test/erased.ts`, which
hold that its read models show nothing of an erased person
([declarations](../topics/declarations.md)), and for an inline one
prints `run pnpm command <key>.rebuild '{"name":"<name>"}' --as <an admin's
user id> after db:deploy on a database that already holds <Entity>'s facts: …`
(no `--as` without auth); the service takes every id the read model's kinds were
recorded on and every row its root table holds, in id order, in batches of 100,
each one transaction that locks its tables, root first, `IN ACCESS EXCLUSIVE
MODE`, deletes the batch's rows (a child table's by its cascade) and folds each
entity from its facts through its module repository's `next` and the projector's
`save` (a snapshot's rows only deleted, each folded again when read, its
`current<Name>` one transaction),
answers `{ entities, batches, deleted, written }`, and refuses `conflict`
what stops it, in one line naming it, a fact of the module's kinds that no
longer parses among them, its batch rolled back and those before it kept; a
name none is is refused `invalid`;
every test it writes builds its facts from the module's `samples.ts` (the
create command and the facts it leaves) and folds them through the module's
`apply` for the state it expects, so a create that takes more fields breaks none
of them once `sampleCreate` gives those fields; each `seq` it expects is
counted from the facts the samples give, so a create that leaves several facts
breaks none of them either; the command writes `samples.ts`
as `add entity` writes it where the module holds none, listed as written, and
leaves one present alone, listed nowhere; where the module's `decide` takes no
`create`, as `add flow` reads it (the agents' module, a corpus's), the file is
not written and `add flow`'s line `by hand: <samples.ts> is not written: …` is
printed, naming `add read-model`: the project writes it, `sampleFacts` giving
the facts one of its entities holds; the rebuild test compares the columns
`row` writes, so a column mapped there needs no edit of a test;
a read model kept inline or after is listed a page at a time: its file's
repository function `list<Name>(page)` reads `SELECT id, seq, state FROM
"<table>" WHERE id > <before> ORDER BY id LIMIT <limit>` and answers `{ items,
next? }`, each item `{ state, seq }`, `next` the last row's id once the page is
full, in the one page form Journal's `page.ts` holds (`PageInput`: `before`, the
`next` of the page before, at most 2,676 characters, the longest id the
journal's index takes, and `limit` from 1 to 50, 20 when not given;
`pageOf`, `nextOf`, `Paged`); its service `services/<name>List.ts` asks the
module's `mayListAll` (inserted once at its `rule.ts`'s `// psytogen:rules`,
with `LIST_ALL_REFUSED`: with auth `rule(hasRole(ADMIN))`, else `rule(anyone)`)
and is offered by the tRPC query `<key>.<name>List` (`protectedProcedure` with
auth, else `publicProcedure`) at its `router.ts`'s `// psytogen:procedures`,
declared in its `surfaces.ts`; a name whose `<name>List` the module's services,
router or surfaces already hold is refused, writing nothing, `the read model
name "<name>" is refused: <file> already holds <name>List, the service listing
it`; a snapshot's rows and an on-read one are read by id, never listed; an
on-read one's `read<Name>(loaded)` reads nothing itself, computing the read
model from what the module's `load` answers, and its test reads through `load`
on the memory store;
a read model name is at least 3 and at most 18 characters before `pnpm install`,
so every line generated with it is as the project's lint formats it at 80
columns, any length once the project's Biome is installed (its table's 58
holding always).

See also: [the add commands](../topics/the-add-commands.md),
[tables](../topics/tables.md), [exit codes](../topics/exit-codes.md).
