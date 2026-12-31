# `psytogen backfill`

## Usage

```text
  psytogen backfill [--database <url>]
                                   the facts already recorded, read by the
                                   project's marks for whose personal data
                                   each stream holds

backfill:
  --database <url>      as trace; whose data it is, is written there
  stop every server of the older code first; stopped part way, run it again,
  which reads every marked kind whole. It runs the project's psytogen.ts and
  every module its registrations list; the other options do not apply
  exit 0 every marked kind read, a line each, or none marked; 2 refused, one
  line on stderr
```

## Reference

Each append keeps, in `person_streams`, whose personal data a stream holds, from
the marks `person(…)` and `personal(…)` of each module's `facts.ts` ([the
store](../topics/the-store.md)). A fact recorded before its field was marked, or
before the release that brought the table, is in no row of it, and nothing in
the database says how to read one: the marks are in the project's code.
`backfill` imports them, by the project's one list,
`backend/src/wiring/worker/registrations.ts`, and reads the facts of each marked
kind, then each message, by the inbox it lies on where that is a person's or an
outside party's, each request, its decline and withdrawal, and each keyed call's
receipt, which say whose they are themselves, then, of the flows listed there,
each start and wait's end, by the marks of the flow's `input` and `payload`s:

```text
OrderPlaced · facts read: 120000
OrderShipped · facts read: 80000
message_received · facts read: 20000
request_declined · facts read: 100
request_opened · facts read: 900
request_withdrawn · facts read: 0
service_ran · facts read: 5000
flow_started · facts read: 9000
wait_ended · facts read: 20000
marked kinds: 9 · facts read: 255000
```

It reads 5,000 facts at a time in the order they were written, by a cursor on
the index `facts_feed (kind, tx, id)`, and at a kind's end records in
`person_marks` the marks it was read by. It adds and never removes, so it runs
beside the servers of the present code, and beside an erasure: a page and it
wait for each other. A run stopped part way is run again, from the first fact:
about ten seconds a million. A fact of an older version is first brought to its
kind's current one by the module's `upcast`; one that cannot be is refused
naming it, its kind still due.

A kind is done by its marks as they stood: marking another field of it, or no
longer marking one, makes it due again, and a new project's kinds are done from
their first fact, so it never runs this. A flow is done as a kind is, by its
own marks: a flow added later is never due. Nobody's text is erased, an
entity's included, until it is run. A server says at its start, and a command
of the project as it opens the store, on one line, which kinds and flows are
due:

```text
database: whose personal data the facts of OrderPlaced hold is not known of
  every one, so nobody's can be erased; next: stop every server of older code,
  then run pnpm psytogen backfill
```

A command that finds no database says nothing of it and runs.

With GDPR support, a restore of a copy runs it by itself on the restored
database, before that is put in place ([a project's
backups](../topics/project-backup.md#who-was-erased-stays-erased)).

A server of older code still running writes facts of which nothing is kept, a
kind done or not, and nothing says so. Where one did, stop it and run this
again.

`--database`, else `DATABASE_URL` in the shell, else in the project root's
`.env`, as [trace](trace.md). A project whose list cannot be imported is
refused, exit 2, as is a database not migrated to this release. The command
runs the project's code, so do not run it on an untrusted branch outside a
sandbox.

See also: [its upgrade](../topics/project-upgrade.md),
[exit codes](../topics/exit-codes.md).
