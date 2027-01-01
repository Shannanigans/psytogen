# A project's limits

Every cap a generated project sets on what its flows may start, spend and
take: its default, where it is set, what it bounds and whether it can be
turned off. The other pages of the reference name a cap and point here, so
each default is written once. A cap is one line of
`backend/src/modules/Journal/limits.ts`, which the project's first flow
writes, unless its block below says otherwise (a path there is under
`backend/src/modules/` unless it starts `backend/`). The code that enforces a
cap set in that file reads it there, so one edit changes it, and no
generated test fails for the value written: a test that needs a cap states
its own, the starts tests and a start's bounds hold at whatever the file
holds, and a value the engine refuses, or one a test of the code's own
behaviour holds, is named in its block. A cap set elsewhere is changed where
its block says. `NONE`, exported from the same file and written in place of
a cap there, turns off a cap whose block says so, and fails the typecheck
for one that cannot be turned off. Each flow's entry of `FLOWS`, an agent
type's, a corpus's flows' and one written by hand, is drawn on the map as the
flow's `limits` ([the walk](the-walk.md)), and every other cap of that file,
with `app.ts`'s seven below, as the project's own `limits`
([declarations](declarations.md)), so `psytogen diff` prints any changed cap.

```text
STEP_TIMEOUT       "10 minutes"       Journal/limits.ts
  bounds  the longest a step runs when it states no timeout of its own, and
          then the longest its write waits for the database, 30 s at least
  off     NONE. Warning: a step that never returns then holds one of the
          worker's slots until the server restarts, and as many such steps
          as the worker has slots (eight by default) freeze every flow;
          give the one step that needs longer its own timeout instead

MAX_SIGNAL_BYTES   64 KiB             Journal/limits.ts
  bounds  a signal's payload and key together, as the UTF-8 bytes of their
          JSON, refused invalid naming both numbers, and in the same words
          an agent type's message its <name>Send stages; at 0 every signal a
          request carries is refused, its payload weighing at least a byte;
          a test sets a bound of its own with @psytogen/runtime's
          useSignalBytes
          and a webhook's body, of the route receive writes, 413 past it;
          at 0 every call to that route 413 before its body is read
  off     NONE: no signal is refused for its weight, and what bounds one
          is the server's limit on a request's body, 1 MiB. A signal is
          kept on the flow's inbox for good and read whole at every keyed
          signal and every close, so a flow sent megabytes reads them all
          each time

FROM_PAGE,         200, 256           Journal/limits.ts
FROM_ENTITY
  bounds  what a start says it was started from, which its caller writes
          and the flow's first fact keeps: the page and the entity's id,
          in characters, counted as code points. A part one past its bound
          is refused BAD_REQUEST by the start's service's decode
          (Journal/from.ts: an agent type's, the answer's and the bench's starts
          take a from; a plain flow's none), nothing read or written, the
          bound stated in the input's JSON Schema; anything else beside
          them, a list of tools among it, is dropped
  off     NONE, each alone: that part has no bound of its own, and what
          bounds it is the server's limit on a request's body, 1 MiB,
          recorded whole and handed on to each segment the flow closes into

ADDRESS_STARTS,    60, 600            Journal/limits.ts
ADDRESS_SIGNALS
  bounds  the starts, and the signals, one address sends in one
          ADDRESS_WINDOW while not signed in, each counted over every flow
          where the server's store writes it, whatever surface offered it
          (@psytogen/runtime's capped and its count); one more is
          refused TOO_MANY_REQUESTS, HTTP 429, nothing written, its message
          the seconds left of the window, the cap's line in the log; a
          webhook's call is counted as a signal before its body is read,
          proven or not. One
          whose connection closed before its address was read is refused
          the same, nothing written or counted, its message saying so. At 0
          every such start or signal is refused, and a count that is no
          whole number admits them up to the next one. A signed-in caller
          is never counted here, nor is a step's or a command's start: a
          message a signed-in person sends, to a person or an outside
          party, is counted by no cap, as their signals are not, while one
          a caller who is not signed in sends is a signal here
  off     NONE, each alone: a caller who is not signed in sends starts, or
          signals, without end, each start and each signal a wait takes
          recorded for good; in a project without auth that is every caller

ADDRESS_WINDOW     "1 hour"           Journal/limits.ts
  bounds  how long that count runs before it is forgotten and begins
          again: one window, which every address shares
  off     NONE: the count is never forgotten while the server runs, so
          the two caps are what an address sends between restarts, and
          the addresses counted are never forgotten either

ADDRESSES          100,000            Journal/limits.ts
  bounds  the addresses counted apart in a window, and so the memory the
          count takes, about 160 bytes an address (15 MiB at 100,000);
          a new address past it takes the place of the earliest counted,
          which counts from nothing if it calls again. At 0 every caller
          who is not signed in shares one count
  off     NONE: every address is counted apart, about 186 MiB at a million
          of them

MAX_FILE_BYTES     10 MiB             Journal/limits.ts, as add files
                                      writes it
  bounds  an upload's body at POST /api/files, answered 413 while it
          streams, at 0 at its first byte; a file a person keeps, refused
          invalid by the Files module's put before the store is reached;
          and a file a message names, its read failing before any request:
          the server holds a file whole while it keeps it, and a model call
          each file it sends; more than MAX_ASK_FILE_BYTES, where add
          agent-type wrote it, the worker refuses to start, naming both
  off     NONE: no file is refused for its size; an upload is bounded by
          the server's own body limit, a read still holds no more than
          the size its message names, whatever the store states, and what
          bounds a file is the store's own limit and the model's

MOST_MESSAGE_FILES 10                 Journal/limits.ts, as add files
                                      writes it
  bounds  the files one message names, refused invalid by the Files
          module's held before the store is asked, so with MAX_FILE_BYTES
          what one message adds to its conversation, of which each model
          call sends what MAX_ASK_FILE_BYTES admits
  off     NONE: no message is refused for its count, and what bounds one
          is MAX_SIGNAL_BYTES, some 500 references at 64 KiB

FILE_TYPES         PNG, JPEG, WebP,   Journal/limits.ts, as add files
                   PDF                writes it
  bounds  the kinds of file put keeps, each read from the file's first
          bytes, never from its name or the type its sender claims;
          another kind is refused invalid. A kind added here needs its
          signature in the Files module's objects.ts, which the
          typecheck asks for
  off     never: a kind with no signature is never read

MAX_ASK_FILE_BYTES 10 MiB             Journal/limits.ts, as add agent-type
                                      writes it with the first agent type
  bounds  the bytes of files one model call of an agent type sends, a
          turn's or the close's summary's, counted by the sizes their
          messages name: the newest message's files first, then each
          earlier message's, until the next would pass it; that file and
          every one before it is never read, and is named at the end of
          its message's text by its kind and size (@psytogen/runtime's
          FILES.unsent). Nothing of the choice is recorded: a replay
          answers each ask from its fact, and an eval's run forward
          chooses again from the same facts. A file within it is sent
          again, its tokens paid again, with every call while it fits. A
          project keeps files only where add files ran, and there the
          worker refuses to start while MAX_FILE_BYTES is more than this,
          naming both, so the newest message's first file is always sent;
          at 0 no file's bytes are sent, and the agent type refuses at its
          start a value no whole number of at least 0. A delegated task's
          ask and a day's summary carry no file
  off     NONE: every file of the segment's messages and of those RECENT
          hands on is sent with every call, each up to MOST_MESSAGE_FILES
          files of MAX_FILE_BYTES, and without end where TURNS is NONE

MAX_PARAM_LENGTH   5,000              backend/src/wiring/server/app.ts (a
                                      project with no flow has no journal
                                      file)
  bounds  a path parameter, so a client's batch of calls; at least 111, a
          batch of eight calls as the generated client sends, which its
          test routes
  off     never: the server's router holds a bound of its own, 100,
          wherever none or 0 is given, and refuses the client's batch 414

REQUEST_TIMEOUT    120,000 (2 min)    backend/src/wiring/server/app.ts
  bounds  the milliseconds a request may take to arrive whole, headers and
          body, on every route; past it the server answers 408 and closes
          the connection, at its next look, one every 30 seconds, so within
          150 seconds. It counts what the caller sends, never the answer: a
          request that has arrived is out of it, so a follow, a streamed
          service and a slow handler are never cut, with nothing said at
          their routes. A file of MAX_FILE_BYTES, 10 MiB, arrives in time at
          about 90 KB a second; raise the two together. Under 60,000, Node's
          own bound on the headers, Node exchanges the two: the headers get
          this one and a body still gets 60 seconds
  off     0. Warning: a caller that sends one byte of a body and stops then
          holds its connection for as long as it likes

ADDRESS_REQUESTS,  600, 600           backend/src/wiring/server/app.ts
ACCOUNT_REQUESTS
  bounds  the requests one address sends in one REQUEST_WINDOW with nobody
          signed in, and the requests one account sends in it from whatever
          address, every one counted: a read, a refusal, a page and its
          files, a follow's opening, an address no route has, but no file
          Vite answers in development (What a server counts, below). One more is
          answered 429 with Retry-After, the seconds left of the window,
          the cap in the server's log (What a server counts, below)
  off     undefined, each alone. Warning: such a caller is then answered as
          fast as it asks

REQUEST_WINDOW     "1 minute"         backend/src/wiring/server/app.ts
  bounds  how long those two counts run before they are forgotten and begin
          again: one window, which every caller shares
  off     undefined: the counts are never forgotten while the server runs

MOST_FOLLOWS       50                 backend/src/wiring/server/app.ts
  bounds  the follows, the streams a page keeps open, and the downloads of
          files that one account holds at once from whatever address, and that
          one address holds with nobody signed in. One more is refused
          TOO_MANY_REQUESTS, the cap in the log, and holds nothing
          (What a follow holds, below)
  off     undefined. Warning: one caller may then hold as many as it opens,
          each a connection and about 70 KiB of the server's memory

FOLLOW_TIME        "5 minutes"        backend/src/wiring/server/app.ts
  bounds  how long a follow stays open, whatever it waits for; its page then
          opens it again, its session read afresh, so this is the longest a
          follow goes on after its session has ended
  off     undefined. Warning: a follow then lasts until its caller leaves,
          after its session has ended too

MOST_A_DAY         none               Journal/limits.ts, a plain flow's
                                      FLOWS["<Module>.<name>"], written
                                      by hand
  bounds  the flows of that name one user starts in a day, counted as an
          agent type's are, where the server's store writes the start, whatever
          offers it (the flow's start, a route or an MCP tool offering
          it). add flow writes no entry, so a plain
          flow's starts are counted by no day's cap until one is written
          above the file's // psytogen:limits:flows line:
          "<Module>.<name>": { MOST_A_DAY: <n> }
  off     the entry left out, as generated

MOST_A_DAY         20                 Journal/limits.ts, the agent type's
                                      FLOWS["<Module>.<name>"]
  bounds  the conversations of the agent type one user starts in a day, counted
          where the server's store writes the start, whatever offers it
          (the agent type's start); at 0 no
          user starts one, and a count that is no whole number admits the
          starts up to the next one. Over about a million the starts tests
          take longer than their bound, and over 2,147,483,647 their
          statement refuses the count: NONE is what is meant there. The
          same number bounds the messages one user sends an agent of the
          agent type at its party id in a day (the agents' send), counted where
          the store writes the message, by its sender, in the append's
          transaction under the sender's lock, the agent type read from the
          agent's row: past it 429, nothing written, another user's taken
  off     NONE: a user's starts and messages of a day are not counted, and
          neither is what they can spend

BUDGET             0.25               Journal/limits.ts, the agent type's
                                      FLOWS["<Module>.<name>"]
  bounds  the credits a segment's asks may spend, one credit one US dollar;
          at 0 every ask is refused; the engine refuses a number under 0.
          Past it a conversation ends budget; an agent at its party id is
          held, budget, until an admin's <name>Resume begins its spend
          again
  off     NONE: no ask is refused for its cost, and a segment spends
          whatever its TURNS messages cost

SUMMARY_BUDGET     0.1                Journal/limits.ts, the agent type's
                                      FLOWS["<Module>.<name>"]
  bounds  the credits a conversation's summaries spend, over all its
          segments, apart from BUDGET, each close handing their spend on,
          and the call that crosses it: a close asks for a summary while
          they have spent less, so a segment that has spent its budget
          still closes with one. Once they have spent it, and at 0, the
          summary's step records its ask refused for its budget, no model
          asked, and the conversation ends budget, where an agent at its
          party id is held as at BUDGET; a number under 0 is refused
          when the agent type is made, as the server starts
  off     NONE: a summary is asked at every close whatever the summaries
          have spent, one call each, its price that of the segment's last
          ask and one reply, so a conversation's summaries cost about one
          message more for each segment

SEGMENTS           4                  Journal/limits.ts, the agent type's
                                      FLOWS["<Module>.<name>"]
  bounds  the segments a conversation runs before it ends; 0 and 1 are one
          segment
  off     NONE: a conversation never ends for its length, so one start
          spends a budget a segment for as long as its messages come, and
          its summaries reach SUMMARY_BUDGET in time, where the
          conversation ends at the close after

TURNS              20                 Journal/limits.ts, the agent type's
                                      FLOWS["<Module>.<name>"]
  bounds  the messages a segment answers before it closes into the next;
          a whole number of at least 1 (another is refused when the
          agent type is made, as the server starts)
  off     NONE: no segment closes for its length, so a conversation is
          one segment and one journal: SEGMENTS is never reached and ends
          nothing, RECENT is never read, and BUDGET is spent
          once for the conversation and not once a segment. The journal
          grows at least four facts a message and is read whole at every
          message, so a message's run slows as it grows, and every
          message so far is sent to the model at each one, the provider's
          window the only bound on it

CALLS              4                  the agent type's flows/<name>.ts (the map
                                      reads an ask's turns there)
  bounds  the model calls one message may take, a whole number of at least
          1, which the engine holds every ask to; at 1 a tool's call is
          never followed by an answer, and the agent type's own test of a turn
          fails
  off     never (NONE there fails the typecheck): the engine refuses an
          ask whose turns are no whole number of at least 1, before a step

RECENT             6                  Journal/limits.ts, the agent type's
                                      FLOWS["<Module>.<name>"]
  bounds  the messages a close hands the next segment, the last few;
          at 0 none
  off     NONE: every message is handed on, so each segment's first fact
          holds the conversation so far and each ask is sent it: a
          segment is handed 2 × TURNS messages more than the one before
          it, and what bounds that is SEGMENTS (at the defaults the last
          segment is handed 120 messages and its last ask sent 159).
          With SEGMENTS off too nothing of the project's bounds it, only
          the provider's window. A close still asks for a summary of
          what it hands on whole

MESSAGE_WITHIN     "1 day"            Journal/limits.ts, the agent type's
                                      FLOWS["<Module>.<name>"]
  bounds  how long a conversation waits for its next message before it ends
  off     NONE: a conversation left open stays open until it is sent end;
          it spends nothing while it waits

REPLY_WITHIN       "10 minutes"       Journal/limits.ts, the agent type's
                                      FLOWS["<Module>.<name>"]
  bounds  how long a delegation waits for its delegate's report
  off     NONE: a delegate that never reports leaves the conversation
          waiting, taking no message, until an operator ends it

DELEGATIONS        4                  Journal/limits.ts, the agent type's
                                      FLOWS["<Module>.<name>"]
  bounds  the delegates a conversation starts, over all its segments, a
          close handing the count on; at 0 it starts none
  off     NONE: a conversation starts a delegate, each with a budget of its
          own, for every delegation its starter approves

OUTPUT_TOKENS      2048               Journal/limits.ts, the agent type's
                                      FLOWS["<Module>.<name>"]
  bounds  the most tokens one reply of the model may hold, a whole number
          of at least 1 (another is refused when the agent type is made,
          as the server starts); what a provider counts toward it is its
          own rule, and a reply that would run longer is cut there and
          answered as it came
  off     NONE: a reply is as long as the provider lets it be, and so is
          its price

MOST_A_DAY ×3      50 ingestions,     Journal/limits.ts, the corpus's
                   100 answers,       FLOWS["<Module>.ingest"],
                   5 benches          FLOWS["<Module>.answer"] and
                                      FLOWS["<Module>.bench"]
  bounds  each of a corpus's three flows' starts by one user in a day,
          counted where the server's store writes the start, whatever
          offers it: the ingestion's, begun by the service add, through the
          ingestion's start and every other offer of add a request makes,
          a typed call, a route or an MCP tool that add surface writes; a
          command's run of add is not counted. At 0 no user starts one, and
          a count that is no whole number admits the starts up to the next
          one. Over about a million the starts tests take longer than their
          bound, and over 2,147,483,647 their statement refuses the count:
          NONE is what is meant there
  off     NONE: that flow's starts are not counted, so what one account
          embeds in a day (an ingestion's text, a bench's queries) or
          spends on answers is unbounded

BUDGET,            0.25, 2048         Journal/limits.ts,
OUTPUT_TOKENS                         FLOWS["<Module>.answer"]
  bounds  as an agent type's: the credits one answer's asks may spend, and the
          call that crosses it, priced by RATES, at 0 every ask refused,
          the answer null and its ended budget; and the most tokens one
          reply may hold, a whole number of at least 1 (an ask given
          another fails before a model is called), a reply that would run
          longer cut there by the provider and answered as it came,
          nothing marking it cut
  off     NONE, each alone: as an agent type's

TITLE, TEXT        200, 100,000       Journal/limits.ts,
                                      FLOWS["<Module>.ingest"]
QUESTION           2,000              Journal/limits.ts,
                                      FLOWS["<Module>.answer"]
DOCUMENTS,         100, 100, 2,000    Journal/limits.ts,
QUERIES, QUERY                        FLOWS["<Module>.bench"]
  bounds  what one start of a corpus's flow is given: a document's title
          and text, a question and a query's text, in characters counted
          as code points; a bench's documents and queries, in items. Each
          is held by the schema of the service the start offers (add,
          answerStart, benchStart) through Journal/limits.ts's atMost, so
          every offer of the service holds it and an MCP tool's listing
          states it (maxLength, maxItems)
  off     NONE, each alone: that input has no bound of its own, the
          service stating none, and what bounds it is the server's limit on
          a request's body, 1 MiB: a text of that length is about 1,500
          chunks embedded an ingestion, and a bench takes as many queries
          as fit, about 50,000, each embedded in a step of its own

an answer's TURNS  4                  the corpus's flows/answer.ts (the map
                                      reads it there)
  bounds  the asks one answer makes, a whole number of at least 1, which
          the engine holds every ask to
  off     never: the engine's rule, as for CALLS

K                  5                  the corpus's flows/answer.ts
  bounds  the sources an answer's model is given; at 0 it is shown none
  off     not a cap that is turned off: it is how many sources are read,
          not a bound on what is spent
```

