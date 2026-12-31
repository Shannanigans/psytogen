# `psytogen add corpus`

## Usage

```text
  psytogen add corpus <Module> --read <form> --write <form> [--dims <n>] [root]
                                   add a corpus module: its documents' facts,
                                   their ingestion, an index of a row a chunk
                                   and its retrieval, through the project's
                                   embedding model, read under one rule and
                                   added to under another; its documents
                                   listed, replaced and withdrawn

add corpus:
  <Module>              the corpus module, which add corpus writes itself
  --read <form>         readers: anyone, signed-in, role:<name>, owner or agents
  --write <form>        writers: anyone, signed-in or role:<name>
  --dims <n>            the values a vector holds, 128 to 3072; default 768
  root                  as add module; default "."
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

```text
add corpus:
  <Module>              the corpus's module, which add corpus writes itself,
                        as add module and add entity write one; its key in
                        snake case at most 42 characters whatever the
                        formatter, so its index <m>_chunk_embedding_hnsw
                        fits Postgres's 63
  --read <form>         who may read the corpus's documents, its module's
                        rule (rule.ts's READ), which every reader asks:
                        anyone, signed-in, role:<name>, owner (the person
                        who ingested a document) or agents (an agent's
                        conversation, for whoever started it); an admin
                        reads every document under each. No default:
                        required where the module holds no rule.ts, and
                        without auth anyone alone; where it holds one, it
                        may be left out, the rule kept, and one naming
                        another form is refused
  --write <form>        who may add documents to the corpus, its module's
                        second rule (rule.ts's WRITE), which the module's
                        service add asks of its caller:
                        anyone, signed-in or role:<name>; an admin adds
                        under each. owner and agents are refused, each
                        saying why. No default: required where the module
                        holds no rule.ts, and without auth anyone alone;
                        where it holds one, it may be left out, the rule
                        kept, and one naming another form is refused
  --dims <n>            the values each vector holds, a whole number from 128
                        to 3072 (the embedding's outputDimensionality);
                        default 768, or the written embedder's DIMS
  root                  as add module; default "."
  Writes, creating what is absent and never overwriting, the module with its
  own facts.ts (<Module>Received, its owner by, <Module>Split,
  <Module>Embedded with each chunk's vector, <Module>Indexed,
  <Module>Replaced, <Module>Withdrawn), state.ts (no vector), decide.ts
  (STAGES and LIFECYCLE, the document's one lifecycle), split.ts,
  retrieval.ts (the index nearest, @psytogen/runtime's hybrid query nearestIn
  under the read rule's scope), scope.ts (scopeOf, the documents the read rule
  admits a caller to),
  services/search.ts (the
  service search), services/add.ts (the service add, which adds a document
  and begins its ingestion), services/query.ts (the service query, the read
  rule's scope for its caller, which each start records),
  services/answerStart.ts and services/benchStart.ts (the services the
  answer's and the bench's starts offer), services/list.ts,
  services/replace.ts and services/withdraw.ts (the services list, replace
  and withdraw, each a procedure of the module's router), services/get.ts
  (the service get, which reads a withdrawn document as none), rule.ts (the
  read rule, from --read, the write rule and the change rule mayChange, from
  --write, the follow rule, a flow's starter or an admin whatever --read,
  and with auth the list rule, a signed-in caller), with --no-auth access.ts
  (the role reader its offers run search with, Auth's imported in its place
  with auth), its repository and its service follow (as add entity and add
  flow write them) and their tests, with auth reads.test.ts, writes.test.ts and
  the integrated <Module>.reads.test.ts; its
  ingestion flows/ingest.ts as add flow writes a flow (its start taking
  { id, title, text } and offering the service add, bounding a title's and a
  text's length and its count of a day by its caps in Journal/limits.ts, its
  follow and signal, the module's get and follow, the worker on the project's
  first flow); each of its three flows' signals offering
  the module's service services/<name>Signal.ts (ingestSignal, answerSignal,
  benchSignal); inserts the entries of its three flows,
  ingest, answer and bench, in Journal/limits.ts, each its caps under its
  name, with its flow's file (an entry there is left as written); the
  read model <key>Index (<key> the module's key, so two modules' corpora are
  two read models), kept inline, its projector readModels/<key>Index.ts, its
  root table <m>_index and its chunk table <m>_chunk (<m> the module's key in
  snake case), their models at // psytogen:models, the root's migration and
  the chunk table's hand-written one; at prisma.config.ts's
  // psytogen:prisma-config the chunk table kept out of Prisma's migrations
  (tables.external); the
  project's models, the module Models at
  backend/src/providers/models/, while absent, as add agent-type writes them,
  "default", the name the answer asks, inserted while they hold none;
  the embedder's live test backend/test/live/<Module>.embedding.test.ts;
  @psytogen/model and the script test:live into backend/package.json while
  absent, @psytogen/model at the version the project holds; and
  compose.yaml's image: postgres:17.6 rewritten to pgvector/pgvector:pg17-trixie
  while the file holds that line once, else the line printed to change by hand.
  Refused, writing nothing: no --read, or no --write, where the module holds
  no rule.ts (naming the forms of each absent), a form it does not take,
  --write owner or agents, a form but anyone without auth, a --read naming
  another form than rule.ts's READ or a --write than its WRITE, a
  module.ts with no single
  // psytogen:module-tables, a module with no entity (add module's alone,
  one line), a facts.ts without the four kinds (a module add
  entity wrote among them), the read model's declaration with no
  retrieval.ts, a model held with no read model declared or another mapping
  either table, a
  prisma.config.ts with no single // psytogen:prisma-config, a
  Journal/limits.ts holding no single // psytogen:limits:flows, and add
  flow's refusals, and a read model <key>Index another module holds. A
  second run writes nothing. Prints as add module, then its steps in the
  order they run: the image's line, the db:generate line, the db:deploy line
  and that the integrated run needs pgvector from now on; the accept of
  each of its two evals while it has no committed result; then the pnpm
  install line. The models' keys are exported by env.ts at // psytogen:config,
  and each is written commented into
  .env.example while no line there assigns it, as add agent-type writes both,
  after WORKER's export and commented line, as add flow writes them
```

`add corpus <Module> --read <form> --write <form> [--dims <n>] [root]` adds a
corpus: the module `<Module>` itself, as `add module` and `add entity` write
one, with
its own `facts.ts` (`<Module>Received { id, title, text, by? }`, `by` the
caller of the service `add` that added it, `<Module>Split { chunks }`,
each `{ index, start, end, hash, text }`,
`<Module>Embedded { model, dims, encoding: "f16", chunks }`, each
`{ index, hash, vector }`, the vector base64 of float16, little-endian, through
`DataView` (`@psytogen/runtime`'s `encode` and `decode`), and
`<Module>Indexed { chunks }`, each kind at
version 1), `state.ts`, `decide.ts` (`stageOf`, the next stage) and
`core.test.ts`, and a `samples.ts` of its own in place of `add entity`'s (a
document, the command that receives it and the facts it leaves), which its
`core.test.ts`, its index, retrieval and entity tests and its integrated
index test read;
its three flows by `add flow`'s work: `ingest` (its input `{ id }`, the
document the service `add` recorded in the commit that began it; steps `split`
(`split.ts`, `CHUNK_SIZE` 800, `CHUNK_OVERLAP` 100), `embed`
(through the gateway `embed`, one call, its cost `callCost`, priced by its
adapter's rate on the server and unpriced in a test, which replaces
the gateway; no call for a document with no chunk; vectors the chunk table
cannot hold, `@psytogen/runtime`'s `unheldOf` (a size other than `dims`, a
value no finite number at half precision, not one for each chunk), failing
it in its `unheldWords` (`the embedder answered vectors of <n> values, and
<m>_chunk holds vectors of <held>; next: …`), nothing written), the
wait `pause`,
`index`, each fenced
through `decide` at the last `seq` read, with the module's `Fact` as the
write's `schema`, and naming the document in `reads`, a
stage the document is already past recording nothing and calling nothing, so
the body stands a second run from its top, and a stage the document
is not at ending the flow, so an ingestion begun with no document added ends at
`split`, `<id> is at its receive stage, not split`, and adds nothing; the stages
and their order are `STAGES` in `decide.ts`, and `embed`, the stage that calls
out, is tried 3 times and then held for a `retry`, never ended),
`answer` (a step `retrieve` running the service `search`,
`inStep(search, …, roleOf)`, recording
`{ query, sources: [{ document, chunk, seq, score, text }] }` and the query's
embedding as its cost, no `reads`, then `askUntil("answer", …)` shown the
sources' text, offered `search` as an agent's tool, `TOOLS` of
`answer.tools.ts`, `[gatedTool(agentTool(search, roleOf))]`, which the flow
imports, so a starter who owes terms
([GDPR support](../topics/project-gdpr.md)) searches as a stranger, its cost
on the tool's run step; `priced(offer(…, TOOLS), { rates: RATES, budget:
BUDGET })` and every ask given `maxOutputTokens: OUTPUT_TOKENS`, as an agent
type is, `definition(deps, limits)` taking its caps from its entry of `FLOWS`
unless a test gives its own, an ask refused once the answer has spent `BUDGET`
credits leaving the answer `null` and its `ended` naming why, `budget`, or
`unpriced` for a model `RATES` does not price, which the follow's last state
carries as its word, as an agent type's end does) and
`bench` (a step `corpus` naming the corpus's documents in `reads`, then
`query-<id>` a query, each running `search`), each with its `<name>Start`
offering a service of the module, a mutation
`.input(<service>.input).mutation(serve(<service>))`, the service's refusal
answered by its kind (`<reason>; next: <next>`): `ingestStart` the service
`add`, answered `{ id }`, `answerStart` the service `answerStart`
(`services/answerStart.ts`, `{ id, question, from? }`) and `benchStart` the
service `benchStart` (`services/benchStart.ts`,
`{ id, documents, queries, from? }`), each answered `{ id, started }`, its
`from` the journal's `startedFrom`, staging the flow's start with the journal's
`begin`, by the caller, in its one commit, an id no flow may be started at
refused `BAD_REQUEST`, its kind `invalid`, and one whose flow is begun,
whoever holds it, its caller too, `CONFLICT` (`the answer <id> is taken`,
`the benchmark <id> is taken`, next `start it under another id`), nothing
written; each of the two runs the service
`query` (`services/query.ts`) first, which answers the documents the read rule
admits its caller to (`scopeOf(mayRead, caller, { agent: false })`, since its
flow reads the corpus as its starter and is no conversation), a caller it
admits to none refused `QUERY_REFUSED` (`FORBIDDEN`), nothing begun, and the
start records that scope as its flow's input's `scope` (the flow's `Input`
requires it, so a start that hands none fails the typecheck); every read in
the flow is held to it, `search`, for a caller whose flow's start recorded a
scope, reading no more than that scope holds whatever the rule admits the
caller to when it runs (`readIn`), a recorded `scope` that does not decode
read as none; each flow states `may: () => inStep(query, {}, roleOf)`, so the
engine asks the same before each of its live steps, never in a replay, as the
role `roleOf` reads then, a caller it admits to no document refused at that
step in `QUERY_REFUSED`'s words and one it no longer admits to every document
the start recorded in `SCOPE_REFUSED`'s (`you may no longer read every
document this was started to read`, next `start it again, to read the
documents you may read now`), the flow
ended there, completed with `ended: "refused"`, the answer none and the bench
with what it had found, nothing of
the step run; so under `owner` an admin who loses the
role while the flow runs is refused at its next live step, and one given it
while the flow runs reads no more than they started with; each service's
schema
takes its input within its bounds, each read from the flow's caps (a title's
and a text's length, `TITLE` and `TEXT`; a question's, `QUESTION`; a
bench's documents,
queries and each query's text, `DOCUMENTS`, `QUERIES` and `QUERY`), through the
journal's `atMost`, a text counted in code points and a list in items, which
states each bound in the input's JSON Schema (`maxLength`, `maxItems`), so an
MCP tool offering the service lists it, and no bound for one that is `NONE`, an
input past one refused `BAD_REQUEST`; the flow's
`MOST_A_DAY`, the most of its flow one user starts in a day, is counted where
the server's store writes the start, whatever offers it, a start past it
refused `TOO_MANY_REQUESTS`; `<name>Follow`, `<name>Signal` and, with auth,
`<name>List`, offering the module's services `services/<name>Follow.ts`
(`ingestFollow`, `answerFollow`, `benchFollow`), `services/<name>Signal.ts`
(`ingestSignal`, `answerSignal`, `benchSignal`) and `services/<name>List.ts`
(`ingestList`, `answerList`, `benchList`), and the module's `get` and `follow`
with their services, as `add flow` writes them;
its caps, one entry of `FLOWS` in `backend/src/modules/Journal/limits.ts` for
each of its three flows, under `"<Module>.ingest"`, `"<Module>.answer"` and
`"<Module>.bench"`, inserted at `// psytogen:limits:flows` with the flow's file
and found by that key, so an entry there is left as written and a flow whose
file is already on disk is given none (its router reads its caps where they
were written to);
the read model `<key>Index` (`Document`: `documentIndex`), kept inline, its
projector `readModels/<key>Index.ts`, which holds `dims`, the size
`<m>_chunk.embedding` states (`@psytogen/runtime`'s `dimsOf`, none on a store
with no database), its root `<m>_index` (the model
`<Module>Index`) and its child `<m>_chunk` (the model `<Module>Chunk`:
`document_id`, `chunk`, `text`, `tsv Unsupported("tsvector")?`,
`embedding Unsupported("halfvec(<dims>)")`, keyed by both, cascading from the
root), `<m>` the module's key in snake case, the chunk rows replaced whole in
`save` when the root row moves forward, each vector cast `::halfvec`, rebuilt
from the facts with no model call, its row `Held` and its fold `next` written
at the repository's `// psytogen:repository`, as `add read-model` writes them;
the chunk table external to Prisma's migrations, `prisma.config.ts` gaining at
`// psytogen:prisma-config` (which `new` writes)
`experimental: { externalTables: true }` and `tables.external`,
`"public.<m>_chunk"` at its `// psytogen:external-tables`, its DDL the
hand-written migration `<stamp>_<m>_chunk`
(`CREATE EXTENSION IF NOT EXISTS vector`, the table, `tsv` generated by
`to_tsvector('english', text)`, the foreign key, `<m>_chunk_embedding_hnsw` on
`halfvec_cosine_ops` and `<m>_chunk_tsv_gin`);
the project's one embedder, written while absent: the provider `Models`'
`gateways/embed.ts` (`backend/src/providers/models/`), which every corpus and
memory import, with its live test `backend/test/live/Models.embedding.test.ts`,
`--dims` its `DIMS` where it is written (another refused, nothing written;
left out, its `DIMS`): `DIMS`, the embedder `EMBEDDER`, chosen here in code,
`on(google, { model: DEFAULT_EMBEDDING_MODEL, dimensions: DIMS })`, and
the gateway `embed`, priced by its adapter; `google` is an adapter of the port
`ports/embedding.ts`, written with it as `adapters/embedding/google/` and
held to the port's contract by
`backend/test/live/Models.embedding.google.test.ts`; where the adapter's key is
not set, under `NODE_ENV=development` alone, the development embedder answers,
the scripted one at `DIMS` values under the id `development`, priced at 0,
chosen at each call ([a project's retrieval](../topics/project-retrieval.md)):
the one way the ingestion's
`embed` and the service `search` reach the embedding model, so a document's
vectors and a query's are one model's (`embedding(embedder, rates?)`, the one
mapping of an embedder, the gateway's and a test's double's);
where the module `Memory` is there (`add agent-type`), memory searched by
meaning, as `add agent-type` writes it (`pnpm psytogen add agent-type --help
--all`);
`retrieval.ts`, the index: `nearest`, a repository function of the read
model, given the query's vector and the model that embedded it, calling
`@psytogen/runtime`'s `nearestIn` with its root's and its chunk table's names,
one `query` whose statement sets `hnsw.iterative_scan = strict_order` for
itself alone (`set_config(…, true)` in its first step, `opt`) (the 40 nearest
by cosine
(HNSW) among the chunks of documents that model embedded, each chunk's
document's `state`'s `model` read row by row so the index is kept and its scan
goes on until 40 pass, so two models' vectors are never compared and a
document another model embedded is found by its words alone; for a caller
the read rule admits to their own documents alone (`by`), the 40 nearest of
those documents' chunks ranked exactly instead, from a pool the statement
materialises, so the scan's bound never hides them; and the 40 best
by `ts_rank_cd` (GIN), fused by reciprocal rank with k = 60, ties by document
then chunk, each score rounded to six decimals in the statement) and, where a
test or an eval names one or more documents, `memoryIndex(<ids>)`, those
folded from their facts by exact cosine (`@psytogen/runtime`'s
`rankedByCosine`), a document another model embedded
left out before the ranking (none named, the query, which a store with no
database refuses in words); `readIn(<flow id>)`, how a read in a flow reads:
whether the flow is an agent's conversation, its first fact recording a `cut`,
and the scope its start recorded as its input's `scope`, none where that is no
scope;
`backend/test/<Module>.scripted.ts`, `scriptedCorpus(<ids>, <embedder>?)`: the
gateway replaced by the scripted embedder at `DIMS` values, unpriced, and the
memory index over the ids;
`services/search.ts`, the service `search { query, k? }`, `k` a whole number
from 1 to `MOST`, 50, the bound `Journal/page.ts` names for a page too, a
larger one refused `invalid` at the door (5 when absent): the read rule's
scope for its caller, in a flow whose start recorded a scope no more than
that scope holds, a scope of none
answered no source and nothing embedded, else the query embedded
through the gateway, its cost spent, and the `k` sources of `nearest`; an
embedding that fails is refused `the query could not be embedded`, next
`search again later`, its kind `unavailable`, with no word of the gateway's
error, and a query's vector `unheldOf` names the same, the
runtime's `unheldWords` in the server's log;
`services/add.ts`, the service `add { id, title, text }`, `id` not empty and
the title and the text bounded by the ingestion's `TITLE` and `TEXT`, read
from its entry of `FLOWS` through the journal's `atMost`, counted in code
points and stated as `maxLength` in its JSON Schema (`NONE`, no bound), so
every offer of it, which decodes by its schema, takes what the ingestion's
start takes: the write rule asked of its caller
before anything is read, then the document's first fact (the `receive`
command through `decide`, its `by` the caller's user id, never a field of the
input) and the ingestion's start, `begin("<Module>.ingest", { id }, by)` of the
journal's `registry.ts`, staged in one commit, answering `{ id }`; an id a
document holds, or whose ingestion is already begun, refused `TAKEN`
(`<Module> <id> is taken`, next `add the document under another id`, its kind
`conflict`), the same words whoever holds it, nothing written; an id no flow
may be started at refused `the id "<id>" cannot be a flow's: <reason>`, next
`add the document under an id of another form`, its kind `invalid`;
the role reader each offer and step runs `search` with, `roleOf`, imported by
name from `Auth/repository.ts` with auth (as the agent type's), so no test and
no `Deps` can hand the offers another, and under `--no-auth` from the module's
`access.ts`, a read answering no role, the project having no sessions;
`Deps`'s `models`, as the agent type's,
imported from the project's models, the provider
`backend/src/providers/models/` (the module `Models`), written while absent as
[add agent-type](add-agent-type.md) writes it and registered at `//
psytogen:modulePaths`, `default`, the name the answer asks (`ANSWER_MODEL`),
inserted into its two lists while they hold none, so an agent type added
before or after the corpus finds the same provider and no module holds a models
file; the agents' `configure` is given the names by `add agent-type` alone,
never by the corpus; the evals `bench` (cut after the start, changes `none` and
`dims-halved`, its judge the mean recall at `K` against `bench.qrels.json`, the
skeleton's labels the scripted embedder's at 768 values, `pass: { score: 0.8 }`)
and `answer` (cut after `retrieve`, changes `none` and `uncited`, its judge,
closing over its history, the share of the sources the answer names that
`retrieve` recorded), declared in `evals.ts`;
`compose.yaml`'s `image: postgres:17.6` rewritten to
`pgvector/pgvector:pg17-trixie` while the file holds that line once, else the
line printed to change by hand (`new` keeps `postgres:17.6`);
its lines printed in the order they run, the image's first (`run docker compose
up -d --wait to recreate the database on pgvector/pgvector:pg17-trixie (its data
directory is kept)`, the by-hand line, or none when the file names the image),
then `db:generate`, then `db:deploy`, then `the integrated run needs pgvector
from now on: every test applies every migration`, these three only when it wrote
the models;
then, for each of its two evals with no committed `<flow>.json`, `run pnpm
psytogen eval <Module>.<flow> --accept after pnpm install, and commit
<the result's path>: the eval holds a change written to fail, and pnpm evals
fails a cell that does not pass while no result is committed` (`bench`'s
`dims-halved` and `answer`'s `uncited` are written to fail, so the project's
`pnpm evals` exits 1 until both results are accepted);
the models' keys exported by `env.ts` at `// psytogen:config`, and
each written commented into `.env.example` while
absent, as `add agent-type` writes both, after `WORKER`'s, as `add flow` writes
them; each flow's `<name>.start.test.ts` holding the case that its start, follow
and signal reach it and the case of its input's bounds (the ingestion's also
that the service `add`'s schema bounds the title and the text as its start does,
and that an id no flow may be started at is refused), and the module's
`entity.test.ts` that its `get` and `follow` read the module's own document
alone, its owner and another signed-in user each answered or refused as the
module's rule answers, a fact that no longer parses the server's error, as
`add flow`'s do,
what the journal does for every flow and every module being tested once in
`Journal/`;
`backend/test/integrated/<Module>.index.test.ts`, run on a database with
pgvector (ten documents ingested, a row a chunk, each column and both indexes
read by name, the hybrid retrieval, the rebuild with no embedder call equal to
the rows the appends wrote, an embedder of another size held at `embed` and
refused at `search`), `<Module>.erased.test.ts` beside it (its read models
show nothing of an erased person, [declarations](../topics/declarations.md))
and, with auth, `<Module>.starts.test.ts`,
run there too (each flow's `MOST_A_DAY` starts by one user taken, the next
refused `TOO_MANY_REQUESTS` with nothing written, another user's taken; a count
that is `NONE`, the next taken too);
`@psytogen/model` into `backend/package.json` while absent, at the version the
project holds; the script `test:live` beside it, as add
agent-type writes it; and the models bullet, as add agent-type writes it, and
the retrieval bullet at the briefing's `<!-- psytogen:runtime -->`, each once;
refused, writing nothing, for a module whose key in snake case passes 42
characters, whatever the formatter (its index `<m>_chunk_embedding_hnsw` would
pass Postgres's 63, which truncates silently), a module whose `module.ts`
holds no single `// psytogen:module-tables` or whose `facts.ts` lacks the four
kinds (a module `add entity` wrote among them), a `--dims` not a whole number
from 128 to 3,072, the read model's declaration with no `retrieval.ts`, a model
`<Module>Index` or `<Module>Chunk` held with no read model declared or another
model mapping either table, a
project whose `prisma.config.ts` holds no single `// psytogen:prisma-config`, a
`Journal/limits.ts` holding no single `// psytogen:limits:flows`, a read model
`<key>Index` another module holds (read model names are one namespace on the
map), and by each of `add flow`'s refusals;
a second run writes nothing.

Who may read the corpus is one rule, the module's `rule.ts`, pure, written
from `--read <form>` with the ingestion and never again, in the words
`@psytogen/flow` gives ([access](../topics/access.md), *A rule, in its
words*): `mayRead`, `rule<Read>(…)`, asked of a caller and a document's owner
(the repository's `ownerOf`, the `by` the document's first fact records, the
caller of `add`) and whether the read runs in an agent's conversation, and
`REFUSED`; the module's `get` and `follow` ask it of one document, never an
agent's read (so under `agents` `get` and `follow` admit an admin alone on
every surface, an agent's tool among them); the answer's and the bench's
starts ask it of their caller through the service `query`, never an agent's
read, since neither flow is a conversation, a caller it admits to none told
`QUERY_REFUSED`, the scope it answers recorded as the flow's `scope`, and each
flow's `may` asks `query` again before each of its live steps, a caller it no
longer admits to that scope told `SCOPE_REFUSED`; `scopeOf(mayRead, caller,
read)`, in the module's `scope.ts`, the documents the rule admits a caller to,
every one where it admits them whatever the owner, those they ingested where
it admits them as the owner, none otherwise, `read.agent` whether the read
runs in an agent's conversation and `read.within` the scope the flow's start
recorded, no more than which is answered, both of which the service `search`
reads for its caller's flow (`readIn`), `covers(scope, other)`, whether a
scope holds every document another does, and `admits(scope, owner)`; a step's
or an agent's tool's caller holds the role `roleOf` reads when it runs (Auth's
`roleOf`, `backend/src/modules/Auth/repository.ts`, on the server, the `user`
table's,
and under `--no-auth` the module's `access.ts`, a read answering no role); and
`mayFollow`, `rule(anyOf(hasRole(ADMIN), isStarter))`, the rule each of its
flows' follow services asks, a flow's starter or an admin with auth (every
caller without), whatever `--read` is, so a corpus read by anyone is still
followed by its starter, and `FOLLOW_REFUSED`; with auth `mayList`,
`rule(signedIn)`, the rule each of its flows' list services asks, and
`LIST_REFUSED`, as `add flow` inserts them. The rule each form writes is
`READ_RULES` of the generator (`corpusRule`, the one text `add corpus`
writes): `anyone`; `signed-in`,
`signedIn`; `owner`, `anyOf(hasRole(ADMIN), isOwner)`; `agents`,
`anyOf(hasRole(ADMIN), agents)`; a role, `anyOf(hasRole(ADMIN),
hasRole(<ROLE>))`, `hasRole(ADMIN)` for the admin's own, its name written at
`roles.ts`'s `// psytogen:roles` and listed in `ROLES` at
`// psytogen:role-list` while absent.
The forms: `anyone` (every reader; the module's procedures keep their signed-in
builders, so a reader with no session reaches the corpus only through a surface
the project opens), `signed-in`, `role:<name>` (a role's name as `add surface`
takes one), `owner` and `agents` (a search in an agent's conversation,
whoever started it; a person reading directly reads nothing, nor does `get`
offered as an agent's tool by `add surface --binding agent`;
what the agent's tool answers is recorded in the conversation for the agent's
model alone, never sent to whoever follows it, but the agent's words may repeat
it, so whoever may start a conversation with an agent given the corpus's
`search` may read the corpus through what the agent says, a search answering at
most 80 chunks on Postgres); an admin reads every document under each. The
service `search` asks the rule itself, for its caller, so every offer of it
reads under it with no line of its own: a step (`inStep`: the answer's
`retrieve`, the bench's queries), an agent's tool (`agentTool`: the answer's
`search`), and a typed call, a route, an MCP tool or a command that `add
surface` writes offering it; the index applies the scope before it ranks
(the Postgres statement restricts both rankings to the owner's documents, read
from the index row's state, and asks every document with no condition, keeping
its HNSW index), and a caller admitted to none is answered no sources, nothing
embedded. An offer outside a flow (a typed call, a route, an MCP tool, a
command) spends the query's embedding with no fact recording it, a cost being
a step's (`runService` records none:
[the service layer](../topics/the-service-layer.md)), and no day's cap counts
such a call, the caps being the flows' starts'. `--read` is required where the
module holds no `rule.ts` (`add corpus is refused, nothing written: add corpus
needs --read <form>, who may read the corpus's documents: anyone, signed-in,
role:<name>, owner or agents; there is no default`); a project without auth
takes `anyone` alone (`--read <form> needs sessions, and this project was
written with --no-auth: its corpus is read by anyone (--read anyone)`); where
the module holds one, `--read` may be left out and the rule is kept, and one
naming another form than its `mayRead` is written in, or a `mayRead` of the
project's own, is refused (`<rule.ts> reads the corpus as <form>, and --read
<given> names another form; the file is the project's and is never
rewritten: change its mayRead by hand, or run add corpus without --read`).
With auth, `reads.test.ts` reads by every reader of the corpus (`get`,
`get` run as an agent's tool, `search` called as a typed call runs it, the
answer's `retrieve` and `search`, the bench) for two owners, a holder of another
role, an admin and each owner through an agent, each answered what the rule
admits and no word of another document, and
`backend/test/integrated/<Module>.reads.test.ts`, on pgvector, the scope applied
before the ranking (one document found among sixty of another owner's by its
vector alone), a step's role read from the `user` table by `search` in a
step, and the service `list` answering an admin, each owner, another person
and nobody a page of what the rule admits them to alone, each case asking the
rule.

Who may add a document is the module's second rule, in the same file, written
from `--write <form>` and the project's to change: `mayWrite`, asked of a
service's caller (`Calling`; an admin adds under every form), `anyone`,
`signedIn`, or for a role `anyOf(hasRole(ADMIN), hasRole(<ROLE>))`, and
`WRITE_REFUSED`, what a refused writer is told (why, who may add a document,
and what to do next), written for the form. The forms: `anyone` (every
writer, signed in or not; the ingestion's start keeps its signed-in builder,
so a writer with no session adds one only through a surface the project
opens), `signed-in` and `role:<name>` (a role's
name as `add surface` takes one). `owner` and `agents`, which `--read` takes,
are refused: every document is the person's who adds it, so `owner` would
admit whoever `signed-in` admits (`--write owner is not a form of adding: every
document is the person's who adds it, so it would admit whoever signed-in
admits; to let each person add documents only they read, give --write
signed-in --read owner`), and no tool of an agent adds a document (`--write
agents is not a form of adding: no tool of an agent adds a document, and an
agent's tool acts for the person it talks with; give who may add documents:
anyone, signed-in or role:<name>`). Adding a document is the service `add`,
which asks the rule itself, of its caller, before anything of the corpus is
read, so every offer of it adds under the rule with no line of its own: the
ingestion's start, and a typed call, a route, an MCP tool or a command that
`add surface` writes offering it (a command run `--as <user
id>` adds for that user, one run without `--as` for nobody); a writer it
refuses is answered `WRITE_REFUSED` as the surface answers a refusal
(`FORBIDDEN`, 403, an MCP tool's error, exit 1), `<reason>; next: <next>`,
nothing written, and nothing counted. A writer the rule admits is counted
where the server's store writes the ingestion's start, through any offer a
request makes: its day, and with no user its address, one past either
answered `TOO_MANY_REQUESTS`; a command's run is not counted. An ingestion begun
any other
way (`startFlow` by hand, a child flow, a command of the project's own) finds
no document and ends at `split`, adding nothing; code of the project's own
that adds a document runs `add` (`runService`, or `inStep` in a step) or offers
it, and code that records the module's facts itself, through `decide` and not
`add`, is asked nothing and must ask `mayWrite` itself. A document's id is
first come: an id a document holds, or whose ingestion was begun, is refused
`TAKEN` to every writer the rule admits, the holder among them, in the same
words whoever holds it and whether or not the writer may read the holder's
document, nothing written, so a writer the rule admits may take an id another
means to use; a writer the rule refuses is told the rule's words, held or not.
Two adds of one id at once are one added and the other's commit failing on the
document's fence, a refusal of the kind `conflict` (`STALE`, [the service
layer](../topics/the-service-layer.md)), nothing of it written; called again,
it is refused `TAKEN`. The two
rules are apart: a writer may add a document the read rule keeps from them (they
follow their ingestion, and are refused the document by `get` and every
retrieval). The rule bounds who may write into what the
readers the read rule admits, and their agents, are shown; it does not judge
what an admitted writer's text says: a document written to steer a model reaches
every reader the read rule admits. `--write` is required where the module holds
no `rule.ts` (`add corpus needs --write <form>, who may add documents to the
corpus: anyone, signed-in or role:<name>; there is no default`, and with
`--read` absent too, both named in one line); a project without auth takes
`anyone` alone (`--write <form> needs sessions, and this project was written
with --no-auth: documents are added by anyone (--write anyone)`); where the
module holds one, `--write` may be left out and the rule is kept, and one
naming another form than its `mayWrite` is written in, or a `mayWrite` of the
project's own, is refused (`<rule.ts> adds documents as <form>, and --write
<given> names another form; the file is the project's and is never
rewritten: change its mayWrite by hand, or run add corpus without --write`).
With auth, `writes.test.ts` adds a document through the service and through
the ingestion's start for a person holding no role, one holding another role, an
admin and nobody, each answered as `mayWrite` answers them, the owner on the
document's first fact and on its ingestion's `flow_started` the caller, never a
field of the input; a held id refused `TAKEN` to each the rule admits and the
rule's words to each it refuses, the holder's document unchanged; and an id
whose ingestion was begun another way refused `TAKEN`, no document written. The
module's other tests that need documents add them with
`ingestedAsAdmin(<ingestion>, <store>, <document>, <by>?)`
(`backend/test/<Module>.ingested.ts`, beside `<Module>.scripted.ts`):
`add` run for `by` read as an admin, whom the rule admits under
every form, then the ingestion run to its end, the flows registered (`useFlows`)
as the server's worker registers them, so they hold under every form; every
corpus test and both evals run what they run under `scriptedCorpus(<ids>)`, the
gateway `embed` replaced by the scripted embedder and the memory index over the
ids (the bench's `dims-halved` its embedder cut to half); and no file but
those two, a test or an eval names `ingestedAsAdmin`, `scriptedCorpus` or
`replaceGateway`, so no production path adds as an admin or replaces the
gateway. A test that needs a person to hold a role names its users,
`memoryUsers({ <id>: <role> })` around its effect (`backend/test/users.ts`,
which only tests and evals import, Auth's `repository.test.ts` failing if any
other file does), which Auth's `userOf` reads in place of the `user` table;
the two evals run their reader as an admin so. See
[access](../topics/access.md).

Each cap, its default, where it is set and what turning it off costs:
`pnpm psytogen project-limits --help`.

A document's lifecycle is one table, `LIFECYCLE` in `decide.ts`, which
`decide` and `apply` both read: `receive` → `split` → `embed` → `index` →
`indexed`, a `replace` from any stage after `receive` back to `split`, the
document's next `revision`, and a `withdraw` from any of them to
`withdrawn`, which takes nothing more. The same table says what a reader is
answered at each stage, `none` (`receive`, `withdrawn`: as if never added),
`held` (by `get` and the list) or `found` (by a search too, `indexed`
alone), and every reader asks it (`isHeld`, `isFound`, `FOUND`, the last
bound into the index's statements), never a stage's name. The state holds
its `stage` and `revision` and no vector, so `get` and every answer read
from it carry none; `get` of a withdrawn document answers as of an id never
added, `{ state: initial, seq: 0 }`.
The service `list` (`PageInput`, the journal's one page form) answers a page
of the documents the read rule admits its caller to, `scopeOf(mayRead,
caller, readIn(flow))` as `search` takes it, each `{ id, title, stage, seq }`
by id, from the index's columns: `<m>_index` holds `by`, `stage`, `title`
and `model` beside `state`, `@@index([by, id])`, so an owner's scope is
decided by the indexed column in the statement (`list<Module>Index`, the
read model's repository function); a withdrawn document is in no list. The
service `replace { id, title, text }` (bounded as `add`) and `withdraw { id }`
ask `mayChange` of their caller and the document's owner, read from its
first fact before anything else of it: the owner while the write rule
admits them (`--write role:<name>`: holding the role), or an admin; a caller
it refuses is told `CHANGE_REFUSED` in the same words whether or not the
document exists, after the same one read, nothing written. `REFUSED` and
`CHANGE_REFUSED` name the id.
A replace records `<Module>Replaced`, its owner unchanged, and begins the
ingestion of the
next revision at `<id>@<n>` (`ingestionKey` and `revisionOf` in `facts.ts`)
in the same commit, counted by the ingestion's `MOST_A_DAY`; an id ending
`@` and a number is refused by `add`; a step of an ingestion whose revision
a replace or a withdrawal left behind records nothing. In the index a
replace deletes the document's chunk rows in its commit, an embedding writes
the next revision's, and the retrieval reads a chunk only of a document at
`indexed`, so the old text is found by nothing from the replace's commit and
the new by nothing before its index step, one statement reading either the
old document whole or none of it; a withdrawal deletes the index row
and its chunks in its commit, and its id is never taken again (`TAKEN`). Its
facts stay in the journal, as every fact does.

See also: [the add commands](../topics/the-add-commands.md),
[asks, tools and cost](../topics/asks-tools-and-cost.md),
[exit codes](../topics/exit-codes.md).
