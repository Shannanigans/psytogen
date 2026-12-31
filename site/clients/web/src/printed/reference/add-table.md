# `psytogen add table`

## Usage

```text
  psytogen add table <Module>.<name> [root]
                                   add an ordinary table to a module, with
                                   its service

add table:
  <Module>.<name>       the module, as add module took it, and the table's
                        name: a lower-case letter, then letters and digits.
                        Where no formatter runs, 3 to 18 characters, and
                        its table, the name in snake case, at most 24;
                        any length once the project's Biome is installed.
                        Not a table the engine requires, nor, with auth, a
                        table of better-auth
  root                  as add module; default "."
  Writes, while absent, tables/<name>.ts (read<Name>, a query; insert<Name>,
  many rows in one staged statement), services/add<Name>.ts and, with auth,
  its test, backend/test/integrated/<Module>.<name>.test.ts and the
  migration <stamp>_<table>. Inserts the model, the table in the module's
  tables, and mayAdd<Name> with ADD_<NAME>_REFUSED in rule.ts. A second
  run skips the four files. Refused, writing nothing: a refused module,
  name or table, the module absent or with no rule.ts, a
  model taking the name or the table. Takes no option
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

`add table <Module>.<name> [root]` adds an ordinary table to a module: rows
with no history. Rows whose history matters, those a flow acts on or an eval
replays, are an entity, its facts and a read model (`add entity`, `add
read-model`); rows with none are a table.

What it writes, while each is absent: `tables/<name>.ts` (`read<Name>`, one
`query`; `insert<Name>`, a staged insert of many rows in one statement, a
bulk import's form, `COPY` none), `services/add<Name>.ts` and, with auth,
its test, `backend/test/integrated/<Module>.<name>.test.ts`, and the
migration `<stamp>_<table>`. It inserts the model `<Name>` at the schema's
models, `"<table>",` in the module's tables, and `mayAdd<Name>` with
`ADD_<NAME>_REFUSED` at the end of `rule.ts`. `db:migrate` applies the
migration; in production, `db:deploy`.

A row is a schema in `tables/<name>.ts`: `id`, `text` and `by`, the id of
the signed-in caller who added it, null for none. `person(…)` on `by` says
whose the row is, and `marks` names the column. `eraseStream` reaches no
table: rows have no stream, so `erasure.erasePerson`, which
[`add gdpr`](add-gdpr.md) writes, deletes a person's by that column, and
without it the engineer does
([the store](../topics/the-store.md)). A table whose rows are nobody's has the
mark taken off, there.

`mayAdd<Name>` admits an admin, and anyone in a project written with
`--no-auth`. `add<Name>` stages its row with no read first: an id the
table holds, added before or at once, is refused `conflict`, nothing
written.

The module that owns the table is the one that writes it. Another module
reads it through a repository function of its own, and never writes it: a
write from any other module is `write-outside-owner`.

The name is 3 to 18 characters where no formatter runs, any length once the
project's Biome is installed, and its table, the name in snake case, at most
24 there. Refused, writing nothing: a refused module, name or table (one the
engine requires, `facts` among them, or, with auth, one of better-auth's), a
module absent or with no `rule.ts`, a model already holding the name while
`tables/<name>.ts` is absent, or a model already mapping the table. A second
run writes nothing and skips the four files.

See also: [tables](../topics/tables.md),
[the add commands](../topics/the-add-commands.md),
[exit codes](../topics/exit-codes.md).