An agent type's flow at an agent's party id, `agent:<id>`, applies neither
`MESSAGE_WITHIN` nor `SEGMENTS`, its life being the agent's; its close with one
memory summarises under `SUMMARY_BUDGET`, as a conversation's does. Its asks
are priced and its segment's `BUDGET` caps each `TURNS` messages: a segment
crossing it holds the agent, `budget`, until an admin's `<name>Resume`, and
never ends it. A flood of messages to it is bounded by what bounds the service
that sends them, and a signed-in person's messages by no cap.

## What else bounds a connection

The rest is Node's and Fastify's own, which a generated project leaves as it
is:

- a request's headers arrive within 60 seconds (`headersTimeout`), a
  connection that sends nothing among them, cut at the same looks as above,
  so within 90, and take at most 16 KiB;
- a connection kept open after an answer is closed after 72 seconds with no
  new request (`keepAliveTimeout`);
- a body is at most 1 MiB (`bodyLimit`), but on a route that states its own:
  an upload's and a webhook's.

Two of Fastify's bounds are off, and stay off, since either set on the server
would cut a follow at a moment of its own: `connectionTimeout`, which closes a
connection silent for its length, and `handlerTimeout`, which bounds the answer,
fails a stream still open at it and cannot be turned off by a route. What they
would bound of a follow, its silence and its length, `FOLLOW_TIME` ends.

