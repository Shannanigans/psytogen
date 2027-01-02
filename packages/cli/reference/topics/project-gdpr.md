# A project's GDPR support

What `psytogen add gdpr` writes, for a project with sign-in
([add gdpr](../commands/add-gdpr.md)).

- Acceptance: `backend/src/modules/Acceptance/` records who accepted which
  policy, one stream a person, by their account's id. Its facts are
  `PolicyAccepted`, the policy, the version, the `hash` of its text, the time
  and the person; `ConsentDeclined`, the same of a consent said no to; and
  `ConsentWithdrawn`, the policy, the time and the person. The person is
  marked `person(…)` ([declarations](declarations.md)); no fact holds text of
  theirs, so an erasure leaves all three.
- `acceptance.accept({ policies, declined? })` answers several policies in one
  commit, or none: each is `{ policy, version }`, the version the caller was
  shown, which must be the one in force, and the fact holds the hash of its
  text. Any other version, one to come, a policy not yet in force and an
  unknown one are refused `not found`, in the same words; one that asks
  nothing, one named twice, and terms among `declined` are refused `invalid`.
  Answered so already, it records nothing more. Calls at one moment are each
  answered as done: one that finds the caller's answers moved is run again, up
  to ten times, and only then refused `conflict`.
- `declined` names consents the caller says no to: one fact, `ConsentDeclined`,
  no longer owed until a version asked again. It ends a consent given to an
  earlier version, and can be given later. `acceptancesList` leaves it out.
- `acceptance.withdraw({ policy })` withdraws a consent the caller gave.
  A policy that asks `acceptance`, such as terms, is refused `invalid`, as is
  a consent never given. Withdrawn already, the call writes nothing; a
  consent may be given again.
- `acceptance.owed()` answers `policies`, each policy in force with what it
  `asks` and the version of it the caller has `accepted`, `null` where they
  never did, declined it or withdrew it; `stopped`, whether what needs a
  sign-in is refused the caller until they accept, worked out by `isStopped`,
  which the gate asks too; and `owed`, what the caller is still to answer,
  each `{ policy, asks, version, again }`: a policy in force that asks
  something and that they never answered (`again` false), or answered before a
  version, in force since, whose `askAgain` is true (`again` true). A version
  whose `askAgain` is false is asked of nobody who answered an earlier one. A
  withdrawal is an answer: the consent is not owed again until such a version.
  `owedOf` in `owed.ts` alone works it out, and no table holds it.
  `acceptance.owed` takes nothing, and a call by hand still sends `{}`,
  `GET /trpc/acceptance.owed?input=%7B%7D`: with no `input` it is answered 400.
- Whoever owes an acceptance is a stranger to every service but those listed
  below, by `gate.ts`, the one check, asked for a browser, a key and an agent
  acting for them alike; an admin is asked as anyone is. What needs a sign-in
  refuses them `forbidden`, code `POLICIES_OWED`: `data.refused` of a tRPC
  error, `code` of a route's answer; an agent's tool and an MCP tool say it in
  words. What anyone may call answers them, and records them, as it would a
  stranger, unless its route or tool itself asks for a sign-in
  (`requireSession`, `protectedProcedure`). A service that hides from a
  stranger as `not found` answers so, the code beside it. A consent owed stops
  nothing.
- An agent never answers for the person it acts for. `add surface --binding
  agent` offers `accept` and `withdraw` marked `approval: true`: the call is
  put to that person, and recorded once they grant it, as theirs. Keep the
  mark. While they owe terms they can grant nothing, so terms are accepted by
  their own call.
- Open to them as themselves are the services a module names in `ungated` of
  its own `registration.ts`: the three above; `ask`, `asked` and `cancel` of
  their own erasure; `exported`, their own data; `open` of `Files`, a file of
  theirs, where `add files` ran; `policies.read`; and `auth.me`, who they
  are. To leave another open, name it there: `ungated: [<service>]`.
  Signing out is no service.
- Not asked: a step of a flow already begun that is no tool, a follow already
  open, a call of an agent's tool a person granted, which runs for whoever
  granted it, a route that calls no service by `handle`, the sign-in library's
  own among them, and a command, run by whoever holds the server's shell, so
  that `acceptances` can be rebuilt when every admin reads as owing.
