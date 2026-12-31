# A project's read models

A generated project's read models; its briefing keeps a short bullet and points
here.

- Read models: each in `backend/src/modules/<Module>/readModels/`, written by
  `psytogen add read-model <Module>.<name> --from <Entity> --kept
  inline|after|on-read|snapshot`, declared in the module's `readModels.ts` with
  the derived table it keeps (`on-read` keeps none).
  A read model's name is the project's, not its module's: the map holds each
  once, so `add read-model` refuses a name another module's read model holds,
  in any case.
  Each is registered in its module's `registration.ts`; the flow worker keeps
  all but an `inline` one, which needs none:
  an `inline` one is named in its `inline` list and projected inside every
  append's transaction, so a failing projection rolls the facts back, a project
  command's append among them (the command runner opens the store with them,
  `projected`); the map reads an inline one's writes through that list;
  an `after` one is folded after the commit by its follower, `follow<Name>`,
  which the worker's feeder (`runFeeder`) hands the facts of its module's kinds
  written since it last read, woken by the append's notification and every 2
  seconds when none comes ([the store](the-store.md), *The feed*); it reads each
  entity named from its row's `seq`, so a fact handed twice folds nothing again,
  and a failing fold prints one line, quoting no recorded value, and is handed
  the same facts 2 seconds later;
  a `snapshot` one is resumed from its saved row when asked;
  an `on-read` one is computed when asked from what the module's `load`
  reads, and reads nothing itself: `read<Name>(loaded)` takes `load`'s answer,
  so a service reads it as `read<Name>(yield* load(id))`.
  The map reads their statements by the store's tag, `PostgresStore["sql"]`;
  a second way of keeping one is a hand edit of its `kept`.
  A stored one's table is its model in `backend/prisma/schema.prisma` (`id`,
  `seq` and `state Json`), created by the migration `add read-model` writes
  beside it;
  the worker verifies its `id` and `seq` at start, and `psytogen check` compares
  the model with them.
  A stored one's row is `Held` (`Loaded`, the state and its `seq`, with the
  row's `id`) and its fold `next`, both in the module's `repository.ts`,
  written at its `// psytogen:repository` with the module's first stored read
  model (`add read-model`, `add agent`, `add corpus`); a module with none
  holds neither.
  A stored one's row is keyed by the entity's stored id, `<Entity>:<id>` (the
  module's `entityId`), its `state`'s `id` the bare one, which is what a read
  model hands a client;
  `current<Name>(store, id)` (`snapshot`) takes the bare id and reads the
  facts under the stored one after its saved row's `seq`.
  A service reads a stored one's table through a repository function in its
  module's `repository.ts`, `query`, which reads what is committed
  ([the service layer](the-service-layer.md)), asking its read rule first as
  any read does; for `Ticket.openTickets`, table `open_tickets`:

  ```ts
  export const openTickets = repository(() =>
    query((sql) =>
      sql<{ id: string }>`SELECT state->>'id' AS id FROM "open_tickets"`,
    ),
  );
  ```

  and in the service's run, `return yield* openTickets();`. On the memory
  store the read is refused in words rather than answering no row; its rows
  are an integrated test's.
  One kept `inline` or `after` is listed already: `list<Name>(page)`, a
  repository function in its own file, reads its rows by key a page at a time,
  each item `{ state, seq }`, in the one page form `Journal/page.ts` holds
  (`PageInput`: `before`, the `next` of the page before, at most 2,676
  characters, and `limit` from 1 to 50, 20 when not given; `pageOf`, `nextOf`,
  `Paged`), which a list the project
  writes takes too; its service `<name>List` asks the module's `mayListAll`,
  and the query `<key>.<name>List` offers it
  ([add read-model](../commands/add-read-model.md)). A `snapshot` or `on-read`
  one is read by id.
  A column is added to the model, then
  `pnpm --filter ./backend db:migrate --name <name>`, then mapped in `row`,
  which the model types (`Prisma.<Model>UncheckedCreateInput`): a required
  column fails the typecheck until `row` maps it;
  an optional (`?`) or defaulted one does not.
  The rebuild test compares the columns `row` writes, so the mapped column needs
  no edit of a test.
  On a table that holds rows a column needs `?` or a default for its migration
  to run, and each row keeps that value until a fact of its entity is folded
  into it.
  A column `row` does not write is lost on a rebuild, which deletes the rows and
  folds them again from the facts.
  No foreign key points into a read model's row from a table outside the read
  model, and none points out of it to a stateful table: a relation to an entity
  is the entity's stored id as a plain column (and the `seq` it was read at
  when the rule depends on it), checked in `decide` before the fact is
  recorded, since a fact cannot be unrecorded and a fold must never fail on
  state outside the journal;
  a user deleted later is an absence the read side tolerates.
  The column states its relation in the schema, the line `/// relation: <Model>`
  directly above it, which the map draws as a dotted line, held by the column
  and no key.
  Data no fact records is recorded as a fact, or kept in a table of its own
  keyed by the entity's stored id.
  A `Json` column is written through `sql.json` in `save`, as `state` is.
  A child table (several rows per entity) is the engineer's: a model holding the
  root's id as its foreign key, `<root>_id String` with
  `@relation(fields: [<root>_id], references: [id], onDelete: Cascade)` (the
  root's model gaining the list field), keyed by that id and one its facts give,
  its migration by `db:migrate`, listed in the read model's `tables` and the
  module's;
  `save` replaces its rows wholesale, `DELETE` then `INSERT` through the same
  `sql`, in the same transaction, only when the root's row moved forward
  (`RETURNING id`), each row typed `Prisma.<Child>UncheckedCreateInput`, its
  fields with no `@map`.
  Two rules: a child row's id comes from the facts, never made at projection, so
  every fold and every refold writes the same rows;
  the cursor is once, on the root's row, so a child table holds no `seq` and
  `psytogen check` compares the root alone (a table another of the read model's
  tables relates to by a key is a child).
  A stored one is rebuilt from its facts only through its module's service
  `rebuild` (`services/rebuild.ts`, its input `{ name }`), which first asks
  the module's rule `mayRebuild` in `rule.ts` (an admin, `hasRole(ADMIN)`; in
  a project written `--no-auth`, `anyone`), and which the module's command
  offers: `pnpm command <key>.rebuild '{"name":"<name>"}' --as <an admin's user
  id>` (`--no-auth`: no `--as`); a surface may offer it too:
  after a column is added and mapped, its fold or its projector changed, or an
  inline one added to a database that already holds its entity's facts (an
  inline one folds only the facts appended after it).
  Deploy the code first, then rebuild.
  On the command line the user is named, not signed in: whoever has a shell
  and the database may name any admin; a surface offering the service asks
  the caller's session.
  The service calls its registration's repository function `rebuildOf`, which
  hands the journal's `rebuildIn` (`modules/Journal/rebuild.ts`) the module's
  `rebuilds`, an entry for each stored read model by its name (its delete
  written there, the file its declaration's `rebuild` names), which its
  registration gives the store too, for an erasure to fold again;
  `rebuildIn` hands the entry to `rebuildReadModel`, which takes the entities
  in batches of 100, each one transaction
  that locks its tables `IN ACCESS EXCLUSIVE MODE` (an append's inline
  projection, a follower's pass and a read of the table wait for the batch),
  deletes the batch's rows, a child table's by its `onDelete: Cascade` (without
  it the delete fails on the foreign key and nothing changes), and folds each
  entity from its facts through its module repository's `next` and the
  projector's `save`;
  a `snapshot` one's rows are only deleted, each folded again when read.
  It answers `{"entities":<e>,"batches":<b>,"deleted":<n>,"written":<m>}`;
  a caller `mayRebuild` does not admit is refused, the command's exit 1, and a
  name no entry holds `invalid`, exit 2.
  What stops it, a fact of the module's kinds that no longer parses among
  them, is refused `conflict` in one line, its batch rolled back and those
  before it kept: `rebuild: the rebuild of <name> stopped before its end; the
  batches before it are kept`, exit 1. What stopped it and what to do are the
  log's, on the command's own stderr as on a server's: `refused: the rebuild
  of <name> stopped: <what stopped it>; next: <what to do>, then run it again`
  (for that fact, give `facts.ts` a shape that reads it). The line quotes no
  recorded value (`describeUnquoted` of `@psytogen/flow`): of a fact that no
  longer parses, its entity, `seq`, kind and the field; of a statement
  Postgres refused for a value's sake, its code and the table and column it
  names, as of one the project's own `RAISE` made; any other refusal in
  Postgres's own words; of an error the project's code threw, its name and the
  line it was thrown at.
  A changed fold is not a new `version` of a flow: the rules a row is folded by
  are its module's (`next` in its `repository.ts`, over its `state.ts`) and its
  projector's, and the rebuild brings every row to them.