## What a follow holds

A follow is a subscription: a streamed answer, server-sent events, that a page
keeps open to be sent a flow's or an entity's events as they land. Each one a
request opens, a project's own stream service among them, is held to two caps
where every subscription is offered, `serveStream`
(`backend/src/providers/offers/offers.ts`):

- `MOST_FOLLOWS` counts those open now, by the account, or by the address where
  nobody is signed in, in the server's memory beside its count of requests. One
  past it is refused before its service runs. A follow that ends, or whose
  caller leaves, gives its place back at once. A file a route sends
  (`handle` of a `Download`) holds a place too, until it is sent or its caller
  leaves; one past the cap is answered 429. A generated page holds one at
  most, so 50 is fifty pages open together. Opening one counts as a request
  too, and behind a proxy not named in `TRUST_PROXY` every visitor not signed
  in shares one address.
- `FOLLOW_TIME` ends each, one that sends events, one that is silent, and one
  that waits for a flow nobody has started, which an admin's may, and
  everybody's without auth. One whose caller has stopped reading what it is sent
  has its connection closed 10 seconds later. Shorter stops a signed-out
  session's follow sooner and has each open page ask more often: at 5 minutes,
  twelve requests an hour.

That end is not the stream's own. A stream that is over (its flow has ended)
tells the browser so and is not opened again; one cut at `FOLLOW_TIME`, or by a
network that failed, is opened again by the browser itself, after about 3
seconds, on the same address, naming the last event it had in the header
`Last-Event-ID`. The server reads the caller's session again, so one signed out
or erased is refused there, and tRPC gives the service that id as its input's
`lastEventId`:

