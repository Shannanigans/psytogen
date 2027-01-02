# `psytogen reprice`

## Usage

```text
  psytogen reprice [<flow id>] [options]
                                   recorded model calls priced again by the
                                   rates the code has now, each at its own
                                   instant, and each whose cost would change
                                   listed, or with --apply corrected

reprice:
  <flow id>             the calls of its whole thread; every flow's when left
                        out
  --since <time>        calls made from then: a day, 2026-12-01, or an ISO
                        8601 time with its zone
  --until <time>        calls made before then
  --model <id>          calls of one model id
  --adapter <port>.<name>
                        calls of one adapter, such as model.xai
  --seq <n>             the one call the fact at that seq of <flow id> records
  --credits <n>         with --seq: the call's cost, given by hand
  --apply               record the corrections; without it nothing is written
  --reason <text>       with --apply: why, recorded with each
  --by user:<id>        with --apply: who corrects it, recorded with each
  --database <url>      as trace; the corrections are written there
  --format <format>     text | json; default text
  it runs the project's psytogen.ts, as check does, and its adapters' rates;
  no provider is asked and no key is needed
  exit 0 nothing to correct, or all corrected; 1 a cost would change and
  nothing was written, or a call with an adapter still has no price; 2
  refused, one line on stderr
```

## Reference

A call's cost is worked out as it is made and recorded in its fact, so a rate
written wrong, or a price that moved before anyone noticed, leaves a wrong cost
in the journal. Mend the rate in the adapter
([add adapter](add-adapter.md)), then run `reprice`: it prices each recorded
call by the rate its adapter gives now for its model id, at the counts the call
used and the instant it was made, so a rate with dates prices an older call by
its own day's price.

```text
Order.triage:o-1 #4 triage · 2026-12-03T09:12:44.310Z · model.xai grok-4.3 ·
  0.3775 → 0.755 credits
not priced again: 2 recorded with no adapter, the first Order.triage:o-0 #4;
  next: psytogen reprice Order.triage:o-0 --seq 4 --credits <n>
corrected by hand: 1, left as they are
calls read: 214 · priced otherwise: 1 · credits: 3.1902 → 3.5677 ·
  corrected: 0; nothing written, --apply --reason <text> corrects them
```

Twenty calls are listed and the rest counted; `--apply` corrects them all. A
call with no price is listed among them once its rate gives one. Run again, it
finds nothing. Three kinds of call are told and counted, never priced: one
recorded with no adapter, as a call of the development model is; one whose
tokens its provider did not report; and one whose adapter is gone or gives no
price for it. The line names the first and what corrects it by hand.

`--seq <n> --credits <n>` gives one call's cost as a figure, from an invoice for
instance. A call corrected so is left as it is by every later run; `--seq <n>`
alone, with `--apply`, prices that one call by its rate again. `trace` shows
each call's `seq`. A call made outside a flow is named by its stream,
`call:<uuid>`, as the line that lists it gives it.

`--by user:<id>` names the person who corrects it, recorded on each correction
as `by`; as [resume](resume.md)'s, it is who you say it is, checked against no
account. Left out, a correction names nobody.

A correction is a fact beside the call's, never a change to it, and every
reader of a cost reads the corrected one: what it does to a budget, a held
agent, the later segments of a thread and an eval is
[asks, tools and cost](../topics/asks-tools-and-cost.md#a-corrected-cost)'s to
say. What was already sent to a collector is not corrected.

The calls are read 100 at a time in the order they were recorded, by a cursor on
`facts_feed (kind, tx, id)`, with no lock. A journal that moves while its calls
are corrected is read again, ten times at most. A run that stops, exit 2, says
how many it corrected before, and is run again: those already corrected are
found right. A call the reading passed while its flow was running is read by the
next run.

`--database`, else `DATABASE_URL` in the shell, else in the project root's
`.env`, as [trace](trace.md). It maps the project at the working directory's
root and loads the files of the adapters that map names, so never run it on an
untrusted branch.

`--format json` writes the same as one object, keys sorted: `applied`, `read`,
`moved`, those priced otherwise, `was` and `now`, the credits of all of them,
`corrected`, `listed`, the first twenty, each `id`, `seq`, `step`, `at`,
`bound`, `was` and `found`, and `left`, by the kind never priced (`unbound`,
`uncounted`, `unpriced`, `byHand`) its `count` and `first`, with `priceless`,
the calls with an adapter and still no price.

See also: [exit codes](../topics/exit-codes.md).
