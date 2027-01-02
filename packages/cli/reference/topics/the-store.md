# The store's tables

The store's tables: the shape `@psytogen/flow` requires of a database is data,
`requiredTables`, the one list of the tables it requires, each read from it by
the generator, `check` and the worker's `required` (the `facts` table: each
column's type and nullability, the primary key `id`, the unique
`facts_entity_id_seq_key (entity_id, seq)`, the fence a stale write meets, its
insert landing no row (`ON CONFLICT DO NOTHING`) and so no error in Postgres's
log, the index `facts_kind_entity (kind, entity_id)`, and two partial
expression indexes of form 3, `facts_message_key (entity_id, (payload ->>
'key'::text)) WHERE kind = 'message_received'::text AND payload ? 'key'::text`,
by which a signal's key is found, and `facts_message_name (entity_id, (payload
->> 'name'::text), seq) WHERE kind = 'message_received'::text`, by which a wait
and a row read an inbox a name at a time; form 3's column `tx` and its index
`facts_feed (kind, tx, id)`, read below; form 4's `facts_message_from
(entity_id, (payload ->> 'from'::text), recorded_at) WHERE kind =
'message_received'::text AND (payload ->> 'name'::text) = 'message'::text`, by
which a sender's messages to an agent in the last day are counted, one range
by the transaction's clock, `now()`, the messages alone so that the planner
takes it over `facts_message_name`; the `instances`, `open_requests`,
`person_streams`, `person_marks` and `model_costs` tables, below) and
`derivedTable(name)` (a read model's `id`, its primary key, and `seq`), in
`packages/flow/src/schema.ts`, exported from `@psytogen/flow` and, importing
`@psytogen/flow/states` alone, from `@psytogen/flow/schema`, with `MOST_SEQ`,
the most a fact's `seq`, an `integer`, holds;
`ddl(table)` renders the statements `setup` runs under `SCHEMA_LOCK` (a column a
later form added, `RequiredColumn.added`, `version` the facts table's form 2,
also by `addColumn`, so `setup` brings an older table up; an index by
`createIndex`, its `added` the form that added it, the four indexes above form
3's, `facts_message_from` form 4's, `instances_open` form 6's,
`instances_parent` form 8's, `instances_over` and `instances_flow_over` form
13's, the first replacing form 7's `instances_ended` and form 5's
`instances_failed`, the second form 9's `instances_flow_ended`
(`RequiredKey.replaces`): `indexStatements` makes each, then drops those it
replaces where they stand; before the first it runs that index's
`RequiredKey.fill`, once, while the index is absent, which moves each row
`failed` by an end from outside to `ended`, reading the `failed` rows and one
fact of each (100,000 failed rows, 20,000 of them moved: 0.7 s), so `setup`
brings a store made before to the one shape, the `instances` column
`version` form 12's, a column with no default whose `RequiredColumn.fill`, SQL,
gives the rows written before it their values (`columnStatements`: added
nullable, filled, then made not null), here from each journal's first fact, so
once it has run a process on the package before it starts no flow, each start
refused and nothing written, while it still runs those standing, a table a later
form added, `RequiredTable.added`, `open_requests` form 11's, made whole by
`setup` and by the generator in a migration of its own, each index built in its
transaction, not `CONCURRENTLY`, so the first `setup` on a large store holds
writes to that table while it builds, once (`instances_parent`: about half a
second on a million rows), and form 14's two tables, `person_streams` and
`person_marks`, with the `facts` column `erased_at`, below, which is
nullable and has no default, so no fact is rewritten, and form 15's
`model_costs`, below, whose `RequiredTable.fill`, SQL, `ddl` runs after it makes
the table, while the table is empty);
`formOf(table, form)` the table as a form stood, a replaced index in no form);
an index's columns are each a column's name, with `COLLATE
"<name>"` when its collation is not the column's own, or an expression, and
its `where` a condition, each written as Postgres prints it back; an index
with either is one a Prisma schema cannot state (`statable`), so the generated
project's model leaves it out, its migration of its form,
`00000000000003_<names>`, `00000000000004_facts_message_from`,
`00000000000006_instances_open`, `00000000000008_instances_parent` or
`00000000000013_instances_over_instances_flow_over`, creates it, form 13's then
dropping the three it replaces, which no migration of a new project makes, and
`check`'s shape compares the model with `statableOf(table)`; a store's
`verify(tables)` compares the live database with them (the memory store passes):
the current schema's `information_schema.columns` and `pg_index`,
failing `SchemaMismatch { missing }`, one line per piece absent or differing
(a table; a column, its type or nullability;
the primary key;
a unique or an index by its name, its columns in order, each with its
collation where it is not the column's own, and its condition, or none), a
unique found whether a constraint or an index made it, an extra column or
index passing, a default never compared.

A fact carries its version: the column `version integer NOT NULL DEFAULT 1`,
`Fact.version`, given on the write beside the facts as `Write.versions` (a
step's `Recorded.versions`, naming every kind the write records, else the append
dies naming the kind;
a write giving none records each fact at 1, as the engine's own facts are, and
is not refused;
not a whole number of at least 1, the append dies;
never in the payload), copied by `fork`;
`readFact(fact, schema, { versions, upcast })` reads a module's fact from its
version to the current through each `upcast["<kind>@<v>"]` and fails
`FactUnreadable` naming its `seq`, kind and version on a version not a whole
number of at least 1, above the current, an upcaster missing, throwing or giving
another kind, or a payload that does not parse.

A party is named by its party id, `<kind>:<name>`: a user `user:<id>`, the id
their session carries (`userParty`), a flow `flow:<first>`, its thread's first
id whichever segment speaks, an agent `agent:<name>`, an outside system
`outside:<Module>.<gateway>/<destination>` (`PartyId`); a message's `from`,
a start's `by`, a row's `by`, a receipt's `by` and a resume's `by` each hold
one, and a start given a `by` that is none throws
(`… by "<by>" is no party id; …`), so no engine fact names
a party another way. `partyOf(caller)` is the party a caller acts for, the
signed-in person, a flow's step or an agent's tool acting for the person its
flow runs for, an agent acting for itself `agent:<id>` ([a project's
agent types](project-agent-types.md)), and a caller signed in nowhere none: a
start records it as its `by`, so a flow a step begins runs for that person, as a
step's child does. A message an agent type's tool sends is from its agent,
`agent:<id>`; a message, a signal or a report is otherwise sent as the
caller's flow when it has one, `flow:<first>`, whose `flow_started.by` names
whom it runs for, else as `partyOf`; a flow at an agent's party id is that
agent, so its steps send and report as `agent:<id>` (`flowParty`). A module's
own facts and rules name a
person by the session's id, as `Calling.user.id` does. A user's or an outside
system's inbox is an entity of its own, `<party>/inbox` (a flow's is its
thread's), holding its messages alone, one `message_received` a message, so its
`seq` is the message's number; a flow id beginning `user:` is refused
(`flowIdProblem`), so no flow's inbox is a person's, one beginning `flow:`
too, so `flow:<id>` names the flow at `<id>` alone (a journal already at one is
still read and run), and one beginning `outside:` is started by nothing but
the party's first message, below. A
flow is a recipient too, by its party id: an agent's, `agent:<id>`, the flow
at that id, and any other's `flow:<first>`, a conversation among them
([a project's agent types](project-agent-types.md)); its inbox is its thread's,
`<first>/inbox`, a message to it landing there whichever segment is open or
closing, for the next segment to take, so no send to it meets a segment's
close. It takes the name `message` alone, the flow's wait of that name
answered `flow` ([the flow at run time](the-flow-at-run-time.md)), its other
waits answered by signals under their own rules; an id ending `#<n>`, and
under `flow:` a party's own id (`flow:agent:<id>`), are no recipient.
`recipientOf(text)` reads a recipient from text, and `stageMessage` dies on
any other. `recipientIn(entity)` reads back the person, agent or outside
party whose inbox or reading an entity is, never a plain flow, since a
module's record may be named `<first>/inbox` too. A `message_received` is
the engine's alone and on an inbox alone, so two reads take the fact alone:
`addressedTo(message)`, the party whose inbox it is on, a plain flow's
`flow:<first>` among them, none for `flow:<x>/inbox`, which no party id
names; `isSignal(message)`, whether it is a signal, by that party and its
name (`isSignalTo`, by which `stageMessage` dies): to a flow or an agent any
name but `message`, to an outside party `retry` or a child's end, to a
person none, on an inbox no party id names (a flow's at an id beginning
`flow:`, where `stageMessage` sends none) every one. Whether a wait took it is
the flow's journal's (`wait_ended { signal }`); one no wait takes stays a
signal, untaken.
`stageMessage(to, name, payload, { key? })` stages one in the run's commit,
from the party the run's caller sends as (an outside system's proven call
its party, [the service layer](the-service-layer.md); an agent type's tool its
agent, `agent:<id>`, whomever it acts for), a key once an inbox as a
signal's is (`KeyReused`).
A person reads their own inbox alone: each read takes no party and no caller as
an argument but the caller of the run it is part of, read from the run's unit of
work as `stageMessage` reads its sender, and answers the inbox of the person
that caller acts for (`partyOf`); it dies for a caller acting for no person (one
not signed in, an agent acting for itself, an outside system's call, a command
run as nobody) and outside a service's run, so every surface offering a read
answers each person their own. A raw `Store.load` of `<party>/inbox`, as a test
holding the store reads one, is not one of these reads and answers the entity it
is given. `inboxPage(before?)` reads the 50 below
`before`, else the newest 50, newest first, one range of
`facts_entity_id_seq_key`; a person's reading is a mark, `delivered { upTo }`
on `<party>/delivery`, staged by `stageRead(upTo)`, fenced at that entity's
highest, never going back and dying past the inbox's highest; `readUpTo()`
reads the last and `unread()` is the inbox's highest less it, three probes, no
row. Each needs `JournalStore` and `Writes`, as a repository function or a
service's run has them. An outside party's messages are delivered, never read
(`outboxOf`, below). A fact on a party's inbox or reading is the engine's
alone where a step's or a service's staged write becomes the store's
writes (`writesFor`): one built by hand, a `message_received` or any other,
dies naming the entity, nothing written. A raw `Store.append`, a test's seed or
an eval's history, is not checked there. A commit gone stale on a party's inbox
or reading, a keyed message or two readings at once, is run again by every
offer (`staleRefused`), which reads what landed and stages above it or nothing.
Who may send to a party is the sending service's rule.