- a flow's follow gives each event an id saying where the follow is: the fact,
  how many of that fact's events were sent, the fact the state was last read at,
  and the segment's flow id. It goes on from there, and what landed between is
  sent, none missed and none twice. An id of no such form, naming a flow outside
  the follow's thread, a segment of it the module's rule does not admit the
  caller to, or a fact its journal does not hold is as none: the follow begins
  again, and nothing tells which it was;
- an entity's `follow` gives each event its `seq`, and goes on from the later of
  that and `after`, an id that is no `seq` as none;
- a stream service of the project's own is taken up where it yields
  `new Tracked(id, event)` (`@psytogen/runtime`) and reads `lastEventId`; the
  page is then handed `{ id, data }`. One that yields plain events begins again
  each time it is opened.

A model's words sent as they are written (`progress`) are recorded nowhere, so
those of the seconds between are not sent later. A follow taken up while a step
runs sends no more of that step's, and its whole text when it lands.

## What a caller who is not signed in can send

A project without auth has no accounts, and a project with auth still answers
some calls of a caller with no session (each flow's `<name>Signal`, and any
start its router leaves open), so `MOST_A_DAY`, which counts a user's starts,
bounds none of them. The starts and the signals of such a call are counted by
the address its request came from: at most `ADDRESS_STARTS` starts and
`ADDRESS_SIGNALS` signals in one `ADDRESS_WINDOW`, over every flow together, 60
and 600 an hour as generated, so 1,440 starts a day an address. What the count
is, and is not:

