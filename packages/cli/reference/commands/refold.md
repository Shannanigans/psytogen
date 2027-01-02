# `psytogen refold`

## Usage

```text
  psytogen refold [--apply] [--database <url>]
                                   each flow instance's row held against its
                                   journal, folded again, and each wrong one
                                   told, or with --apply written from it, and
                                   the cost rows held against every journal

refold:
  --apply               write each wrong row; without it nothing is written
  --database <url>      as trace; the rows are written there
  --format <format>     text | json; default text
  stop every server of the older code first; it runs beside a worker of the
  present code, and stopped part way it is run again
  exit 0 no row wrong, or each corrected; 1 a row wrong and not corrected;
  2 refused, one line on stderr
```

## Reference

An instance's row in `instances` is the fold of its journal, kept by each append
([the store](../topics/the-store.md)), and what a worker runs by. A row edited
by hand, or kept by a release that folded otherwise, stays wrong until something
moves it, and an instance whose row says it is not due is never run. Nothing
else says so. `refold` folds each journal and its inbox again, by the one
function an append that starts an instance writes its row by, and compares every
column:

```text
Order.ship:1 · would be corrected: due, fold
Order.ship:2 · would be written: it had no row
Order.ship:4 · would be removed: no journal opens it
instances read: 3 · rows wrong: 3 · corrected: 0; nothing written,
  --apply corrects them
cost rows read: 48 · wrong: 0 · corrected: 0
```

Twenty rows are listed and the rest counted; `--apply` corrects them all. A
journal no row can be folded from, its `flow_started` naming no flow or no
version, is told whatever their number, its row left as it is, exit 1. A segment
whose next has started keeps the `inbox` it closed with, which no fact gives.

It reads 100 instances at a time in the order they were started, by a cursor on
`facts_feed (kind, tx, id)`, with no lock, then the rows no journal opens, by
their ids. A row that seems wrong is read again, and written, in a transaction
of its own under the lock every append to its thread takes: an append waits for
that one row, and one that landed between is not taken for a mistake. A worker
runs a corrected row at its next sweep. No fact is written, so no journal says a
row was corrected. A run that loses its database stops, exit 2, each row it
corrected kept.

The last line is of `model_costs`, what model calls cost by the hour
([the store](../topics/the-store.md)): its rows are worked out again from every
journal in one statement and compared, each that differs, lacks or is there for
no call counted wrong. With `--apply`, where any is, the table is emptied and
written whole in one transaction, and until it ends an append that records a
model's call waits.

A row no journal opens is removed because every start writes both in one
transaction. After a restore that may have lost facts, read what is shown
without `--apply` first: rows whose journals are gone would all be removed.

In a deploy it is a step after `db:deploy`, once the servers of the older code
are stopped: `psytogen refold --apply`. A server of older code still running
goes on keeping rows its own way, and one of a release before `model_costs`
keeps none of its calls there.

`--database`, else `DATABASE_URL` in the shell, else in the project root's
`.env`, as [trace](trace.md). A database not migrated to this release is
refused, exit 2. It runs the project's `psytogen.ts` only to find that `.env`,
and none of its modules.

`--format json` writes the same as one object, keys sorted: `applied`, `read`,
`wrong`, `correctable`, those of them a journal can be folded for, `corrected`,
`rows`, every wrong one, its `id` and `found` (`differs`, with its `columns`,
`no-row`, `no-journal`, or `unreadable`, with its `problem`), and `costs`, the
cost rows `read` and those `wrong`, each of them corrected where `applied`.

See also: [its upgrade](../topics/project-upgrade.md),
[exit codes](../topics/exit-codes.md).
