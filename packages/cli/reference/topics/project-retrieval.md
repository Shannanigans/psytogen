# A project's retrieval

A generated project's retrieval; its briefing keeps a short bullet and points
here.

- Retrieval: `psytogen add corpus <Module> --read <form> --write <form>
  [--dims <n>]` writes a corpus module, once: a document's facts
  (`<Module>Received`, `<Module>Split`,
  `<Module>Embedded` with each chunk's vector, half precision as base64, and
  `<Module>Indexed`), its ingestion `flows/ingest.ts` (a step a stage, the
  vectors from the project's embedder, the gateway `embed` of the provider
  `Models` (`backend/src/providers/models/gateways/embed.ts`, one for the
  project, which every corpus and memory reach, memory's `recall` searching
  by meaning through the same `nearestIn` where it is there), which the
  service `search` embeds a query through too; a stage whose work the
  document holds records nothing more, so an ingestion migrated to a newer
  version embeds nothing again), the read model `<key>Index` (a
  row a document and a row a chunk: its text, a generated `tsvector` and a
  `halfvec`, with an HNSW and a GIN index), folded from the facts in each
  append, so its rebuild calls no model, `retrieval.ts` (`nearest`, the
  index's repository function, calling `@psytogen/runtime`'s `nearestIn`, one
  statement fusing the vector's and the text search's ranks over the two
  tables it names), the service `search` (`services/search.ts`) and the
  service `add` (`services/add.ts`), which adds a document and begins its
  ingestion in one commit; the ingestion's start offers it.
  Each start bounds its input and how many of its flow one user starts in a
  day, each number under its flow's name in
  `backend/src/modules/Journal/limits.ts`, the project's to change: a
  title's and a text's length (`ingestStart`, and the service `add`'s schema,
  so every offer of `add` takes what the start takes), a question's
  (`answerStart`), a bench's documents, queries and each query's text
  (`benchStart`), and each start's count of a day. An input over a bound is
  refused `BAD_REQUEST` (by an offer of `add`, as its surface answers an input
  that does not decode), a start past the day's count (the flow's
  `MOST_A_DAY`, counted on Postgres where the start is written, whatever
  offers it) `TOO_MANY_REQUESTS`; every bound is the journal's `atMost` on the
  start's service's schema, which counts a text's characters as code points
  and a list's items and states the bound in the input's JSON Schema
  (`maxLength`, `maxItems`), so an MCP tool's listing says it, and a text of
  astral characters, two UTF-16 units each, is split into twice the chunks of
  a plain one.
  The answer's asks are priced by the project's `RATES` and refused once it
  has spent its `BUDGET` credits, one a US dollar, the answer then `null` and
  its `ended` `budget`; each reply holds at most `OUTPUT_TOKENS` tokens, one
  that would run longer cut there; both under its name there, as an agent type's
  are.
  Each cap, its default, where it is set and what turning it off costs:
  `pnpm psytogen project-limits --help`.
  What one account can spend in a day under the defaults:
  `pnpm psytogen project-limits --help`.
  Who may read it is one rule, the module's `rule.ts`, written from `--read`
  in the words `@psytogen/flow` gives and the project's to change: `mayRead`,
  one of `anyone`, `signed-in`, `role:<name>`, `owner` (the person who
  ingested a document, the `by` its first fact records) and `agents` (a search
  in an agent's conversation, for whoever started it; a person reading
  directly reads nothing under it, nor does `get` offered as an agent's tool,
  a read of one document never being an agent's), an admin reading every
  document under each; `scopeOf` (`scope.ts`) the documents it admits a
  caller to. Every reader asks
  it: the module's `get` and `follow`, services over its repository, through
  `mayRead`, the answer's and the bench's starts (`answerStart`,
  `benchStart`), which ask it of their caller through the service `query`,
  a caller it admits to none refused `QUERY_REFUSED`, nothing begun, and
  record the documents it admits them to as the flow's `scope`, each flow's
  `may` asking `query` again before each of its live steps, a starter who
  has lost the read refused there in the same words and the flow ended there,
  `ended: "refused"`, one it no longer admits to every document the start
  recorded in
  `SCOPE_REFUSED`'s, and the service `search` itself, for its caller (a
  step's or an agent's tool's the flow's starter, their role by Auth's role
  reader `roleOf`, or under `--no-auth` its `access.ts`'s, which answers
  none; whether the read is an agent's, the caller's flow started with an
  agent's configured tools, and the scope its start recorded, no more than
  which it reads, by `readIn`), handing the index the documents
  they may read, applied before the ranking; a caller admitted to none is
  answered no sources and nothing is embedded. Every offer of `search` reads
  under the rule with no line of its own: a step, an agent's tool, and a
  typed call, a route, an MCP tool or a command `add surface` writes; one
  that queries the index's tables itself does not. An offer
  outside a flow spends the query's embedding, recorded as `model_called`
  with the caller's party id and never the query
  ([asks, tools and cost](asks-tools-and-cost.md#a-call-nobody-reported)), and
  no day's cap counts it. What an agent's tool reads is recorded in its
  conversation for the agent's model, never sent to a follower; the agent's
  words may repeat it. Who may add a document is the
  module's second rule, in
  the same file, written from `--write`: `mayWrite`, one of `anyone`,
  `signed-in` and `role:<name>`, an admin adding under each (`owner` and
  `agents` are no forms of adding, refused saying why). The service `add`
  asks it itself, of its caller, before anything of the corpus is read, so
  every offer of `add` (the ingestion's start, and a typed call, a route, an
  MCP tool or a command `add surface` writes) adds under it,
  a writer it refuses answered `WRITE_REFUSED`, a `Refusal`, nothing written;
  the document's first fact records the caller as its owner, and its
  ingestion is begun in the same commit. An ingestion begun another way finds
  no document and adds nothing; code that records the module's facts itself,
  not through `add`, is asked nothing. A document's id is first come: an id
  already held is refused `TAKEN` (`<Module> <id> is taken`, its kind
  `conflict`), the same words whoever holds it, nothing written. The two
  rules are apart: a writer may add what the read rule keeps from them,
  and whatever an admitted writer adds reaches every reader the read rule
  admits, their agents' searches too; the rule says who may write, never
  what their text says.
  Its documents are listed (the service `list`, a page by id of those the
  read rule admits the caller to, the owner's scope an indexed column),
  replaced and withdrawn (the services `replace` and `withdraw`, under the
  change rule `mayChange`: a document's owner, or an admin); a replaced
  document's old text and a withdrawn document are found by nothing from
  that commit, a withdrawn one read as none, and no answer carries a vector.
  The lifecycle, and what a reader is answered at each stage, is
  `LIFECYCLE` in `decide.ts`: `pnpm psytogen add corpus --help --all`.
  Retrieve before the ask, in a step (`flows/answer.ts`'s `retrieve`,
  `inStep(search, …)`), or as a tool the model calls
  (`agentTool(search, …)`);
  with no index, a tool over a read model's rows answers as well, and is often
  enough.
  A retrieval records the text it found on its result, each score rounded to six
  decimals, names no document in `reads` and records its query's embedding as
  its cost (the service spends it, and the step or the agent's tool that ran
  it records it): what the model was shown is in the journal, never a table
  read again.
  A source's `document` is the document's bare id, the id its ingestion was
  given, so the bench's qrels and an answer's citations name bare ids;
  the index's and the chunk table's rows are keyed by the stored id,
  `<Module>:<id>` (the module's `entityId`), the Postgres index answering the
  bare id from the index row's state, and the memory index a test and an eval
  use takes bare ids (`memoryIndex(<ids>)`, `scriptedCorpus(<ids>)`, which also
  replaces the gateway with the scripted embedder), reading each document
  under its stored one.
  Evaluate it by score: `evals/bench/` replays the bench flow and scores recall
  at `K` against `bench.qrels.json`, the project's labelled queries (the
  skeleton's are the scripted embedder's), `pass: { score }`;
  `evals/answer/`'s judge closes over its history and scores the sources an
  answer names against those retrieved.
  The vectors are `halfvec(<dims>)`, `--dims` 128 to 3,072 (768 by default;
  `googleEmbedding`'s `dimensions` asks Google for fewer). An embedder whose
  vectors the chunk table cannot hold writes nothing: vectors of another size
  than its `embedding` states (its `DIMS` changed without the table), a value
  no finite number at half precision, or not a vector for each text
  (`@psytogen/runtime`'s `unheldOf`, memory's check too). The ingestion's
  `embed` fails saying which, so the flow is held, and `search` is refused
  `the query could not be embedded`, the server's log saying which
  (`unheldWords`, beside `unheldOf`).
  The embedder is `EMBEDDER` in `Models`' `gateways/embed.ts`, written by
  the first `add corpus` at its `--dims` (a later one naming other `--dims`
  refused), held to the embedding
  contract by `backend/test/live/Models.embedding.test.ts`, which
  `pnpm --filter ./backend test:live` runs with the models' own, against the
  provider and never in a gate
  ([a project's agent types](project-agent-types.md)). It is chosen there in
  code, `on(<adapter>, { model, dimensions: DIMS })`, `google` or the project's
  own ([add adapter](../commands/add-adapter.md)), which gives its rate, never
  by an environment variable. Changing it leaves every document
  already embedded found by its words alone until it is embedded again.
  With its adapter's key not set, under `NODE_ENV=development` alone
  (`pnpm dev`), the gateway `embed` answers from the development embedder, the
  scripted embedder at `DIMS` under the id `development` (the one a test's
  `scriptedCorpus` gives, but for its id), offline and free, so a corpus
  ingests and searches with no key; its `<Module>Embedded` facts record
  `model: "development"` and its steps' cost `answered: "development"` at 0
  credits. Anywhere else with no key `embed` dies naming the key,
  as the models do ([a project's agent types](project-agent-types.md)). Only
  vectors of the query's model are candidates: `nearest` is given the query's
  model and, on Postgres, reads each chunk's document's model from its index row
  inside the ranking, the HNSW scan going on past its first candidates
  (`hnsw.iterative_scan = strict_order`, which its one statement sets for
  itself alone, pgvector 0.8 or later) until 40 of that model's pass, so a
  search of the whole corpus for k gets k while it holds that many (as far as
  the scan's `hnsw.max_scan_tuples` reaches, 20,000 by default). A search
  narrowed to some documents, a person's own (`by`) or memory's window, ranks
  their chunks exactly instead, from a pool the statement materialises, so it
  finds them however many nearer chunks others hold, reading each of them; a
  document another model embedded is found by its words alone. Given no
  `text`, `nearestIn` ranks by meaning alone, as memory's search asks. Nothing
  re-embeds a document: the rebuild of `<Module>.<key>Index` replays the
  vectors its facts hold, so once a key is set a document the development
  embedder embedded is found by its words alone until it is added again
  under a new id or the development database is dropped, and no start says
  how many such documents a corpus holds.
  The chunk table is the schema's model `<Module>Chunk`, but its DDL is the
  hand-written migration `<stamp>_<m>_chunk`, kept out of Prisma's migrations by
  `prisma.config.ts` (`tables.external`, experimental at Prisma 7.10.1): a
  column added to the model is added by a migration of your own, by hand, and
  the model and the DDL can diverge with every check passing, so
  `backend/test/integrated/<Module>.index.test.ts` reads every column and both
  indexes by name.
  The module's tests and that integrated test build their documents in the
  module's `samples.ts`: a document that carries more than a title and a text
  is changed there, once.
  The database needs pgvector: `compose.yaml` names
  `pgvector/pgvector:pg17-trixie`.