- It is kept in the server's memory and nowhere else. An address is a
  person's, so it is never written to the journal or a log, and a refusal
  writes nothing. A restart forgets the count; each server process counts
  apart, so two processes admit twice the cap.
- The address is Fastify's `request.ip`, read through `@psytogen/flow`'s
  `ipOf`, which gives an `Address`, the engine's, so a surface that hands
  `request.ip` itself on does not compile. The address is part of the run's
  caller: a `Calling` whose source is a request's (`trpc`, `http`, `mcp`,
  `page`) requires its `address`, and one whose source is `agent`, `step` or
  `command` has none, so a request's caller with no address does not compile
  and nothing but the caller carries it. `providers/offers/offers.ts`'s
  `callingOf` makes each request's caller from its session and the address,
  one caller for each call it runs: for a typed call from the context's `ip`,
  which the server's `createContext` puts there and the context's type
  requires, so a typed call made in the process, a server-rendered page's
  loader and a test's among them (`backend/test/callers.ts`'s
  `called(session?, ip?)`), names one too; for a route and each tool call of
  an MCP request, a batch's among them, from the request itself. A test
  running a service directly gives its caller `TEST_ADDRESS`, or
  `callerOn(source, user)` from the same file. A request whose connection
  closed before its address was read, its caller resetting the connection
  once the request is sent, has none: `ipOf` gives `GONE`, which no text
  equals, and its start or signal is refused `TOO_MANY_REQUESTS`, 429,
  nothing written or counted, the message saying the connection closed,
  the cap's line in the log; with the cap `NONE` it is taken. A caller of a
  request's source forced past its type with no address is refused the same
  way. A call no request makes, a step's, an agent's tool's or a command's,
  has no address and is never counted, even when it runs inside a request's
  own run. Behind a proxy it is the visitor's only where `TRUST_PROXY` names
  the proxy; unset, every visitor has the proxy's address and they share one
  allowance, so the whole site is refused past the cap, each refusal saying
  so. Set to `true`, the address is the leftmost one of
  `X-Forwarded-For`, which a caller writes itself unless the proxy replaces the
  header: such a caller has an allowance for every address it writes.
