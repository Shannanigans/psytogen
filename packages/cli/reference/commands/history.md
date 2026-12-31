# `psytogen history`

## Usage

```text
  psytogen history <flow id> [options]
                                   a flow instance's recorded history, read
                                   from its journal a page at a time, in the
                                   form an eval reads

history:
  <flow id>             as trace
  --from <next>         the page after the one that printed this next;
                        default the first page
  --out <file>          write the history whole, every page, to this file
                        (an eval's case, cases/<case>.history.json); print
                        nothing to stdout; never with --from
  --by user:<id>        the person recording it, written after its id;
                        default none, the history naming nobody
  --database <url>      as trace
  the options of check, map, diff, new and add, and --format, do not apply
  to history
  exit 0 written; 2 refused, one line on stderr
```

## Reference

`history <flow id> [--from <next>] [--out <file>] [--by user:<id>]
[--database <url>]` reads a flow instance's recorded history from its journal,
as an eval's case holds it, the database as `trace`'s: the flow's own facts by
`seq`, then those of each entity its steps name, in `entities` and then in
`reads`, each entity once, a fact's `version` written only when it is not 1.

It reads a page at a time, at most 100 facts (`HISTORY_PAGE`, as `resume`'s
page), each entity's by its `seq` (`facts_entity_id_seq_key`), one more fact
read to tell whether more follow. Printed, a page is the history's form with
`next` after its facts where more follow, `"<seq>:<entity id>"`, its last fact;
`--from <next>` prints the page after it, and the last page has no `next`. A
page with a `next` is no case: an eval refuses it, naming `--out`. `--from` is
split at its first `:`: a `seq` from 1 to 2,147,483,647 with no leading 0, then
an entity id of the history of at most 2,676 bytes, the most the facts table's
index holds. The step names, `entities` and `reads` alone, one row a
`step_completed` of the flow (`facts_kind_entity`), are read by a page that
passes an entity's last fact or starts after one, and once by a walk under
`--out`. Nothing bounds a flow's steps: at 10,000 steps each naming an entity
of one fact the names are read in 3 ms, a page among those entities is
answered in 0.45 s beside 0.34 s for one of the flow's own facts, and `--out`
writes all 20,001 facts in 3.1 s.

A page is read in one read-only transaction at `REPEATABLE READ`, the journal
at one instant. Pages read one after another are each their own instant: a
fact written meanwhile behind the cursor is not met, one written ahead of it
is, and an entity its steps only read moves ahead of every such entity once a
later step writes it, so a walk then past it reads on without it.

`--out` reads every page in one such transaction, the journal at the instant
it began, and writes the history whole, the bytes an eval's first run writes
for that journal, a page at a time: to `<file>.<pid>.tmp` beside the file,
moved onto it once whole, so a walk refused or failed leaves the file as it
was and nothing beside it, and only a process killed mid-walk leaves the
temporary file. The one line that adds a case to an eval, `<module>` the
module's path: `psytogen history <id> --by user:<id> --out
<module>/evals/<eval>/cases/<case>.history.json`, the case's name as
`^[a-z][a-z0-9-]{0,63}$`; the eval's next run reads it. `--by` is written as
`"by"` after `id`, never read by a run; with none the history names nobody,
and the Evals screen says `nobody recorded` (of `recorded`, `by the eval's
first run`), never a name taken from the machine. `C` on `psytogen view`'s
Instance screen writes the same bytes, view's `--by` its `--by`, asking first,
never over a file there ([view](view.md)'s Acts).

A fact an erasure took text out of ([the store](../topics/the-store.md)) holds
`erased`, when, beside its `recordedAt`, and its stream's `person_erased` says
whose text and who took it. An eval refuses a history holding one
([eval](eval.md)); one written before its facts were erased, or by a release
that did not write `erased`, says nothing of it.

The id is one segment's, and the history is of that segment, an eval's case of
one journal. Where its thread has more than one, a line on stderr says which it
is, with `--out` too, exit 0: `psytogen: history: <id> is segment 1 of 2, the
current one <id>#2; next: read another by its own id, <id> or <id>#<n>`.

Refused, exit 2, one line: a `--by` that is no person's party id
(`history's --by must be a person's party id, user:<id>, …`); `--from` with
`--out` (`history's --out writes the history whole from its first fact, so it
takes no --from: …`), each before any read; a `--from` naming no fact of the
history (`--from names no fact of <id>'s history; next: give the next a page of
it printed, …`), the cursor itself never echoed.

A second argument is refused, exit 2, naming the count and each argument, as
`trace` refuses one: `psytogen: history takes one flow id, got <n> ("<a>",
"<b>"[, …]); quote an id that holds a space: psytogen history <flow id> …`, the
usage whole.

On a terminal (stdout a TTY, no `--out`) the JSON has each character a
terminal would act on and JSON leaves as it is written as its `\u` escape, the
value the same (the [design language](../topics/design-language.md)'s rule);
piped and under `--out`, the data's bytes.

See also: [trace](../commands/trace.md), [exit codes](../topics/exit-codes.md).