A request, one call a flow's step puts to people, is an entity of its own,
`request:<flow id>/<step>` (`requestAt`, the step's `%` and `/` written `%25`
and `%2F`, so the flow is all before its last `/`, `requestFlow`), the engine's
alone: an id beginning `request:` is no flow's and no party's, and a fact on one
built by hand dies, nothing written. Its facts are its moves (`REQUEST_MOVES`):
`request_opened { opened: { call, for, may, why } }`, `may` who may answer;
`request_notified { to }`, open to open, the people notified; `request_granted {
by, role? }` and `request_declined { by, role?, reason }`, `role` the one the
answerer's session held; `request_withdrawn`; and `request_ran { role? }`, the
granter's role its run read; each written at the `seq` of the state it leaves,
so of two answers one lands ([asks, tools and cost](asks-tools-and-cost.md),
*Approval*). A fork copies a request its flow opened to the fork's own,
`request:<fork id>/<step>`.

An outside party is delivered to by a flow at its own id, so the party's inbox
is that flow's thread's and no second record of a message or its delivery
exists. `deliveryFlow(name, gateway, { waits })` is the flow of every party
`outside:<name>/<destination>` (`outsideOf`, the one reader of the form), `name`
the `<Module>.<gateway>` of the sending gateway it calls, registered in a
module's `flows` as any flow, its version the engine's (`DELIVERY_VERSION`). A
party's first message starts it at the party's id in the message's own commit
(`stageMessage`, `flow_started` written `new`; a second first message at once is
run again by `staleRefused`, which then stages the message alone); a message to
it named `retry` or a child's end dies. A party whose delivery no flow of a
worker runs is told by that worker's read of the due rows once a name (`flow
<party>: no flow this worker runs delivers to it, so its messages wait; next:
register deliveryFlow("<name>", <its gateway>, { waits }) in its module's
flows`), its messages kept until one does; that worker's reads of the due rows
pass the name's rows from then on. Its body takes the inbox's messages in `seq`
order whatever their name, one at a time, by the engine's wait `*`
(`nextMessage`, not exported; `flow` throws on a wait so named, so no project's
flow holds it), whose `wait_ended` records the `seq` and the name it took and no
copy of the payload; each in a step `deliver-<seq>` that reads the message by
its place and calls the gateway with a `Delivery { party, destination, name,
payload, from, key }`, `key` `<party>@<seq>`, the same on every attempt, resume,
segment and worker, so the outside system can refuse a repeat a crash after its
acceptance makes. The step's `step_completed` records the gateway's answer,
which must be JSON.

A message's delivery has one lifecycle (`DeliveryState`): `waiting` until the
delivery takes it; `sending` while its step calls the gateway, a failed call an
attempt tried after `retryDelay`; `held` at the `HOLD_AFTER`-th failure, or at
once when the gateway fails `LastAttempt` (a refusal for good), the party's
later messages waiting behind it; from `held`, `sending` again on a `retry` sent
to the party's id (admitted by the `retry` its `waits` list, taken by no
delivery; it reaches the thread's current segment), or `set aside` by `psytogen
end`, which ends the held segment for good as it ends any flow and, a party's
thread never ending, starts its next segment past the message in the same
append; `delivered` once its step completes; `passed over` where an erasure
emptied it before that (`eraseStream`, below), its step completing with no call
and the answer `nothing sent: erased <when>`. `delivered`, `passed over` and
`set aside` are the record of the segment that took the message (its
`step_completed`; its `step_failed` and the segment's `flow_failed`), which
`psytogen trace` shows. A segment takes 50 messages and closes into the next, so
a run reads a journal of about four facts a message, never the party's history.
`outboxOf(store, party, caller?)` answers the open segment's row (`instance`)
and `next`, the party's first message neither delivered, passed over nor set
aside, given `caller` the first of those whose `from` is the party that caller
sends as, its `seq` and its state (`waiting`, `sending` or `held`), none when
there is none: read from the row, by the one rule `eraseStream` counts by too,
and one read of the inbox by the wait `*`'s own rule, so a `retry` on the inbox
is never taken for a message. A message taken whose step has not yet begun, a
run's moment, is `sending`, read from the segment's journal.

An instance is a row: the `instances` table holds one per flow instance (an
entity whose first fact is `flow_started`), its key `id`, `flow` and `by` its
`flow_started`'s, `thread` and `segment` its parsed id's, `parent` the
`flow_started`'s (a step's started flow records the flow that started it),
`version` the `flow_started`'s (written once, with the row; what a worker
selects by; an append of a start recording none is refused),
`started_at`, `state` (the lifecycle's, an end as `completed`, `failed` or
`closed`), `head` and `inbox` (its journal's last `seq` and its inbox's, its
thread's: a superseded segment's stops at its close, the highest it saw), `due`
(when the worker runs it, the one answer it reads: `dueOf`'s `due`, or its
`gate`, the epoch when none, once its inbox holds a fact that `wakes` it, a
signal its open wait takes or a `retry` that resumes its hold; none when only a
fact landing can change that) and `fold`, what the
lifecycle's step and `dueOf` read between two facts (where the flow stands, its
failed runs since it last moved, its open waits, steps and their attempts, each
fact cut to the keys they read and a hold to them and its `reason`
(`holdReasonOf`), and each signal name's bound), of which `state`
and `due` are the answer; its indexes `instances_state (state, flow)` (the rows
of each flow by state), `instances_due (due, flow)` (the due ones, and
the rows with a due counted by span) and
`instances_by (by, flow, started_at)` (a person's starts) and, form 3's,
`instances_thread (thread, segment)` (a thread's open segment, its greatest
segment's row, `Store.current(first)`, the one way it is known) and, form 6's,
`instances_open (state, COALESCE(due, 'infinity'::timestamp with time zone),
id COLLATE "C")` where the state is open (`OPEN_ROWS`, written from
`OPEN_STATES`): the open rows by state, then by `due` with none last
(`DUE_LAST`), then `id` in byte order, the two `OPEN_ORDER`, which the reads
order by; and, form 13's, `instances_over (state, (fold #>
'{now,end,at}'::text[]), id COLLATE "C")` where the state is ended
(`ENDED_ROWS`, written from `FLOW_ENDS`): the ended rows by state, then by when
each ended (`ENDED_AT`, its end fact's time in milliseconds as its `fold` holds
it), then `id` in byte order, the two `ENDED_ORDER`, read backward; and, form
8's, `instances_parent (parent, started_at, id COLLATE "C")` where a row has a
parent and is not closed (`CHILD_ROWS`): each child flow's current segment by
when it started and then `id` in byte order, the two `STARTED_ORDER`; and, form
13's too, `instances_flow_over (flow, state, (fold #> '{now,end,at}'::text[]),
id COLLATE "C")` where the state is ended (`ENDED_ROWS`): one flow's ended rows
by state, then `ENDED_ORDER`; and, form 10's, `instances_held ((fold #>>
'{now,hold,payload,reason}'::text[]), COALESCE(due, 'infinity'::timestamp with
time zone), id COLLATE "C")` where the state is held (`HELD_ROWS`): the held
rows by why each is held (`HELD_REASON`, the word its fold keeps, null for
none), then `OPEN_ORDER`. Only the store's `append` and `fork` write it, in the
transaction of the facts it folds. Each first takes every stream it writes, by
a transaction-level advisory lock (`INSTANCES_LOCK` and the hash of the stream's
id, a thread's first id for its journals and its inbox), all in one statement in
the order of the keys, and only then inserts, in the order the writes are given:
so two of them writing the same streams wait for each other and never deadlock
on them, whatever order each names them in, a run that holds no lock (`runFlow`)
beside an end of its flow among them. The engine and the generated code append
once in a transaction. In one of the project's own a second `append` or `fork`,
an erasure's record among them, is refused the first time it is tried, whatever
its streams (`append: this transaction has appended already …`), since it would
take them out of that order: give all the transaction's facts to one `append`,
which takes them together. One that failed, its savepoint rolled back, may be
tried again. After the inserts the rows are read (an
inbox's write moves the thread's open segment, found under the lock: the one the
append starts, else `Store.current`), so a close and a write on its thread's
inbox committed at once wait for each other and the second reads what the first
wrote (at Postgres's default isolation, read committed); a row
folded from its journal and its inbox as the transaction reads them for an
instance the writes start (`flow_started` at `seq` 1) or rewind, a standing
row moved by the lifecycle's step for each fact landed, its `due` settled by
reading its inbox, each name that may wake it above its own bound
(`Store.named`, `firstOf`), in the same transaction when facts stand above the
`wake` and none the append wrote wakes it, and nothing for an entity that is no
instance, a module's among them. The memory store keeps the
same rows by the same functions. A write of no facts given `after`, which
every store takes, lands nothing and fences its entity: the append lands only
while that entity's highest `seq`, the append's own writes counted, is `after`,
else fails `StaleWrite`, Postgres reading it after that lock, so of two appends
each fencing an entity the other writes one lands (an end of a held flow
fences its inbox, a `retry` its journal); on an entity no instance's lock
holds (`touchedBy` names it neither an id a flow may be at nor its inbox: a
person's id, inbox or reading, a thread's holder) the append dies, nothing
written (`append: a write of no facts fences <id>, which no instance's lock
holds; next: fence an id a flow may be at or its inbox, or write a fact`).
An append given `within`, a duration, is ended at it: the statement in hand is
cancelled and its transaction rolled back, or its connection closed 5 s later
where the database is silent, a `COMMIT` or a wait for a connection too, each
given at least 5 s; a connection whose `BEGIN`, `COMMIT` or `ROLLBACK` was cut
short is closed, never given to another. It fails `StoreError` as an append
whose connection was lost does, and as there it may have landed: its fences say
so to the next.
`Store.instance(id)` reads one (`Instance`,
its `state` an `InstanceState`), `undefined` for an id that is no flow;
`Store.rows(ids)` reads several at once, each with the lifecycle its fold
holds (`InstanceRead`), in id order, an id that is no flow having none:
`condition` and `trace` read an instance's state and the facts it was read
from there, never by folding its journal again. A held row says why in its
`life.hold.payload.reason`, its `flow_held`'s word, read by `holdReasonOf`,
exported by `@psytogen/flow`; a guard's reason and an
end's, free text, stay in the journal alone. The step a flow is at is
`stepAt(life)`, exported by `@psytogen/flow`: a held one's the step its hold
names (a `step` or `budget` hold, the step a `retry` gives its attempts or its
spend afresh) before any step it left open, which steps under `Effect.all` with
concurrency can make another; else the step it left open, `life.step`;
`condition`'s cell (`FlowCondition.step`), a delivery's outbox and
`psytogen view`'s rows read it. The state's words are
`@psytogen/flow/states`', a file importing nothing, with `OPEN_STATES`,
`FIRST_STATES` (`held`, then `failing`), `HOLD_REASONS` (a hold's `reason`:
`failures`, `version`, `definition`, `body`, `step` or `budget`) and
`endedAs`. A start
at an id already holding facts is refused (`BadFlowId`), so every instance's
journal opens with its `flow_started`.

`Store.instances({ flow, by, before?, limit })` is a person's list: the rows of
`flow` that `by` started from outside a flow (no `parent`), each on a thread
begun at the flow's id on an entity, `<flow>:<entity>` (`flowOn`), never an
agent's at its party id, each thread's current segment (its one row not
`closed`), a fork's copy among them, newest first by `started_at` and then
`id` in byte order, at most `limit`, after the row `before` names, a row of
the same `by` and `flow` on such a thread; a `before` naming no such row, an
agent's among them, answers none. The index `instances_by` serves it, a page
read by the index alone. A row that lands while a person pages lands above
the pages read, so a walk neither repeats nor drops a row it was to meet; a
conversation that continues during a walk rises above it, its current segment
then started last, and that walk does not meet it again. It takes no caller
and decides nothing of who may read: it
answers whoever calls it the rows the query names, so a service hands it its
own caller's id as `by` (`add flow`'s `<name>List`). A `limit` that is not a
whole number of at least 1 dies.

`PostgresStore.refoldRows({ apply, page? })` holds every row against its
journal's fold, by `rowAt`, the function a start's append writes its row by,
and writes each wrong one where `apply`: [refold](../commands/refold.md)'s.

The open requests read model is `open_requests`, form 11's table, projected
from the request facts inside every append's transaction, as `instances` is
from a flow's: a row an address that may answer a request a move left open,
`address` (`user:<id>` or `role:<name>`) and `opened`, the `id` of the
request's `request_opened` fact (never the request's id, which an index
entry may not hold), its primary key `(address, opened)` and
`open_requests_opened (opened)`. Its one projection is `projectOpenRequest`:
the addresses of a request's rule, once each, while `requestOf` over its
visible facts leaves it in a state of `ANSWERABLE`, else no row; nothing else
states what a move does to the rows. Only the store's `append` and `fork`
write it, in the transaction of the facts: each request with a fact that may
change its rows projected again over its facts as that transaction reads
them, a `rewound` among them; a move that cannot, each state it follows and
the one it leaves alike in or out of `ANSWERABLE` in `REQUEST_MOVES`
(`request_notified`, `request_ran`), is skipped. A history the fold refuses,
a fact no move names or a move its state does not admit, dies the append in
its transaction, nothing written; a skipped move is not folded there, its
writer reading the state first. The memory store keeps the same rows by the
same function. `Store.rebuildOpenRequests` projects it again from the
facts alone, every row deleted and each request's written, a thousand
requests read at a time by their ids in one transaction, holding the appends
that project into it until it ends, and answers the rows written.

What model calls cost is `model_costs`, form 15's table, on Postgres alone: a
row an hour (`hour`, its start in UTC), `caller` (`flow` or `service`), `name`
(the flow's or the service's, empty where there is none), `model` and `rewound`,
its primary key, holding `calls`, `unpriced`, `credits`, `input` and `output`,
sums that are exact (`numeric`). `append` and `fork` move it in the transaction
of the facts, by what `costed` says of the journal before and after: a call adds
to its hour, a correction takes the old price from the call's hour and adds the
new one, and a `rewound` moves the calls it hides to the row of their hour whose
`rewound` is true, each at the price last corrected before it was hidden, since
they were paid for. It is the transaction's last statement, its rows taken in
the order of their key, so that two appends wait for each other on a row and
never in a circle; appends of one flow, model and hour commit one after another.
A row come to no calls stays and is not read. `PostgresStore.refoldCosts({ apply
})` compares the table with every journal and with `apply` writes it whole
again, one statement over the facts, holding back the appends that record a call
until it ends: [refold](../commands/refold.md)'s, which a deploy runs once the
older servers are stopped, since they record calls and do not keep this table.
`periodCost` reads it ([asks, tools and
cost](asks-tools-and-cost.md#what-a-period-cost)).

Whose personal data a stream holds is `person_streams`, form 14's table, on
Postgres alone: `entity_id`, `person`, the id a `person(…)` field of its facts
names, a person's bare, `ada` where the fact holds `ada` or `user:ada`, any
other party's as the fact holds it, and `holds`, whether a `personal(…)` field
of theirs is not empty there; its primary key `(entity_id, person)`, and
`person_streams_person (person, entity_id)`, a person's streams by cursor, those
of one kind of entity told by their ids, which begin with it (`Order:`). A
personal field is the person's named nearest around it; one its fact names
nobody for, an empty id among them, is kept under the person `''`: it is the
first person's the stream names, whom whoever reads the stream finds, so an
append reads nothing to say whose it is. A person's streams still holding their
text are among those where theirs `holds`, or where the row of `''` does. A row
of `''` in a stream naming nobody is text no erasure of a person reaches, found
by that id.

`append` and `fork` write it in the transaction of the facts, `rewound` ones
among them, from the marks of each module's `facts.ts`, which `postgresStore`
is given as `facts` (a generated server's and command runner's `openStore`
hands it the registrations'); a store that appends a module's facts without
them keeps nothing of whose they are. A row is added or its `holds` turned
true, never false, and a row that stands is locked even where nothing in it
changes: an append's rows, a flow's own among them, go in the one statement that
wakes the streams' readers, in the order of the ids, as a page of `psytogen
backfill`'s do, so the two never deadlock on them. Only an erasure, below, turns
`holds` false. An append of no marked kind is as it was. Two modules marking one
kind are refused as the store opens.

A flow's own facts are read by the marks of the flow's schemas, `input` and each
wait's `payload`, from `postgresStore`'s `flows` (`openStore` hands it each
registration's), and its rows name a person by the same bare id. A personal
field no `person(…)` is beside is the starter's (`by`) in an input and the
sender's (`from`) in a payload, an agent, a flow or an outside party being
nobody, `''`. A flow somebody started `holds` for them from its first fact,
since its result and the words of its errors are theirs; a step's result is
whose the step says (`whose`); a child's end, told to its parent, is the child's
starter's. A request's and a receipt's people are read from the fact itself. The
rows are written once the instance's row is kept, which names the flow and its
starter. A message on an outside party's inbox is its sender's, whatever it
holds, and one on a person's own inbox, `user:<id>/inbox`, that person's too,
whoever sent it, both told by the stream's id; on a flow's inbox no flow has
opened it is its sender's, until an erasure reads it with the flow there.

`person_marks`, form 14's too, is the one place that says whether
`person_streams` can be trusted: a row a kind, the `marks` by which every fact
of it was read, a row for `message_received` and for each kind of a request and
a receipt that holds text, and a row a flow, `flow:<name>`, by the marks of its
schemas. `notBackfilled(store, { facts, flows })` answers the marked kinds, and
those five, that have facts and no row of their present marks, which a server
names as it starts; none answered, no stream is missing. `backfillPeople` writes
a kind's row once it has read every fact of it, for [psytogen
backfill](../commands/backfill.md). Else only a store's first append of a kind
touches it: it adds the row where no fact of that kind was recorded before, so a
new project's kinds are never due, and takes away a row of other marks than its
own, so code that marks a kind differently, or no longer, makes it due again. A
kind that had facts at the upgrade has no row, whatever is appended, until it is
backfilled; so with a flow that had instances, which a flow added later is not.
A store opened without a flow, appending an input or a payload of it, takes its
row away. `person_streams` written when a person was kept as a fact holds them,
`user:ada` beside `ada`, is due the same way: the marks say `person by bare id`,
and `backfillPeople` first keeps each such row under the bare id.

A fact's `erased_at`, form 14's column, is when its personal fields were last
emptied, null for a fact as it was recorded; a fork copies it, and no index
holds it. *Erased* is a property read from it and nothing else: no column of an
instance holds it and no state is named so, a flow erased being completed or
failed as it was. `erasureOf(fact, stream)` (`erased.ts`) is the one reading,
`{ at, person?, by?, words }` or `undefined`: `words` is `erased <when>, the
text of <person>, by <by>`, both named by the `person_erased` its stream took in
the same transaction, or `erased <when>` alone where the stream is not given or
two erasures began in one millisecond. A field left empty is never read as
erased, since a person may have typed nothing: the replay, `trace`, `history`, a
condition, `flowFactOf`, a follow, `versions`, `migrate`, `rewind`, an eval and
`psytogen view`'s reads all ask it, and a page is sent the answer.
The words say what happened to the fact and stand beside what is left of it,
which may be another person's.

`eraseStream(store, id, { person, by })` (`erase.ts`) takes one person's text
out of a stream, in place, and is the only thing that changes a fact; first, an
entity's. `person` is their id, `ada` or `user:ada`, one person whichever the
facts hold, `by` the party id of who erases; the marks and the stored read
models are those the store was opened with, `postgresStore`'s `facts`,
`rebuilds` and `flows`, which a generated `openStore` takes from the
registrations. In one transaction each fact holding the person's marked text is
written back with those fields empty (`emptied`), at its kind's current version,
`erased_at` set; its `seq`, kind, `recorded_at`, `tx`, unmarked fields and every
other person's text stay, the person's id among them, and it still reads by its
schema. Text its fact gives no owner is that of the first person the stream
names. The person's row of `person_streams` then holds nothing, and it answers
`{ emptied }`, how many facts it changed: 0 where the stream held none of their
text, nothing written, so it can be run again.

It is recorded as an end from outside is, on the stream itself: `person_erased {
person, by }`, a fact no module's `Fact` reads, appended first. It takes the
stream's next `seq`, so until the commit another append there waits, then lands
above it, a fenced one `StaleWrite`; one in flight there is waited for.

Each stored read model that reads a kind it emptied is then folded again for
that id, as a batch of its rebuild is (`refoldIds`): a corpus's or a memory's
search rows are one. What it holds to the commit is that id's row, so an append
to another stream writes the same table meanwhile. Erasures beside each other
take those rows in one order, by table. A page of `psytogen backfill` and an
erasure wait for each other (`PEOPLE_LOCK`), so none leaves `holds` true over
text that is gone.

A `snapshot`'s row is deleted once that transaction has committed and let the
stream go, a transaction a snapshot, its table locked `IN ACCESS EXCLUSIVE
MODE`: a reader that read the text would save it again after, over no row or
over an emptied one, so it is waited for, and a read begun meanwhile waits for
the delete. No append writes a snapshot. So a transaction of the project's own
that read a snapshot and then appends to the stream lands, and the delete waits
for it; between that commit and the lock a read of the snapshot may still answer
the text. An erasure run inside a transaction of the project's own keeps the
stream to that commit, so the two can still deadlock, and Postgres fails one,
whole: run an erasure in none. `holds` turns false last, unless a fact written
since holds text of the person's, so an erasure stopped before a row was deleted
is found by `personStreams` and finished by the next, which leaves no second
record and answers `{ emptied: 0 }`.

The facts are read and written 500 at a time, and the refold reads the stream
whole, as every fold does. On one machine a stream of 10 facts took 4 ms, one of
10,000 0.2 s and one of 100,000 2 to 5 s, at most 90 MB held; appends to other
streams, into the same read model or none, waited alike. No reader of the feed,
of any kind of fact, takes a fact committed after the erasure began until it
ends, as beside any open transaction.

The same call takes a flow's journal and its inbox, each by its own id.
`ENGINE_TEXT` (`engine-text.ts`) is the one list of the engine's kinds of fact:
the fields of each that can hold a person's text, or why it holds none; no other
field is touched. They hold a person's text alone, so a `person` that is an
agent, a flow or an outside party is `NotErased`, in words. Taken are the
person's marked fields of an input and of a payload, the results their steps say
are theirs (`null` after), the ends of children they started, and, in a flow
they started, its result (`null`) and the words of its errors and refusals
(`''`), which quote what was typed though they name nobody. In another's flow
those stay, the starter's. A refusal is emptied where it stands, its `reason`
and `next` alone, a tool's (`tool_unavailable`) as a rule's, so it still reads
as refused; an ask's holds the engine's words and stays. No refusal says whose
it is. In an always-on agent's journal, one many people share, the words of its
refusals and errors are therefore not the starter's but those of the person
whose turn they stand in: who sent the message last taken, or whom the last step
names. What its next segment carries is that of the people its start names,
`flow_started.whose`, and is taken whole for any of them; `[]` says it is
nobody's, and a segment begun by older code says nothing, and is that of anyone
who wrote to the agent. The instructions an ask records, which repeat a summary
the segment began with, go with its text, `''` after. A step's result that names
nobody is no personal data and is never emptied, but for an ask's or a tool's in
an always-on agent's closed segment that does not say `whose: []`: it may hold
anyone's words, a summary older code made among them, and goes with the first
person taken out of it. Kinds, names, ids, keys, bounds and times stay, so the
instance's row is as it was.

An open flow's journal is left whole and nothing is written on it: its body
reads it again at every resume, so an emptied value could change what it does
next, and a fact put there would fence its run out. Its inbox loses the messages
no wait can take again, those at or under their name's bound, whose copy the
journal holds. What stays is answered as `left`, `{ facts, why }`, and `holds`
stays true: the same call takes it once the flow is over, and nothing makes that
call yet. What a migration carried into a segment's start (its `snapshot`) is
part of that one fact: each answer it holds is emptied as the fact it was, by
the same list, and keeps when, `erased`, beside its `at`. An inbox no flow has
started on is read by nobody: every payload the person sent there is taken at
once, whole (`null`), and none is left; a flow started there later cannot read
one and never acts on it (`PayloadUnread`). The marks read are those of the flow
the store was opened with. What that version states no field for, a payload of a
wait it has dropped or renamed or a field its schema no longer has, no mark
tells of and nothing reads again, so it is taken whole with the rest, for who
sent it, or started the flow with it, and for anyone it names by id; a value
that no longer reads at all, one without a field the schema now requires among
them, goes to `null`, its unmarked fields with it. So after an erasure each fact
holding the person's text is emptied or counted in `left`. A flow an erasure has
emptied a fact or a message of is never rewound, `rewind` dying with those
words, nor migrated ([migrate](../commands/migrate.md)), but where the message
is one it had read and its journal is whole.

`rewind` takes a flow back to a `seq` of its journal: the steps after it run
again, and in the same append each entity those steps recorded on is taken back
to what it held then, one they only read left as it is. A write landing
meanwhile on the flow or one of those fails the whole of it, `StaleWrite`.

A person's own inbox is theirs alone, so an erasure of them takes every message
in it, whole, whoever sent it: an agent, a webhook, nobody. One of somebody who
wrote to it takes what that person sent. In a stream many share, an agent's
inbox or a flow's, what an agent or an outside party sent stays nobody's.

An outside party's inbox is emptied of what the person sent through its gateway,
whole, whatever its delivery is doing, none left; another's message that only
names them is not theirs and still goes out. Each call of the gateway reads its
message first, and one an erasure emptied is passed over, the gateway not
called, so the outside never receives an empty one. A message waiting is never
sent; one whose call is under way, or that failed and is held or due another
attempt, is not sent again, and what that call carried may still arrive. A held
delivery stays held until its `retry`, which passes the message by. The answer
says how many the delivery had not finished with, `undelivered`, `{ facts, why
}`. A message sent afterwards is a new one, and is delivered.

An erasure of an inbox or of an ended journal holds the instance's lock, then
the stream's next `seq`, an append's own order, so a step's commit there waits
for it; it never takes the lock a run holds, so it waits for no step's effect. A
message sent again under an emptied one's key, by the same sender and name, is
that message, whatever it now says, and nothing is recorded. A journal of 4,000
facts, 2,000 of them emptied, took 40 ms. A message whose payload has a mark, or
that lies on a person's or an outside party's inbox, costs its append 0.1 ms
more, the row that says whose it is; any other costs nothing.

The same call takes a request's stream and a service's receipt, each saying on
its own facts whose it is; no mark of the service's own schemas is read. Erased
of whom a request is for (`opened.for`), its call's input is `null` and its
`why`, a decline's and a withdrawal's `reason` are `''`; who declined it, or
ended its flow, loses the words they gave (`by`) and nothing else. The call's
name, who may answer, the answer and the roles stay. A request open, or granted
and not yet run, is left whole, nothing written on it, and answered as `left`:
the same call takes it once it is declined, withdrawn or run. A receipt's
`result` is `null` after an erasure of its caller (`by`) or of whom it was said
to concern (`for`); a receipt of neither, an agent's acting for itself, is
nobody's. Its `input` is a digest and stays, telling two calls under its key
apart ([the service layer](the-service-layer.md)). Each holds its own stream's
next `seq` and no other's.

It is refused `NotErased`, nothing changed, while `notBackfilled` answers any
kind or flow, and on a stream of a flow the store was not opened with; on a
store given no marked facts and no flows it fails `StoreError`.

`readStream(store, id, { person, after?, limit? })` (`read-stream.ts`) reads
what that erasure would take and writes nothing. It answers `{ facts, next? }`:
one call looks at 100 of the stream's facts (`READ_PAGE`), or at `limit`, 500 at
most, and answers those that hold text of the person's, in their order. So a
page may hold few facts or none and not be the last: `next` is the `seq` to give
as `after`, and is absent at the stream's end alone. Each fact is
`{ seq, kind, name?, at, texts, withheld? }`: `name` the step, the message or
the wait a flow's fact names, `texts` their text there, each `{ field, value }`
by its path in the fact, `at` when it was recorded. An answer a migrated
segment's start carries is one of its own, by its own kind and time. Whose a
text is has one rule: the functions that empty a fact ask of each text whom it
would be taken for, and the erasure answers yes where the read notes it and
answers no. An open flow is read like any other. A stream that does not name
them, one erased of them and none at all answer alike, no facts. It takes no
lock and holds nothing between two pages, so a page read beside an erasure gives
what still stands. It fails `PeopleUnread` while `notBackfilled` answers any,
and `NotRead` on a stream of a flow the store was not opened with.

It hands over less than an erasure takes, since a text taken for too many is
lost and one handed to too many is told. Seven kinds of text are kept from the
person though their erasure takes them. `withheld` names five, `{ field, why }`
and none of the text:

- text that may be several people's at once: a start's whose `whose` names
  several, a step's `instructions` where the step is another's or stands in
  another's turn, an unavailable tool's words where the step is said to be one
  person's in a flow another started, and the result of a receipt whose `by` and
  `for` are two people;
- a marked field of an entity's fact where the field that says whose it is names
  nobody, such as what a caller not signed in wrote;
- a payload or an input, whole, where the flow's version states no field for
  some of it, from who sent it too; the marked fields it does state are handed
  over;
- what another person wrote to them: a message in their own inbox or the reason
  given of their request, which is handed to who wrote it, and the reason given
  for ending their flow or for correcting what a call of it cost;
- in an always-on agent's journal, the words of an error, a refusal or its end
  that stand in their turn and do not say whose they are: they may quote what
  others told it.

Two are an always-on agent's own and are not told of at all:

- an ask's or a tool's answer that names nobody;
- what a segment begun by older code began with, the instructions that repeat it
  among them.

What is handed over may still quote others where the fact says it is the
person's: what an always-on agent answered in their turn, its calls to tools and
the requests it opened for them among it, and a flow's result and its errors,
which are its starter's here as in an erasure, though others wrote to the flow:
a step's `whose` says otherwise. An ask's `instructions` in their own flow are
handed over too, the project's own words in them. A fact that names the person
and holds no text of theirs, an acceptance among them, is not in the answer.

`erasure.erasePerson` ([a project's GDPR support](project-gdpr.md)) also takes
what no fact stands behind and `eraseStream` alone leaves: their account,
sessions, keys and verifications, their files and the rows of `add table`.
What of a person no erasure reaches, that one included:

- a row of a table written by hand, until an entry of `holdings.ts` erases it:
  `check` says so where a column is marked `person(…)` ([tables](tables.md));
- what a gateway answered, or said as it failed, of a message they sent, in its
  delivery's journal, all of the text where the outside system echoes it: have
  the gateway answer an id and fail with a status, never with a response's body;
  and what was delivered already, outside;
- a message an agent or a flow sent through a delivering gateway for them, which
  is nobody's;
- a message an outside party sent, a webhook's call among them, in an inbox
  other than their own: it is nobody's;
- in an always-on agent's journal, their turns in its open segment, until
  `endPersonStreams`, below, has had it go on without them; and their words in
  an answer it gave somebody else, where it acts for itself and has one memory
  of everybody;
- their words in another person's stream, a document of theirs quoted in an
  answer among them, which go when that person's stream is erased;
- a field of the project's own no mark is on, an agent's persona, and the ids
  of parties, entities and flows, who called a model outside a flow
  (`model_called`) and who corrected a cost among them;
- what was copied out of the database, recorded evals and `history` files,
  exported traces, logs and backups, and the database's own dead rows until
  they are vacuumed;
- the memory of an always-on agent that acts for itself, which is the agent's
  own, as a participant's notes of a group conversation are theirs: its
  `summary` and `recent` as each segment began with them, its closed segments
  too, the step that made a summary and the instructions an ask repeats one in.
  What they told it may remain there for as long as its summary keeps it, and
  may be forgotten as the summary is condensed; `kept` says so. What an engineer
  who needs otherwise does is in [a project's agents](project-agents.md).

`personStreams(store, { person, after? })` (`person-streams.ts`) is the one way
a person's streams are found: a page of those that name them, theirs and
others', from `person_streams` by its index `person_streams_person`, never from
the facts. A request names whom it is for, whether it holds a word or none. It
is in id order, 100 streams at most (`PERSON_PAGE`), each `{ id, holds }`, and
`next`, the id to give as `after`, where the page is full. `holds` is whether
text of theirs may stand there, theirs or nobody's by its fact; a stream that
only names them is in it with `holds` false. It writes nothing and holds nothing
between two pages, so a stream begun meanwhile is met where its id is past the
cursor, else by the next walk. `person` is their id, `ada` or `user:ada`; an
agent, a flow or an outside party dies. While `notBackfilled` answers any kind
it fails `PeopleUnread`, in an erasure's words.

`endPersonStreams(store, { person, by, reason, after? })` (`person-end.ts`)
reads the same page and ends what of theirs runs on it, before an erasure, which
leaves what runs whole. It answers the page with `ended`, `withdrawn`, `left`,
and `kept`, the ids and, of each left or kept, why. What is `left` goes once
what its why names is done and this is called again; what is `kept` no
erasure takes, and nobody waits for it:

- a flow they started is ended by `endFlow`, its state `ended`, the requests it
  held withdrawn, a child whose start names nobody running on as after any end;
  another person's flow is on the page and is not touched;
- an always-on agent (`agent:<id>`) whose open segment holds text of theirs, or
  whose inbox a message of theirs it has not read, whoever started it, is sent
  `renew { without }` once the page's requests are withdrawn: at its next turn's
  boundary it closes into a segment without them and goes on
  ([a project's agent types](project-agent-types.md)). It is left until it has,
  told once however often this is called, a held one until it is resumed, which
  its why says; from then on its closed segments are erased like any flow that
  is over. One with one memory of everybody is then in `kept`, `{ id, why }`,
  each time this is called and after its end too, and `eraseStream` answers the
  same `kept` of its journal and its inbox. One whose flow has no such wait is
  left;
- a flow a worker is running this moment is left, as `endFlow` refuses it, the
  one that makes this call among them;
- a request for them that waits for its answer in a flow that goes on is
  withdrawn, and the same append tells that flow `{ request, granted: false }`,
  as an answer would, so it does not wait for one nobody can give; one already
  granted is left until its call has run.

Each is an append of its own and the walk holds no lock between two, so one that
stopped is run again, from its start or from any cursor, and one that finds
nothing running writes nothing. An end and a withdrawal are appends like any
other, which take their streams in one order, so neither deadlocks with an
append or an erasure there, nor with a run that takes no lock (`runFlow`): one
of those two lands and the other is `StaleWrite`. On one machine the 10,000
streams of one person among 200,000 were read in 0.2 s and, all of them flows
waiting, ended in 20 s, 2 ms each.

`Store.waitingFor({ person: { id, role? }, before?, limit })` is a page of the
requests whose rule names `user:<id>` or `role:<role>`, each once, newest
opened first, after `before`, the last of the page before, even one since
answered, a `before` naming no request, or one whose rule as it opened names
neither the person nor their role (`openedFor`), answering none, so a page
under another's request tells nothing of it: each address read backward
to the limit by an index, the primary key, or below a cursor
`open_requests_opened` where the planner prefers it, the page's requests
read whole and folded by `requestOf`, never taken from the rows, each a
`WaitingRequest`
(`request`, `flow`, read from the id by `requestFlow`, `call`, `for`, `why`,
`since`, when it opened, and `notified`, whether the person was) while its
state is one an answer moves from (`ANSWERABLE`), so a page reads at most its
limit an address whatever was ever asked. `Store.waitingCount({ person,
limit })` is `{ count, more }` of the same requests, folded the same, to
`limit`. Neither takes a caller nor decides who may answer: a service hands
its own caller's id and role, and `answerRequest`, which reads the facts
alone, admits an answer. A person with no id, a page's `limit` over
`WAITING_MOST`, 100, and a count's over `WAITING_COUNT_MOST`, 1,000, die.

`waitingForPeople(store, { flows, before?, limit })` is a page, `{ waits, next
}`, of everything that waits for a person, whoever they are, in every instance,
newest first. Each of `waits` has the instance's `id`, its `flow`, `since`, when
it began to wait, `may`, who may answer it, and one of four `kind`s:
- `request`, a request still open (`ANSWERABLE`), once whatever number its rule
  names: `request`, `call`, `for` and `why` as it opened, `may` its rule's
  addresses;
- `wait`, an instance at a `waitFor` that a person answers: `wait`, its name,
  and `until`, its deadline when it has one;
- `guard`, an instance a guard paused: the same, and `reason`, what the guard
  said;
- `held`, a held instance: the hold's `reason` (`holdReasonOf`) and `step`.

Who answers a wait is stated in the code and not in the journal, so the caller
gives `flows`, each `{ name, waits }` with each wait's `{ answer }`: a flow as
the project defines it, or as the map lists it, and a delivering gateway's
deliveries under the gateway's name with who answers their `retry`. `may` is
`user:<id>` for a wait its starter answers, or `role:<name>`, `signed-in` or
`anyone`; empty where nobody may, the starter being no person or the flow
stating no `retry` for a hold, which `psytogen resume` still sets going; and
`undefined` where `flows` states no such flow or wait, as for an instance of an
older version, listed since nothing shows that no person is awaited.

A wait is judged by its own name, not by the others its `or` lists. One a flow
answers (`answeredBySignal`) is left out, and so, where the flow states no other
rule for it, are `message`, `*`, `request` and `renew`: a conversation idle
until its next message waits for nobody, and an agent waiting for the answer to
a request is listed by that request. A timer is left out. `before` is the `next`
of the page before, a place among the requests and one among the instances, and
`next` is `undefined` at the end: what began to wait since is not met on that
walk. A wait carried into a later segment began where that segment opened it. A
`limit` over `WAITING_MOST`, 100, dies. The requests are read by
`open_requests_opened` to the limit, the instances by reading every open row
held or waiting, with no index of their own: on one machine a page of 50 with
100,000 waiting among 400,000 rows took 60 to 80 ms. It takes no caller and
decides nothing: a `call`, a `why` and a guard's `reason` may hold a person's
words, and who may read them is for whoever shows the list to say.

The running system is read a page at a time by nine functions of a Postgres
store, each writing nothing and each by an index the store requires:
`statePage(store, { state?, flow?, reason?, before?, limit })`, the open rows,
of `state` and of `flow` when given, each an `InstanceRead`: `FIRST_STATES`
first in their order, then by `due` with none last, then `id` in byte order, a
`state` that is not open dying; given a `reason`, one of `HOLD_REASONS`, the
held rows whose hold records it alone, by `instances_held` in the same order, a
`reason` not among them, or a `state` other than `held` with one, dying;
`endedPage(store, { state?, flow?, before?, limit })`, the ended rows, of
`state` (`completed`, `failed`, `ended` or `closed`, `FLOW_ENDS`) and of `flow`
when given, each an `InstanceRead`, newest first by when each ended (`ENDED_AT`)
and then `id` in byte order, highest first, by `instances_over` one branch a
state read backward to the limit, with a flow by `instances_flow_over`, the flow
matched by `= ANY` and each branch ordered by it first, the branches merged, so
a page reads at most its limit a branch whatever the ended rows hold, a `state`
not ended dying;
`endedCount(store, { state, flow?, limit })`, `{ count, more }`, the rows of
one ended state, of `flow` when given, counted to `limit`, `more` when there
are more, by `instances_state` read in its order, a flow matched by `= ANY` so
that order still holds, so its cost is the limit's, never the table's, a
`limit` over `ENDED_COUNT_MOST`, 10,000, dying: no exact count of an ended
state is a bounded read;
`flowCounts(store, { after?, limit })`, `{ every, flows }`: every flow's rows
of each open state and its ended rows, then those of the next `FLOWS_A_PAGE`,
50, flows holding a row after `after`, the last flow of the page before, by
name in the database's order of `flow`, each a `{ count, more }` to `limit`, a
flow's ended rows one count of its four states, in one statement: each next
flow the least of each state's next by `instances_state`, one entry a state;
each count read in the flow's order, by `instances_state` or, the ended rows,
`instances_flow_over`, a flow matched by `= ANY` so that order still holds
and the limit written as a sub-select, which the planner cannot fold, so it
keeps to the index to the limit rather than reading a flow's rows of a state
whole by a bitmap where it expects fewer; a call reads at most `limit + 1`
entries a count and 450 finding its flows, 357,807 at the most, a `limit`
over `FLOW_COUNT_MOST`, 1,000, dying;
`comingUp(store, { before?, limit })`, the rows with a `due`, by
`due` and then `id` in byte order, only an open row having one;
`dueCounts(store, { bounds, limit })`, `{ count, more }` for each span
`bounds` cuts, in order: the rows with a `due` before the first bound, from
each bound to the next, and from the last on, a row due at a bound counted in
the span it opens, no bound one span of every row with a `due`, each counted
to `limit`, by `instances_due` read in its order from each span's start to
`limit + 1` entries, those before the span's end counted, so it reads at most
`limit + 1` entries a span, never the rows, issued unprepared, planned with
its values; a bound not later than the one
before, or a `limit` times the spans over `DUE_COUNT_MOST`, 5,000, dying: no
exact count of a span is a bounded read;
`heldCounts(store, { flow?, limit })`, `{ reasons, none }`: the held rows of
each of `HOLD_REASONS`, and in `none` those whose hold records none of them (a
row folded before its fold kept the word, or a `flow_held` the runner did not
write), of `flow` when given, each a `{ count, more }` to `limit`, by
`instances_held` read in its order to `limit + 1` entries a count, a flow
matched by `= ANY` and so read past the other flows' held rows of that reason,
a `limit` over `HELD_COUNT_MOST`, 1,000, dying;
`latestFacts(store, { before?, limit })`, the facts of every entity, raw,
newest first by the facts table's `id`, its primary key; and
`latestOfKind(store, { kind, before?, limit })`, the facts of one `kind`, raw,
newest first by `tx`, the transaction that wrote each, and then `id`, by
`facts_feed` read backward: the page's limit of its kind's range and one probe
for `before`, whatever the other kinds hold, or a kind of a few facts read whole
where the planner costs that less. That order is not `latestFacts`': where two
transactions overlapped, the facts of the one that took its `tx` first come
below the other's, though written after them, and no index orders one kind's
facts by `id` alone. `statePage` and
`comingUp` read `instances_open` one branch a state, each in the index's order
to the limit, the branches merged (`comingUp` with no place first), so a page
not narrowed by a flow reads its limit a branch, never the open rows. A page
of one flow reads in a branch its limit and the other flows' rows it passes,
or that flow's rows of the state by `instances_state`, whichever the planner
costs less, so its cost follows the flow's share of the open rows, not their
number. Each state is written into its branch, so the index's condition is
proven of it, and the flow, the cursor and the limit are parameters. Both are
issued unprepared, planned with their values each time: a prepared
statement's generic plan is costed for a tenth of the rows whatever the
limit, and reads a page of a flow few rows hold past every other flow's row.
A page's `before` is the last row or fact of the
page before, as it was read: a page goes on from that row's place when it was
read, so a row that has not moved is neither skipped nor repeated, and one that
moved between two pages may be met twice or not at all on that walk; a `before`
naming a fact never written answers none, and a kind's page goes on from its
`before`'s place whatever that fact's kind; a fact committed after a page was
read at a place above its last, by `id` or by `tx`, is not met on that walk,
and a read from the top meets it; an ended page's `before` that is not
over has no place among the ended rows and dies, so the page never ends early
in silence. The ended reads match a flow by `= ANY`, never `=`: Postgres drops
from an order a column `=` fixes, and then reads a flow's page by
`instances_over` past the other flows' newer rows, a flow most rows held long
ago read past every row ended since; ordered by the flow first, only
`instances_flow_over` serves the page, or where the planner costs it less a
flow's few rows of a state whole or after the cursor: never another flow's rows
nor the table. A state is the row's, its lifecycle the fold's, never worked out
again.
A `limit` that is not a whole number of at least 1 dies.

An instance is read with its children, what its steps cost, the steps it
completed, its facts with its children's and the acts performed on it by five
more functions of a Postgres store, each writing nothing:
`childPage(store, { parent, before?, limit })`, the flows `parent`'s steps
started, each by its thread's current segment, a row naming `parent` not
`closed` (`NOT_CLOSED`: a child's next segment keeps its parent, a child's
children name the child, so a read is one level), each an `InstanceRead`,
newest first by `started_at` and then `id` in byte order, after the place of
the row `before` names, none when that row is no child of `parent`, by
`instances_parent` read backward to the limit; `childCount(store, { parent,
limit })`, `{ count, more, completed }`, those rows counted to `limit` oldest
first and the `completed` among the `limit + 1` read, to `limit`, both at least
what they say when `more`, a `limit` over `CHILD_COUNT_MOST`, 10,000, dying;
`completedSteps(store, { ids, limit })`, `{ steps, more }`, the visible
`step_completed`, `answer_misfit` and `answer_lost` facts of the journals of
`ids`, the kinds
whose `cost` the spend reads, a step a rewind hid none, as `visible` keeps them
and the condition and a budget count them, each `{ id, seq, kind, step, cost }`,
its `credits` as last corrected ([a corrected
cost](asks-tools-and-cost.md#a-corrected-cost)),
at most `limit` by kind and then `entity_id` and in no order within one, `more`
when there are more, by `facts_kind_entity` read to `limit + 1` entries;
`familyFacts(store, { id, before?, limit })`, the facts of `id`'s
journal and of every segment of each flow its steps started, one level, raw,
newest first by the facts table's `id`, after `before` as `latestFacts` takes
it: in one statement the family read to `FAMILY_MOST`, 1,000, journals, a
larger one failing `FamilyTooLarge` (`familyFacts: <id> and its children's
segments are more than 1000 journals; next: read its facts and each child's by
childPage and their ids`), so no page is of part of a family; then each
journal's newest fact below the cursor, one entry of `facts_entity_id_seq_key`,
and the facts of only the `limit` journals whose newest is highest, so a page
reads the family's journals once and at most `limit` facts of each of `limit`
of them; and `actsOn(store, { id, before?, limit })`, the acts performed on
`id` (`isAct`, exported by `@psytogen/flow`: a `flow_resumed`, and the
`flow_failed` that `endFlow` writes or the `flow_closed` of `migrate`, each
giving a `reason`), raw, each naming who performed it in its `by` where one was
given, newest first by `seq`,
below `before`'s, none when `before` is of another entity, each kind by
`facts_kind_entity`, so a page reads the instance's acts and none of its other
facts. What steps cost is `costOfSteps(steps)`, `{ calls, unpriced, credits,
input, output, models }`, the condition's rule, its `costOf` calling it: a step
with a cost object a call, one with no `credits` unpriced, the credits summed
as `spentOf` sums them, a token count that is no finite number adding none,
and by each `model` its cost names, in byte order. No total is kept, so a
figure read with `more` is at least what it says. An instance's cost with its
children's is `completedSteps` of its id and of each segment of each child
(`segmentsOf`), one level, where the condition's `rolled` walks every flow its
steps named and reads each journal whole.

A store is opened with `postgresStore(connectionString, { maxConnections?,
callerStatement?, facts?, rebuilds? })`, the connection string a string or held
`Redacted` and handed to the pool held so. `callerStatement` is the store's
caller statement,
which every runner stages first on a commit of a caller holding a role ([the
service layer](the-service-layer.md)); a store wrapping it keeps it.
`connectionStringProblem` refuses one before the pool is made, and the
store fails `StoreError` with that cause, naming nothing of the string. One
that is no URL has the cause `the connection string is not a URL`, since
Node's parse error holds the string. One whose path, query or fragment holds
an `@` has the cause `the connection string holds an @ after its host; give
the password before the host, as
postgres://<user>:<password>@<host>/<database>, percent-escaped`, since an
unescaped `/`, `?` or `#` ends the host. One holding `password` in its query
has the cause `the connection string holds a password in its query; give it
before the host, as postgres://<user>:<password>@<host>/<database>,
percent-escaped`, and one holding a key the store does not read has the cause
`the connection string holds a key in its query the store does not read; keep
only host, port, user, dbname, options, application_name, connect_timeout and
sslmode there`, since the driver and Postgres quote a query's value. An `@`
of the query is written `%40`.

The day's count of a user's starts, and a stored read model's rebuild, are the
engine's. `startsAndSignalsIn(writes)` reads the starts from outside a flow and
the messages the writes record, each by its sender's party id: a start with no
parent at a thread's first segment, the start the count counts, so a later
segment or a
child takes no lock and no count. `startedInTheLastDay(store, flow, by)` is how
many of that flow the party `by` started from outside a flow in the last day, by
the database's clock, read from the rows by `instances_by`: a row at segment 1
with
no parent is counted, `a#1` and `a#02` among them, and a fork's copy as its
original (`flow_started` and `recordedAt` copied), and a later segment
(`<first>#<n>`, `n` 2 or more, which only a close's `continueAs` writes) and a
flow a step started, its child among them, are not. `capStarts(store, caps)`
caps on `append` each start by a user of a flow `caps.mostOf` caps by that count
alone: the lock (`STARTS_LOCK` and the hash of `<flow>:<by>`), the count, the
append and the count again in one transaction, the append refused when the last
start it wrote found the count at the cap or above (a start is admitted while
the count before it is below the cap), so a later segment or a child, which the
count leaves out, is never refused; one refused dies with `caps.over`'s value
and the count before it, nothing written; a store with no database appends with
no count. `rebuildReadModel(store, model)` refolds one in batches of
`REBUILD_BATCH`, each by `refoldIds` with its tables locked, and fails
`StoreError` on a store with no database, no statement run. `StartsADay`,
`ReadModelRebuild` and `Rebuilt` are the types; `STARTS_LOCK` and
`REBUILD_BATCH` the constants.

The feed: a fact read after its commit (`readFeed`, `feed.ts`). The column
`tx bigint NOT NULL DEFAULT ((pg_current_xact_id())::text)::bigint` is the
transaction that wrote a fact; its default is volatile, so a table made before
form 3 is rewritten once, each older fact taking the transaction that added the
column. `readFeed(store, from, kinds)` answers the facts of `kinds` after the
position `from` (`FeedPosition { tx, id }`, `FEED_START` before every fact) in
`(tx, id)` order, at most 50, the position after them, and `held`, in two
statements, each on a snapshot of its own, so inside a transaction it dies. The
first names the transactions of its `pg_current_snapshot()` that
`pg_stat_activity` places in another database; the second reads a range of
`facts_feed` a kind, below the horizon, the oldest transaction still running
that the first did not name, so one of another database that ends or begins
meanwhile puts no fact committed before the read above the horizon. A fact below
the horizon has committed or never will, so no fact committing later is passed
over, which an `id` alone would do (it is taken at insert and committed in any
order). A transaction of another database cannot write here and is passed, which
needs no privilege of the role; a prepared one, which no session holds, is
waited for; one of this database left open holds the horizon, and the feed waits
for it, never skips: `held` is that transaction, and a feeder held by the same
one for an interval prints one line naming it. A full page ends at its last
fact, a short one at the horizon.
What a reader may rely on: every committed fact of its kinds, from where its
`from` starts it (below), is handed, after its commit, at least once; a page
holds one transaction's facts in the order written. Not on order across
transactions: a transaction that took its id first and then wrote an
entity's next fact, fenced after a later transaction's
commit, comes first, so one entity's facts can be handed out of their `seq`
order, and a reader folding a page in its order would fold them wrongly. Not
on being handed a fact once: a failed `take`, a restart and a second worker
hand it again. So a reader reads each entity it is handed from its own
position, as an `after` read model reads from its row's `seq`, and does
nothing for a fact it took before.
A reader (`FeedReader { name, kinds, from, take }`) is fed by `runFeeder(store,
readers)`, which the generated worker runs for every `after` read model: a
pass at once, at each of the store's wakes gathered for 50 ms, and every 2
seconds when none comes; each pass hands `take` the feed a page at a time from
the reader's position until a page comes back short, and a pass that fails or
dies keeps the position, so the same page is handed again 2 seconds later,
never at a wake, a page that always fails costing one pass an interval. Every
worker feeds every reader, so each fact is taken once in effect and once a
worker in work.
What a reader took is known from what it wrote, never from its position, which
says where its next read starts. The position is the fact `fed { upTo }` on
`<name>/feed` (`feedOf`), the last fact there, recorded fenced at that
entity's highest once a page has been taken since the last record, so a
restart hands again fewer than two pages; a worker whose record loses the
fence reads the other's and keeps the later. A reader with no position, no
fact on `<name>/feed` or a `rewound` its last, starts where its `from`, which
every reader gives, says: `"start"`, an `after` read model's, before every
fact, so it is handed everything again and does nothing twice; `"now"`, a
reaction's, at the horizon, which its pass reads and records, fenced at that
entity's highest, before it takes anything, a worker whose record loses the
fence taking the one recorded. For a reader `from: "now"`, and only there, the
position decides more than where the next read starts: the horizon it records
is the line below which no fact is ever handed, and a position lost is a new
line: the facts committed since it last read and not yet taken are passed
over, and none it took is handed again.

A reaction: a flow whose `flow(…)` lists `on: ["<kind>", …]`, the kinds of fact
that start it, its `input` the engine's own `ReactionInput { entityId, seq,
kind }`: `flow` refuses `on` beside any other, since a stricter schema could
refuse a fact and stop the reader before every fact behind it. The worker feeds
one reader for each (`reactionsOf(store, flows)`, named the flow's name, its
position `<flow>/feed`), whose `take` starts the flow, after the fact's commit,
at `<flow>:<entityId>@<seq>` with that input and no `by`, fenced at the id's
first `seq`: a fact handed twice starts it once, and what the reaction took is
the flow under that key. Nothing else starts it: a step's `started` or a
service's `stageStart` of a flow listing `on` dies (`… flow <name> lists on, so
the facts of those kinds start it and nothing else does; next: write a fact of
one of its kinds, or start a flow that lists no on`), and `check` reports a flow
whose step starts one (`reaction-started`), so no caller takes a fact's key
before it; `runFlow` and `startFlow`, which a test or an eval calls, are not
refused. A `message_received` is handed only on a person's inbox
(`user:<id>/inbox`); one on a flow's inbox is that flow's, taken by its waits,
and an outside party's inbox is its delivery's thread's, so neither a message to
it nor the `retry` that resumes its delivery is handed. The reaction's work is
the flow's steps, so a fact it cannot handle is the flow's failed run, retried
and held as any (`retry` resumes it, `psytogen end` ends it), and the reader
goes on to the next fact.
The key is held to the rule of any flow's id (`flowIdProblem`), not to that of
an id typed from outside, so an entity holding `~` or more than 1,024 bytes is
reacted to; a module's write or a party's message takes no entity id past 2,048
bytes ([the flow at run time](the-flow-at-run-time.md)), so the key fits the
indexes; a fact appended raw, by no service, on a longer one can stop its
reaction there. The ids' budget, measured: `instances_flow_over` holds a
flow's name beside an ended row's id, so a flow's name takes at most 128 UTF-8
bytes (`MOST_FLOW_NAME_BYTES`; `flow` throws `flow <name>: its name is <n>
bytes, and a flow's name takes at most 128; next: name it shorter` where it is
declared, nothing stored read against it), under which an id of 2,524 bytes
ends; a reaction's id on a 2,048-byte entity, 2,188 at most, ends with 336 to
spare, and a step's child's id and its parent's take at most 2,513 together
(`MOST_FAMILY_BYTES`: 2,524 less a segment's `#<n>`), the run that starts one
longer dying (`starts a child at "<id>", whose id and its parent's take <n>
bytes, and a step's child takes at most 2513 with its parent's; next: start the
child at a shorter id`), so every instance that starts can end. A start that
fails (the store unreachable) prints `reaction <flow>: <failure>` and is tried
again an interval later from that fact, the
facts after it waiting. Each fact starts a flow of its own and the flows run in
no order, two facts of one entity or two messages to one party among them, so a
reaction relies on the fact's place alone and reads what it needs there. Its
start records no `by`: its steps run for no person, as a caller not signed in
(`anyone` admits them, `signed-in` and a role refuse them), and no cap on a
person's starts or an address's counts it; a message that sets one going was
counted where it was sent, by its address when its sender was not signed in
(`ADDRESS_SIGNALS`), and by nothing when a signed-in person sent it, as their
signals are not.
A reaction acts only on facts committed after it first runs: its reader is
`from: "now"`, so a fact of a transaction below the horizon its first pass
recorded starts nothing, and every fact at or above it starts its flow once. A
fact committed before that pass by a transaction newer than one of this
database still open then is above the horizon, and is taken. A worker that
dies before its record lands has taken nothing, and the next pass that records
is the reaction's first run; one that dies after it resumes from the record,
no fact before it handed and none after it passed over. Two workers starting
it at once take the one record that lands. A name is the reaction: a reacting
flow renamed is a new reaction, its position `<new name>/feed`, so it too acts
only on facts committed after it first runs, and one named back to a name it
had resumes that name's position, so the facts committed after the position
that name last recorded are acted on under it, those the other name acted on
among them. A kind added to `on` has no first run of its own: it is read from
the position the reaction last recorded, so a fact of that kind committed
after that position starts its flow, one committed before the kind was added
among them, and one committed before that position starts nothing. A project
that wants facts already stored acted on runs a one-off script from its
shell, kept outside the server's code (`backend/src` in a generated project,
where `check` would name its `reactionsOf` as a line of unread text): it
chooses the facts by any query and hands them to the reaction's own `take`,
`reactionsOf(store, [flow])[0].take(store.sql, facts)`, which starts each at
the key the feeder would, so a fact already taken starts nothing and the
script may run again. A reaction that writes a fact of a kind it lists
starts again on it, without end, as a flow that starts itself does; `check`
reports a kind no module's facts hold, the engine's own among them
(`reaction-unowned`, [declarations](declarations.md)).
A deploy's own two tables, in the schema `psytogen_deploy`
([a project's deployment](project-deploy.md), *The pause*), are no part of this
shape: `required` does not ask for them, no fact is in them, and `refold`,
`versions` read none of them; `plan` reads what the
last deploy kept of its flows ([plan](../commands/plan.md)).