- `acceptance.acceptancesList({ policy, version, before?, limit? })` answers
  an admin who accepted that version, a row an acceptance, a page at a time by
  the cursor `next`: `person`, `standing` (`accepted`, or `withdrawn` where
  they withdrew the consent since, with `withdrawn_at`), `hash` and `at`. One
  who accepted a later version since is still listed under this one. Its rule
  is `mayListAll` in `rule.ts`; the other three ask `mayAnswer`, any signed-in
  person, for themself alone.
- The read model `acceptances` is kept inline, so what a person owes is
  read as they answered it ([read models](project-read-models.md)). Its table
  `acceptances` holds a row a person, and `acceptance_answers` a row an
  acceptance, by policy, version and person, the index the list reads.

## A person is asked

Each client has the page `accept` (`src/pages/AcceptPage.tsx`), at
`<base>/accept`, behind the sign-in. It lists each policy owed, at the version
to accept, and each consent owed with a choice to agree or decline, neither
chosen beforehand; one button sends every answer in one `acceptance.accept`,
and the person goes on to where they were going, `?next=`, a path under the
same client's base or else home. Terms cannot be declined there: the page
offers to sign out, or to be erased, which files `erasure.ask` once it is
confirmed, says when it runs and offers to call it off. An answer refused, its
version no longer the one in force, is told in the page's own words and the
list is read again. Whoever owes a consent alone may go on without answering,
by a link. Whoever owes nothing is sent on.

They are taken there in two ways, both by `takenTo` in the client's
`src/terms.ts`:

- by a refusal: `termsLink`, first of the links in `src/trpc.ts`, reads the
  code `POLICIES_OWED` of any call the browser makes. The call it was refused
  to is never answered, so the page left shows no error first;
- before one: the guard, `components/AuthRequiredRoute.tsx`, asks
  `acceptance.owed` by `src/terms-guard.ts`: in an `ssr` client on the server,
  before any loader of a page behind the sign-in runs, one read a request; in
  a `spa` client once, when the person is signed in. The guard alone takes
  there whoever owes only a consent, once a sign-in.

A loader of an `ssr` page open to anyone is asked by neither: whoever owes
terms is a stranger to it.