- An IPv6 address is counted by its first 64 bits, the network one subscriber
  is given; an IPv4 address written as IPv6 (`::ffff:192.0.2.1`) as that IPv4
  address; text that is no address under one count.
- A start or a signal is counted where the server's store writes it
  (`@psytogen/runtime`'s `capped`), whatever surface the request came through:
  a typed call, a route or an MCP tool offering a service that begins a flow
  (each flow's start, a corpus's `add`) or stages a
  signal (each flow's signal service among them, running the journal's
  `signal`). A service's run commits with its caller: `runService` hands the
  store, with the append, the caller the run's unit of work holds, the one its
  staged signals are sent by, and the store counts what that run writes by the
  address on that caller, reading it only when there is a start or a signal
  with no user to count. A start or a signal is counted when its
  write is first tried, whether or not it lands (a start of an id already
  started writes nothing, so it is never tried); a signal whose run an offer
  runs again, because another landed on the flow's inbox first, is not counted
  again, the run again being the same caller's: a route's, read when its run
  first asks, is read once for every run of its request. A
  call refused before it writes is not counted: one its procedure's parse
  refuses, a service's refusal, a signal to a flow never started or naming no
  wait, a `retry` to a flow that is not held, a start of an id no flow may take.
  A commit of several starts with no user is counted start by start, so one
  refused at the cap leaves those before it counted, though nothing of the
  commit is written. A server-rendered page's loader calls the router in the
  server's process with its visitor's address, its source `page`, and is
  counted as a typed call is, once a start, in the one allowance of that
  address its typed calls, routes and tools share; what the worker's steps
  and a command write is never counted.
- A start or a signal past a cap is refused `TOO_MANY_REQUESTS` on every
  surface: a typed call's 429, a route's 429 with the cap's words (any other
  failure of the server a route answers as the server's error handler does),
  an MCP tool's error in the cap's words. Every start is a service: the
  start of the flow a module's `create` begins offers `create`, with auth to a
  signed-in caller alone and without to every caller, counted by
  `ADDRESS_STARTS` as every start with no user is; any other surface offering
  `create` or `add` (`psytogen add surface <Module>.<name> --binding trpc
  --offers create --kind mutation`, or `--offers add`) is counted the same,
  each such call's flow, an ingestion with its document for `add`, one start,
  each document's title and text bounded by `TITLE` and `TEXT`. A start of an
  id already started writes nothing and so is no start a cap counts; a later
  flow's start refused for an id no record holds writes nothing either.
- A caller with many addresses has an allowance for each; `ADDRESSES` bounds
  only the memory they take.

## What a server counts of requests

Each request is counted once, as it arrives and before anything of it is read,
by `@psytogen/runtime`'s `countedSessions`, the count that holds starts and
signals too (`caps.ts`), which `app.ts` puts around the server's session reader:

- By address, the one read for a start above: the connection's own, a forwarded
  one only where `TRUST_PROXY` names the proxy, an IPv6 one by its first 64
  bits. Behind a proxy `TRUST_PROXY` does not name, every visitor not signed in
  shares one allowance, and whoever spends it has everyone refused.
- By account in place of the address, from the moment the request's session is
  read, so the people of one office are not held to one allowance. A route that
  reads no session (sign-in, a client's files) counts its address, whoever asks.
- `GET /health` is counted against nobody and never answered 429: it costs no
  more than a refusal, and a host refused it would take a server that serves for
  one that does not.
- The count reads no database, but for a request carrying a cookie or a key from
  an address already past its cap: its session is read there, to let an account
  in. As many such reads as the address's cap may let nobody in in one window;
  past them the address is refused with none read, an account's requests too,
  until the window ends. A request an account's own cap refuses stays counted
  against its address, so a flood with a session comes to the same end.
- In development alone (`NODE_ENV=development`) a file Vite answers from inside
  the server, an `ssr` client's source modules, styles and assets, is counted
  against nobody, so a page loaded spends one request, not one for each of its
  files. What Vite passes on, a page or its data, is counted then, and the
  server's own routes as they arrive: `countPassedOn` (`app.ts`), which the
  client's web provider calls after it mounts Vite, and which does nothing under
  any other `NODE_ENV`. A `spa` client's files come from Vite's own port and
  never reach the server.
- A batch of typed calls counts as its calls, and a body that is a list, an MCP
  batch, as its items (a tool's endpoint takes at most 100); a batch that would
  pass the cap is refused whole and not counted. A preflight counts as a
  request.
- Past a cap every surface answers 429 with `Retry-After` and the same words: a
  typed call in tRPC's form, `TOO_MANY_REQUESTS`, a route, a page, `/mcp` and an
  address no route has as `{ message }`. They say what happened and when to try
  again, `too many requests came from your network without signing in; next: try
  again in 45 seconds`, and name no file or setting of the project's; past a
  day's cap, `try again in a day`; under a cap of 0, which no wait gets past,
  `requests like this are not taken here; next: ask whoever runs this project to
  let you`.
  The server's log says which cap it was, its number, its file and how to raise
  it, a line beginning `refused: ` and naming no caller, the same line once a
  minute at most ([a refusal's two readers](the-service-layer.md)). The refusal
  comes before CORS is answered, so a page on another trusted origin reads a
  failed request.
- It is kept in the server's memory: at most 100,000 addresses and 100,000
  accounts at once, about 15 MiB each. One more takes the place of the earliest
  counted, so a caller who holds very many addresses locks nobody out, and
  gains one allowance more for each 100,000 requests it sends. A restart
  forgets it, and each server process counts apart: a project of several
  servers admits each cap once a server, and no count is shared between them.

Beside it, better-auth's own limit on its endpoints (`rateLimit`, off under
`NODE_ENV=development`) holds an address to a few sign-ins in some seconds, by
the same address (`CLIENT_IP`), and answers 429 in its own words.

A generated page asks far less than the cap: the busiest, a conversation, sends
8 requests on load in production and 24 under `pnpm dev`.

It bounds how fast a caller asks, never what an answer costs: what a caller may
start, send and spend is the caps above.

## What one account can spend in a day

An agent type's conversations, under the caps above. The bound, `c` the price of
one call: a segment spends less than `BUDGET + c`; a start runs at most
`SEGMENTS` segments, so its segments spend less than `SEGMENTS × (BUDGET + c)`,
and its summaries, one at each close, less than `SUMMARY_BUDGET + c`, so a start
spends less than `SEGMENTS × (BUDGET + c) + SUMMARY_BUDGET + c`, `1.1 + 5c`
credits; it starts at most `DELEGATIONS` delegates, each one ask of at most four
calls spending less than `BUDGET + c` and starting nothing, so a start with
every delegation spends less than
`(SEGMENTS + DELEGATIONS) × (BUDGET + c) + SUMMARY_BUDGET + c`, `2.1 + 9c`; a
user starts at most `MOST_A_DAY` a day, so a user's day spends less than
`22 + 100c` credits, and `42 + 180c` with delegates. With `DELEGATIONS` off
each message may start a delegate, at most `SEGMENTS × TURNS` (80) a start:
`21.1 + 85c` a start and `422 + 1,700c` a day. With `TURNS` off a start is one
segment whatever `SEGMENTS` holds, and makes no summary: it spends less than
`BUDGET + c`, and with `DELEGATIONS` off too each message it answers may start
a delegate, as many as its one budget pays asks for; with `BUDGET` off as well,
nothing bounds them. With `SUMMARY_BUDGET` off its summaries spend less than
`(SEGMENTS − 1) × c`, one call at each close.
The price of a call is its input tokens at its name's input rate and its
output tokens, at most `OUTPUT_TOKENS`, at its output rate: at
`DEFAULT_MODEL`'s 0.25 and 1.5 credits per 1M tokens a reply costs at most
0.003072 credits, so a call of 10,000 input tokens costs at most 0.005572 (a
start then less than 1.13, and 2.16 with delegates; a user's day 22.56 and
43.01), and a call of 1,000,000 input tokens at most 0.253072 (a start 2.37
and 4.38; a user's day 47.31 and 87.56). With `OUTPUT_TOKENS` off a reply's
size, and so `c`, is the provider's limit. A summary's call is shown what the
segment's last ask was shown, that ask's answer and the summary's own ask, so
it costs about one message more: at these rates, on a segment of
`TURNS` messages, each answer and the summary it began with at
`OUTPUT_TOKENS`, about 50,700 input tokens, 0.0157 credits, a sixteenth of
`BUDGET`, and about 0.003 on a segment of short messages; past a tenth of
`BUDGET` only where the segment's messages fill its budget, the person's long
messages coming late in it. What it does not bound: a call's
input, which is the agent's persona and responsibilities, each tool's result
and the conversation so far (a segment's messages and those a close hands on,
each of a person's at most `MAX_SIGNAL_BYTES`: more than a model's window
holds), so the largest input is the provider's limit and not Psytogen's; a
call that fails is recorded and counted where the provider billed it
([a failed call's cost](asks-tools-and-cost.md#a-failed-calls-cost)), and one
that reported no counts is counted as spending nothing; how
fast messages come is
not limited, a conversation taking them one at a time; and the figure is one
user's, so it bounds the project's spend only where sign-up is not open.

A corpus, under the caps above, through every offer a request makes of its
starts and of `add`. One user's day is then at most 5,000,000 characters of
documents added, embedded in about 7,150 chunks; 100 questions and at
most 400 model calls, an answer's asks bounded by `TURNS` (4) and its `BUDGET`
(0.25 credits and the call that crosses it, each reply at most
`OUTPUT_TOKENS`), so less than `25 + 100c` credits; and 500 bench queries. Not
bounded: the price of one model call, `c`; a
project without auth, whose starts are counted by address alone, at most
`ADDRESS_STARTS` a window over the three flows together (1,440 a day an address
as generated), each address its own allowance; and more than one account, the
figures being one account's; nor a command's run of `add`, which no cap counts,
each document it adds at most `TEXT` characters. With a bound on an input off,
read 1 MiB, the most a request's body holds, in its place: 50 ingestions are
then at most 50 MiB of text a day, about 75,000 chunks, and 5 benches at most
about 250,000 queries.
