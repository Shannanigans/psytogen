# `psytogen trace`

## Usage

```text
  psytogen trace <flow id> [options]
                                   a flow instance's trace, read from its
                                   journal: OTLP/JSON, or the plain span tree

trace:
  <flow id>             the flow instance's id, as its journal holds it
                        (Order.fulfil:Order-1)
  --database <url>      the database holding the journal; default DATABASE_URL
                        in the shell, else DATABASE_URL in the project root's
                        .env, the working directory re-based as check's.
                        Neither is ever printed
  --format <format>     otlp | json; default otlp
                        otlp: OTLP/JSON, an ExportTraceServiceRequest: the flow
                        span, a span per step (a tool run one of them) and per
                        wait, attempts and resumed starts as events, cost on
                        the step; json: the plain span tree
  --out <file>          write the trace to this file; print nothing to stdout
  the other options do not apply to trace
  exit 0 written; 2 refused, one line on stderr
```

## Reference

`trace` reads one instance's journal when asked, and sends nothing: it is no
live trace.
A server's [live traces](../topics/project-telemetry.md) are another thing: sent
as it works, joined to the request that started the flow, and holding no error's
text and no id of an instance. The trace id here is worked out from the
instance's; the live one is another, the `id` in its `flow_started`'s `trace`.

`trace <flow id> [--out <file>] [--format otlp|json] [--database <url>]` writes
a flow instance's trace read from its journal, the flow span ended by the end
its row names, a step or a wait still open then ending with it (each
`run_failed`, `flow_held`
and `flow_resumed` an event on the flow span, the last with
`psytogen.resumed.by`, the party who resumed it, where the journal records one,
and a `flow_started` holding a
snapshot one, `psytogen.snapshot.from` the segment before and
`psytogen.snapshot.answers` how many answers it carries, none drawn as a span,
a step's `step_failed` an event
on its span with its error, and its `answer_misfit` or `answer_lost` one with
the cost's attributes as a span carries them, `psytogen.credits` the cost as it
stands and, where a correction moved it, `psytogen.credits.recorded` the one
recorded beside it, `flow_started.version` its
`psytogen.flow.version`, a token count `step_completed.cost` holds as anything
but a finite number (`null`, as a `NaN` or an infinity is stored) drawn as no
`psytogen.tokens.input` or `.output` for it and `psytogen.tokens.unknown: true`
on the step's span, never `0`;
each flow a step of it started (an entity its `step_completed.entities` names
whose first fact is `flow_started`) nested under that step's span, and the
segment a migration opened from it under its own, recursively, each once, in the
root's trace id), OTLP/JSON by default, the database from `--database`, else
`DATABASE_URL` in the shell, else `DATABASE_URL` in the
project root's `.env` (the working directory re-based as `check` re-bases a
root, a `psytogen.ts` there that cannot be read refused in one line naming it,
`psytogen: trace: psytogen.ts: <its first line>`, looked for only when neither
is given;
the file read as the generated server's `loadEnv` reads it, `parseEnv`,
`DATABASE_URL` alone, and only when it is a regular file (a link followed),
opened without waiting, so a pipe or a device in its place is none;
`--database` given wins, one empty or only spaces none with the shell and the
file never read; else the first of the shell and the file holding more than
spaces, so a shell value empty or only spaces is none and the file's line is
read;
nothing set on the process), never printed.

Where an erasure took text out of a fact ([the store](../topics/the-store.md)),
`psytogen.erased` holds what it did, `erased <when>, the text of <person>, by
<by>`: on the event the fact is, on the span of the step or the wait it ended,
and on the flow's for its start or its end. An error or a refusal's reason so
taken reads as those words, never as an empty one. A delivery's step that passed
over an emptied message holds `erased <when>` so, its gateway never called for
it.

The id is one segment's, and the trace is of that segment. Where its thread has
more than one, a line on stderr says which it is, as `history` says it, exit 0:
`psytogen: trace: <id> is segment 1 of 2, the current one <id>#2; next: read
another by its own id, <id> or <id>#<n>`.

A second argument is refused, exit 2, naming the count and each argument, since
an id holding a space and given unquoted reaches `trace` as two:
`psytogen: trace takes one flow id, got <n> ("<a>", "<b>"[, …]); quote an id
that holds a space: psytogen trace <flow id> …`, the usage whole;
no id at all is `psytogen: trace needs a flow id: psytogen trace <flow id> …`.

On a terminal (stdout a TTY, no `--out`) the JSON, or OTLP's, has each
character a terminal would act on and JSON leaves as it is written as its `\u`
escape, the value the same (the
[design language](../topics/design-language.md)'s rule); piped and under
`--out`, the data's bytes.

See also: [the flow at run time](../topics/the-flow-at-run-time.md),
[exit codes](../topics/exit-codes.md).