A consent owed refuses them nothing, so it is asked once a sign-in: the page,
once shown, sets the cookie `consent_asked=1`, which says nothing of the person
and which the guard of every client of the project reads (`takenIn`, in
`src/terms.ts`). They agree or decline, and that version is not asked again; a
later one is where its `askAgain` is true. Whoever goes on without answering is
asked at their next sign-in: every sign-in and sign-out made by `authClient`
removes the cookie (`askAnew`, given to it in `src/auth.ts`), and so does
closing the browser; a page that signs people in without `authClient` removes
it itself. One already signed in as a new version comes into force is
asked at the next page behind the sign-in that they load, unless the page was
shown them in that sign-in. A request by a key is never taken there for a
consent. They change their mind on [their own page](#a-persons-own-page).

`src/policy-pages.ts` names each policy's page, which the list links to, at
the version asked. `psytogen add page <name> --path </p> --policy <policy>`
adds its line; a policy with no page in that client is named without a link,
so give each one that asks something a page.

## A person's own page

Each client has the page `myData` (`src/pages/MyDataPage.tsx`), at
`<base>/my-data`, behind the sign-in, which the home page links to. Whoever
owes terms is taken to `accept` first, as from any page. There a person may:

- save their data: one press asks `erasure.exported` page after page until no
  `next` is answered, and saves the whole as one file, `my-data.json`,
  `{ person, items }`. None of it is shown. Each file they keep is then a link
  to `/api/files/<hash>`. A page refused for too many requests is asked again
  after 10 seconds, then 20, then 40; refused still, or failed any other way,
  the export saves nothing and is told in a sentence;
- read each policy in force, a link to it and the version they accepted, and
  change a consent: *Agree* sends `acceptance.accept`, *Withdraw*
  `acceptance.withdraw`;
- ask to be erased, once confirmed; read the day after which a filed request
  runs, in UTC; and call it off, once that is confirmed too, while it waits.
  The control, `src/ErasureRequest.tsx`, is the page `accept`'s too.

The whole export is held in the browser until it is saved.

The link stands at two anchors of the home page, `// psytogen:home-imports`
and `{/* psytogen:home-links */}`. Rewrite that page as you like and link to
`urls.myData()` where it suits.

## A person erased whole

`erasure.erasePerson({ person })`, for an admin (`mayErasePerson` in the
module `Erasure`'s `rule.ts`), erases the person whose account's id is
`person`. It cannot be undone. In order:

1. They are signed out for good: their sessions, keys, ways to sign in and
   what waited to be verified are deleted at once, in a commit of their own, so
   no request is let in as them from then on.
2. Every flow of theirs is ended, each request for them withdrawn, and each
   always-on agent told to go on without them; then their text is taken from
   each stream that holds some, by `eraseStream`, a transaction each
   ([the store](the-store.md)). Both are done again until nothing is found, so
   what was written meanwhile is taken too.
3. What no fact stands behind is deleted: the rows of each `add table` table,
   by the columns its `person(…)` marks, and their files.
4. Last, and only when nothing is `left`: their account, in one commit with the
   rows.

Steps 2 to 4 walk one list, `holdings.ts` in the module `Erasure`: each place
that holds something of a person, by name, with how it is erased, `erase`, and
how it is read, `read`; an entry lacking either does not compile. The export
([below](#a-person-is-handed-their-data)) walks the same list. `add gdpr` lists
what the project holds; `add table` and `add files`, run later, add theirs.
Each table's two functions are in the module owning it, `<name>Erasure.ts` and
`<name>Export.ts`. A table written by hand needs its own, listed there:
`psytogen check` prints a line, `table-unheld`, for each table with a column
marked `person(…)` whose rows no entry erases ([tables](tables.md)), and `add
gdpr`, run again, writes both functions and the entry of each table in a
module's `tables/`, by the column the map reads as so marked. A person marked
inside a column, `told: Schema.Struct({ to: person(…) })`, is no column to
delete by: nothing is written for that table, a line says so, and its functions
and entry are yours to write.

It answers `{ person, state, erased, left, whenOver, kept }`, with none of
their text:

- `state` is `erased`, or `unfinished` while anything is `left`; the account
  then stays, and nobody can sign in to it. An open request of theirs moves
  with it ([below](#a-person-asks-to-be-erased)).
- `erased` is how much of each kind this call took: `flows ended`, `requests
  withdrawn`, `facts emptied`, `messages not sent`, a line a table by its name,
  `files`, `sessions`, `keys` and `accounts`.
- `left` is each `{ id, why }` to be taken by a later call: a flow of theirs a
  worker is running, a request granted and not yet run, an agent held or not
  yet gone on without them, a file store that could not be reached.
- `whenOver` is each `{ id, why }` of a flow they did not start that is still
  open and holds text of theirs. It reads its journal again, so nothing in it
  is emptied under it. It does not hold the account: the walk takes it on the
  next day after that flow is over ([below](#data-kept-no-longer-than-stated)),
  and a call by the same id takes it sooner.
- `kept` is each `{ id, why }` no call takes: a shared agent's memory, and which
  policies they accepted, kept as proof.

The call never waits for what is left: `Erasure.walk` tries it again at each
wake until it is done, whoever began it, and a call by the same id does it
sooner. An admin's of somebody who never asked files a request, already begun,
for that. A call that stopped part way, an error its answer, files none: call
it again. One with nothing to do changes nothing. A request
of theirs let in before they were signed out may still land after the last look;
a call by the same id takes it. Refused `unavailable`, nothing done, until
`psytogen backfill` has run where [the store](the-store.md) asks for it.

What it does not reach is listed once, in [the store](the-store.md), under
*What of a person no erasure reaches*. One is kept in every project that calls
a model: each call made for them outside a flow, such as a search of a corpus,
is a fact `model_called` that names who made it by their account's id, with the
service, the model, the time and the cost, and none of what they asked or were
answered. The id stays there after the erasure, so that what was spent can
still be accounted for; the export does not list these facts.

## A person is handed their data

`erasure.exported({ before?, limit? })` hands a signed-in person what the
project holds of them, a page at a time, and writes nothing. An agent acting
for them, or a key of theirs, is let in as they are, and it is open to whoever
owes an acceptance. An agent that offers it records the answer in its journal
as it does any tool's, so an always-on agent, which many people share, is
refused it, as is a task it hands on (`isShared` in `exporting.ts`). A
conversation of the person's own may offer it.
`erasure.exportPerson({ person, before?, limit? })` answers an admin the same
of the person whose account's id is `person`, and refuses an agent, whoever it
acts for.

The answer is `{ person, items, next? }`. Ask again with `before` the `next`
answered until none is: a page may be empty and not the last. `limit` is 20
unless given, 50 at most, and a page may hold a few items more, since a fact is
never split; one call makes at most 100 reads of their streams, so no answer
grows with how much a person has. Each item is `{ from, id, what?, at?, data,
withheld? }`, `from` the holding's name:

- `streams`: a fact holding text of theirs, by `readStream`
  ([the store](the-store.md)): `id` the stream, `what` the fact's kind, `data`
  its `texts`, each `{ field, value }`. What may be another's is `withheld`,
  each `{ field, why }`. An always-on agent's shared memory is not told of, nor
  is an ask's `instructions`, the project's own prompt. An error's words are
  handed over, and may quote what another wrote;
- `acceptances`: each policy accepted, consent declined or withdrawn, kept after
  an erasure too, so an admin's export of a person erased still holds them,
  beside only what the erasure answered as `left` or `whenOver`;
- a table of `add table`, by its name (`request_rows` where the list has an
  entry `request` of its own): a row, whole; one naming two people is withheld
  from both;
- `files`: each file's hash as `id`, its `size` and, in `exported` alone, its
  `link`, `<BETTER_AUTH_URL's origin>/api/files/<hash>`, never an origin a
  request names, which opens it for that person signed in and for nobody else
  ([add files](../commands/add-files.md)); an admin's export names the files
  and links to none;
- `request`: their request to be erased;
- `remainder`: that an erasure left text of theirs in a flow still open;
- `accounts`: their account, each session and each key, never a token or a hash.

A record that names them and holds no text of theirs, such as who made an
order, is not in it, but for the last five and `acceptances`. Each page reads
what stands then: while they are being erased a page gives what is left, and
their own next call is refused, since they are signed out first. It is refused
`unavailable` where the file store cannot be reached, that page to be asked
again, and until `psytogen backfill` has run where [the store](the-store.md)
asks for it.

An admin's export and erasure can be commands too, with no code to write:
`psytogen add surface Erasure.exportPerson --binding command --offers
exportPerson`, and the same with `erasePerson` in both places. Each runs as the
admin `--as` names, its input one JSON argument:
`pnpm command erasure.exportPerson --as <admin's id> '{"person":"<id>"}'`
([a project's commands](project-commands.md)).

## A person asks to be erased

A signed-in person files a request for their own erasure; it runs by itself
once a waiting period is over, and until then they may cancel it. An agent
acting for them, or a key of theirs, is let in as they are.

- The period is `waiting` in `backend/src/modules/Erasure/deps.ts`, `14 days`
  as written: change it there and nowhere else. With `0 millis` a request is
  due at once and is run at the walk's next wake. The regulation gives a month
  to act on a request, so keep the period well within it. Changing it moves no
  request already filed. `runsAt` says when the walk may next take a request.
- A shorter `every` moves no wake the walk has already recorded, nor does a
  restart: it wakes at that one and rests by the new value from there, and a
  request due meanwhile waits for it. To try a request out, set `every` before
  a server first starts on a fresh development database, and `waiting` before
  the request is filed; else wait the recorded interval out. Ending the walk is
  no way round it: one ended is not begun again (below).
- `erasure.ask()` files it and answers `{ state, runsAt }`. Asked again while
  one is open, it changes nothing and answers the same.
- `erasure.asked()` answers the caller's own, `{ state, askedAt, runsAt, open,
  mayCancel }`, or `null`: `open`, whether it still leads to an erasure, and
  `mayCancel`, whether they may still cancel it, both worked out by
  `request.ts`.
- `ask`, `asked` and `cancel` take nothing, and a call by hand still sends
  `{}`: `GET /trpc/erasure.asked?input=%7B%7D`, and the body `{}` on the `POST`
  of the other two. Without it each is answered 400.
- `erasure.cancel()` cancels it while it waits. One that has begun is refused
  `conflict`, and of a cancel and a run at the same moment one alone holds.
- `erasure.requestsList({ before?, limit? })` answers an admin the requests
  still open, a page at a time by the cursor `next`: `id`, `person`, `state`,
  `asked_at`, `runs_at`, and `still_left`, what an unfinished erasure left,
  each with why.

A request is a row of the table `erasure_request`, one a person. Its `state`
and every move between two states are named in `request.ts` alone:

| State | What it says | What may follow |
|---|---|---|
| `asked` | it waits | `cancelled`, `running` |
| `cancelled` | its person called it off | `asked` |
| `running` | their erasure has begun | `unfinished`, `erased` |
| `unfinished` | something is left | `running`, `erased` |
| `erased` | it is done | nothing |

One flow, `Erasure.walk`, runs them. It wakes every hour, `every` in the same
`deps.ts`, reads the open requests a page at a time, erases the person of each
that is due, and rests. A request is due once its time, `runs_at`, has come:
one that waits, when its period is over; one `unfinished`, at once, so what an
erasure left is tried again at each wake until it is done; one an admin's call
left `running`, 15 minutes after it began, since one under way is let finish.
An erasure that stops the walk itself, by a failure, a deadline or the server
going down, stops it once: the run is a failed one, told on stderr, and the
next leaves that request `unfinished` with why and goes on to the others.
Two erasures of one person at once, an admin's and the walk's, are both
answered, and the request ends `erased`.

With [`add backup`](../commands/add-backup.md) each asking and each calling off
is noted outside the database, so a restore of a copy leaves a request as its
person did ([a project's
backups](project-backup.md#who-was-erased-stays-erased)). Where the file store
does not answer, `ask` and `cancel` are refused `unavailable`: the request is
then filed all the same, or not called off, and either may be done again. The
walk notes each request that waits once a day.

The walk's journal holds the requests' ids, random ones, and their states, and
names nobody; nor does a request's row once its person is erased. The row stays,
its `person` empty, and says that an erasure was done.

The walk's three services, `due`, `eraseRequested` and `keep`, are for its own
steps: each admits `no one` else, so offered on a surface by hand it refuses
every caller.

To erase a person sooner, an admin calls `erasePerson`: their open request
moves with it, to `erased`, or to `unfinished`, which the walk then finishes.

The worker begins the walk when it starts, once: the module's `registration.ts`
names it in `standing`, the flows a worker begins itself, each at the id
`<Module>.<flow>:standing`, for nobody and given `{}`. Where the database
refuses that start the server serves all the same, says so on stderr and tries
again until it lands. A walk held after its runs failed goes on by `psytogen
resume Erasure.walk:standing`. One ended by `psytogen end` goes on, once you
have it so, by `psytogen migrate Erasure.walk:standing --apply --by user:<your
id>` ([migrate](../commands/migrate.md#a-standing-flow-begun-again)): it goes on
where it stopped, so a request that came due meanwhile is erased at its next
wake, within the `every` of `deps.ts`, an hour as written; add `--to 1`, with
the id the server's line names, to have it look at once. Its later journals are
`Erasure.walk:standing#2` and on.

While the walk is held or ended it erases nobody: whoever asked waits, past
their period, until it runs again, and only an admin's `erasePerson` erases
them. Three things say so: stderr, one line as the walk is held and one at each
boot of a server that finds it held or ended, ending `nothing does this standing
flow's work until it runs again`, and of one ended then `next: ` and the command
above, an end made while a server runs being said at its next boot; `psytogen
trace Erasure.walk:standing`; and `erasure.requestsList()`, where a request
still `asked` well after its `runs_at` is one the walk has not taken.

## Data kept no longer than stated

A project may state how long one kind of a person's data is kept once they have
gone quiet. None is stated as written: everything is kept until its person is
erased. Each is one export of `backend/src/modules/Erasure/retentions.ts`:

```ts
import { retention } from "@psytogen/runtime";

export const chats = retention({ kind: "Order.chat", after: "365 days" });
```

- `kind` is an entry of `holdings.ts`, a table's name or `files`, or, of its
  entry `streams`, one flow or agent type (`Order.chat`) or one entity
  (`Order`). `streams` itself, `acceptances`, `remainder`, `request` and
  `accounts` take no period; each says why there, as `stays`. The account itself
  always stays.
- `after` is whole days, from `1 days` to `99999 days`. **It runs from the
  person's last activity, never from the data's age**: the last day a request
  was let in as theirs, by their session or a key, a read as much as a write.
  So nothing is erased while they still use the service, however old it is, and
  whoever comes back starts the period again. Their data goes on the first day
  more than `after` later, by the server's clock in UTC.
- A period on an agent type reaches a person's own conversations with it, and
  never what was said to an always-on agent of that type. **What its agents
  remember of those conversations needs a period of its own**: it is the entity
  `Memory`, the person's exact words among it, and with a period on the
  conversations alone it is kept until that person is erased.
- A period on `Memory` takes what every agent remembers of a person from their
  own conversations with it, for all agent types at once:
  `retention({ kind: "Memory", after: "30 days" })`. What an always-on agent
  remembers of them is the agent's, and no period reaches it, nor what of those
  conversations it recalled into its own journal; an erasure of the person takes
  both memories. What a conversation recalled is in that conversation's journal,
  and goes by the conversation's period.
- A period of another form, one that names an entry that stays or nothing the
  project holds, and a kind stated twice stop the server as it
  starts, in words. What a kind may name is one function, `kindProblem` of
  `@psytogen/runtime`, given the entries and what the registrations list
  (`streamKinds`), which `verify` of the module's `registration.ts` asks before
  the store opens.
- `psytogen check` says it before the server does, in the same words, a line
  each, which no opt-out silences: `retention-refused` for a kind so refused,
  and `outside-the-form` for a period written any other way or in any other
  file, naming the form.
- The map says how long each kind is kept, `until its person is erased` where no
  period reaches it, on the panel of its table, its flow or agent type, its
  entity or the gateway erasing it, and `psytogen diff` has a line a period
  added, changed or taken off ([declarations](declarations.md)).
- To rehearse a period, on a development database, set a person's `lastActive`,
  a column of the table `user` ([its auth](project-auth.md)), by SQL to a day
  more than `after` before today, and send no request as them after it, which
  would set it to today. The walk keeps the periods at its first wake of a UTC
  day, so once it has had today's, their data goes at a later day's: no command
  or surface runs that step sooner.
- The shortest period takes nothing of whoever used the service today or
  yesterday. Someone signed in who makes no request for longer than a period is
  quiet all the same, so state none shorter than people stay away. A page left
  open asks again every few minutes, which counts.
- Only a person with an account has a last active day: what a visitor typed is
  reached by no period.

The walk, `Erasure.walk`, keeps them: once a day, at its first wake of the day
in UTC, after the requests that are due. It runs the entry's own `erase` on each
person quiet that long, for that kind alone, so what goes and what stays is what
an erasure of them leaves: a person's text goes, and the record that a flow ran,
when and what it cost, stays with their id until they are erased. It asks
whether they are still quiet before each stream, so one who returns keeps the
rest. Of a flow of that kind:

- one that is over loses their text;
- one they started that waits for them, on a wait answered by `starter` or on
  `message`, is ended, then loses it;
- any other still open, running, held, waiting on a timer, an approval or
  somebody else, or started by another person, is left and looked at each day.

An always-on agent has no period, and none reaches what was said to one or what
it remembers: it is the agent's memory and not the person's ([the
store](the-store.md)), kept apart in `Memory` by its days' ids ([a project's
agent types](project-agent-types.md)). Nor does one reach a person's inbox, or
the ids that name them.

The same daily step takes what an erasure left in another person's flow once
that flow is over, stated period or none: the table `erasure_remainder` holds
the id of each person erased of whom something is so left, and nothing once it
is taken.

One person's failure is told on stderr, by its kind, what failed and its code,
never by whose nor in the failure's own words, which may quote them, and stops
nobody else's; the next day tries it again. People are read a page at a time. A
walk stopped part way, taken up again, finishes the day: what was erased is not
erased again, and whoever came back meanwhile keeps the rest. The walk's
journal holds the day alone. Each day looks at everybody quiet past a period,
those already taken among them.

The walk is at version 3. One a project of an older version left open goes on
once `psytogen migrate Erasure.walk --apply` has crossed it
([migrate](../commands/migrate.md)): it begins its list again, and nothing of
the older journal is needed.

An address given to an email service is outside the project: what that service
keeps of whom it wrote to is not in an export and not taken by an erasure, and
is asked of the service.
