# `psytogen add files`

## Usage

```text
  psytogen add files [root]         add the store that keeps a person's
                                   files through the S3 API

add files:
  root                  as add module; default "."
  Writes the module Files: objects.ts (the client, made from the settings
  at each call; a file's key; its kind read from its first bytes), the
  gateways put, read, opened, erase and stored, the services upload,
  offered at POST /api/files, and open, at GET /api/files/:sha256, rule.ts,
  bytes.ts, files.ts (the engine's Files, given to the worker), their
  tests, storage/garage.toml and
  backend/test/integrated/Files.test.ts. Inserts the S3_ settings in
  env.ts, MAX_FILE_BYTES, MOST_MESSAGE_FILES and FILE_TYPES in the
  journal's limits.ts, the start's objectStore() and the worker's files in
  the server's index.ts, takeFiles(app) in app.ts, and compose's storage;
  makes every send and chat panel take files, now and when written later,
  the service held, which a send asks, written with the first send;
  adds the S3_ settings to .env.example and pins
  @aws-sdk/client-s3. A second run writes nothing. Refused, writing
  nothing: no server, no sign-in, no flow engine (no limits.ts), a Files
  module this command did not write, an anchor missing. Takes no option
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

`add files [root]` gives a project with sign-in and the flow engine its
file store: a person's files are kept through the S3 API alone, and in
development compose runs Garage as `storage`, one node, its bucket and key
made at its first start. The client is `@aws-sdk/client-s3`, pinned in
`backend/package.json` by this command alone, so a project that never runs
it installs none.

**The key.** A file is kept at `people/<user id>/<sha256>`: the person's id
from their session, the SHA-256 of the bytes in lowercase hex. An id holding
anything but letters, digits, `_` and `-`, or longer than 128 characters,
is no key's, and neither is a hash in any other form, each refused before
the store is reached, so no key leaves its prefix. A message's fact names
a file by `{ sha256, mediaType, size }` and its sender is the fact's
`from`; a file sent by a party that is not a person (`outside:`, `agent:`,
`flow:`) is kept by no one and its read fails.

**Put.** The gateway `put(person, bytes)` keeps a file the project's
server holds, never through a URL to the store. Its kind is read from its
first bytes against `FILE_TYPES` (PNG, JPEG, WebP, PDF), never from its
name or the type its sender claims, and a file of another kind or over
`MAX_FILE_BYTES` (10 MiB) is refused `invalid` before the store is
reached. It answers the reference a message names.

**Upload.** The service `upload` takes a file's bytes, sent as
`application/octet-stream` to `POST /api/files` behind the session, and
hands `put` the id of the person signed in, or of the person an agent acts
for, never an id its input names; `rule.ts`'s `mayKeep` (`signedIn`)
refuses an agent acting for itself. `bytes.ts`'s `takeFiles(app)` takes a
body as bytes for that route alone, after its session is checked: any
other route refuses `application/octet-stream` 415 before reading it, and
a caller with no session is answered 401 before the body is read. The
body is bounded by `MAX_FILE_BYTES`: a larger one is answered 413 while it
streams, told the most a file may be, and read no further; with `NONE`, the
server's own body limit holds.

**Open.** The service `open`, offered at `GET /api/files/<sha256>`, opens a
file for the person who keeps it: signed in, by a key of theirs, or by an
agent acting for them (`mayKeep`, the rule `upload` asks). It looks under the
caller's own id alone, by the key the file is kept at. Anyone else, an admin,
a stranger and an agent acting for itself among them, is answered as for a
file nobody keeps or a hash of another form: 404, in the same words. So the
route asks no session of its own, whose 401 would be another answer, and how
long an answer takes tells only what the caller keeps. A file two people sent
is kept once for each: each opens it as theirs, and erasing one leaves the
other's. There is no link anyone else can open.

The file is sent as it is read from the store, never held whole, and the
store's connection is closed once it is sent or the caller leaves. Until then
it holds one of the places `MOST_FOLLOWS` counts, one past which is answered
429 ([limits](../topics/project-limits.md)). A `Range` is not read: the whole
file is answered. Its headers are:

- `content-type`, the kind it was kept as, read from its bytes when it was
  sent; `application/octet-stream` for one no longer in `FILE_TYPES`;
- `content-length`, so a file cut short is known to be;
- `content-disposition: attachment; filename="<sha256>.<kind>"`, so a browser
  saves it and never shows it as a page of the project's origin, where a
  script in it would act as whoever is signed in;
- `x-content-type-options: nosniff`, so a browser takes it for no other kind;
- `cache-control: private, no-store`, so no cache holds it for another person,
  or after it is erased.

**Sending.** Each send (an agent type's `<name>Send`, the agents' `send`)
asks `filesProblem(payload, { … })` last before it stages its message; at
its `// psytogen:files` this command writes `kept: yield* held.run({ files:
payload.files ?? [] })`. `held` is written with the first send, by whichever
command comes second, so a project with no agent has no service nothing
offers. It answers the files only once each is stored
under the sender's own id, of its size and kind (`stored`, a `HEAD` of its
key), else it refuses in the same words whether or not another person
keeps it; a message naming none asks the store nothing, and one naming more
than `MOST_MESSAGE_FILES` (10) is refused before it is asked. With no `kept`,
`filesProblem` refuses `files`, `[]` among them, in `FILES_NOT_TAKEN`'s
words: a project with no files takes none. Each client's
`ConversationPanel.tsx` gains `upload.ts`: its chat page picks or takes
dropped files, lists each by name and size, uploads each in turn, then
sends; a sent file shows by name until a reload, then by kind and size,
the journal holding no name, and `[a file that has been erased]` once a
step sent it erased. `add agent-type`, `add agent` and `add page` after
this command make the same insertions.

**Read.** `files.ts` hands the engine `read` as its `Files`, and the
server's `index.ts` gives it to the worker. A read refuses a reference over
`MAX_FILE_BYTES`, and an object whose stored length is not the reference's
`size`, before its body is read; the body is read no further than that
size, whatever the store states, so what one ask holds is bounded by what
was uploaded, an agent type's by `MAX_ASK_FILE_BYTES`, which `add
agent-type` writes ([a project's limits](../topics/project-limits.md)), and
the engine checks the bytes' hash. A read is always under
the sender the engine recorded, so no person reads another's file. A
missing object marked erased answers `erased`; a missing object with no
mark fails, `it is not in object storage and was never erased`, so a lost
file never reads as erased.

**Erase.** `erase(person)` deletes every file under the person's prefix,
paging the list by its cursor, a thousand keys a page, and first leaves a
mark of each at `erased/<h>`, `h` the SHA-256 of the person's id and the
file's hash together, so a message naming one reads erased while no mark
names the person or the file and no one's marks can be listed. A run that
fails part way leaves no file unmarked, and the next finishes it. It
answers how many it erased, and erasing a person whole calls it. No
command or surface offers it.

**With GDPR support.** Where [`add gdpr`](add-gdpr.md) ran, before this
command or after it, a person's own export links to each of their files, and
`open` answers them while they still owe an acceptance: it is named in
`ungated` of the module's `registration.ts`.

**Settings.** `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`
and `S3_SECRET_ACCESS_KEY` are read at each call, the secret redacted and
never in a failure's words, which name the store's answer or the setting
unread. Unset, each takes compose's development value under
`NODE_ENV=development`; elsewhere the server refuses to start, as it
refuses the development key or secret in production. A failure that is no
answer of the store's names its error's code alone, never an address.
Garage's `rpc_secret` in `storage/garage.toml` is fixed, and its port is
bound inside the container alone.

**The map.** The five gateways reach `object storage`; `read` and `erase`
are drawn unused, the map not following the engine's reach to `read`
through `files.ts`. The route `POST /api/files` offers `upload` and
`GET /api/files/:sha256` offers `open`, whose rule admits `signed-in`, the
second route itself open to `anyone`; each send's `held` is drawn as the
service it calls.
`Files` is a module of the server's composition. `MAX_FILE_BYTES`,
`MOST_MESSAGE_FILES` and `FILE_TYPES` are among the project's caps, and the
five settings among its config; `diff` shows a change of each.

See also: [the add commands](../topics/the-add-commands.md),
[a project's limits](../topics/project-limits.md),
[asks, tools and cost](../topics/asks-tools-and-cost.md),
[exit codes](../topics/exit-codes.md).
