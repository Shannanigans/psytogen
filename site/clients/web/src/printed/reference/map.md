# `psytogen map`

## Usage

```text
  psytogen map [root] [options]    write the manifest, its text render and
                                   site map, or its page

map:
  --format <format>     json | text | html; default json
  --around <name>       json or text: the slice around one part, by its name
                        or id: what selecting it lights, its files and tests
  root, --service, --include, --external, --reader, --out
                        as psytogen mapping-options --help prints them
  exit 0 written, whatever the deviations; 2 refused, one line on stderr
```

## Reference

```text
map:
  --format <format>     json | text | html; default json
                        text: the plain render, then each client's site map
                        html: the observatory's page as one file that opens
                        from disk, its data inside, nothing fetched (below)
  --around <name>       json (the default) or text, never html: the slice of
                        the map around one part, named as the page names it
                        (<Module>.<name>, a flow by its own name, a surface or
                        command by its name) or by its id (<kind>:...): the
                        parts selecting it on the page lights, the connectors
                        between them, each part's file and the test beside
                        each file
```

`map` runs from the project root or from inside the service as `check` does
([check](check.md)).

The manifest draws the service layer as read
([the service layer](../topics/the-service-layer.md)): a surface's `offers`,
`<Module>.<name>`, the service its handler offers, absent for none, and its
`approval`, an MCP tool's mark, `true` or `false`, absent when none is read; a
command's `offers`, the service its run offers, the same; a flow's `offers`,
each tool by its name and each agent's offer of a service as
`<Module>.<name>`, and its `approval`, each such name's `true` or `false`,
absent when none is read; an agent type's `approvers`, who may answer a request
for each offer but `access`, in words from what the offered service admits and
whether its `RULES` names it, absent where its offers were not read, and its
`escalation`, each offer's escalation path, its rungs in order, absent where
none is stated ([a project's agent types](../topics/project-agent-types.md));
and a
module's `services`, each `{ kind:
"service", name, module, file, description?, input?, tool?, reads?,
writes?, services, gateways, sends?, libraries?, steps?, admits?, flow?,
wait?, starts?, messages? }`, absent
when the module's files define none, `tool` its file's `TOOL`, a string
literal, where it reaches a gateway (an MCP server's tool, [add
gateway](add-gateway.md)), `services` the services it imports and
`gateways` the gateways it reaches, each `<Module>.<name>`, the module covering
its file, else its name alone, `sends` the names among its gateways that
say `sends: true`, absent when none, `libraries` the packages its
`package.json` lists that it and the services it imports use, absent when
none, `steps` its body as read, absent with no
reading ([the service layer](../topics/the-service-layer.md), *A service's
steps*),
`admits` who its rules let through, absent with no reading or a body not read
whole (*What a service admits*), `flow` the flow whose waits it answers, a
signal service's, and `wait` the one wait its `admitSignal` names, each absent
for any other, `ownRule` `true` where it hands that wait, `end` or `retry`,
its own rule, absent otherwise, `starts` the flows it begins, each
`{ flow, at }`, `at` `agent:<id>` or `<flow>:<id>`, and `messages` the
parties it sends a message to, `agent:<id>` or a flow's name, each absent
when none (*What a service admits*); a module's
`repositories`, each `{ kind: "repository", name, module, file, reads?,
writes?, staged? }`, `staged` the names among its writes made at the commit,
its appends' and its staged statements', absent when none, the list absent
when the module's files define none; a module's `gateways`, each `{ kind:
"gateway", name, module, file, sends?, reaches?, config?, atStart?,
inHealth? }`, every gateway a
non-test file it covers defines, one no service reaches among them, `reaches`
the system it names, absent where not read in place, `config` the
configuration values it reads, absent when none, `atStart` true where the
server's start (`wiring/server/index.ts`) imports it, absent where it does not,
`inHealth` true where its module's `registration.ts` names it in `health`
([the service layer](../topics/the-service-layer.md), *What the map reads of
it*), the list absent when the module's files define none; a flow's
`version`, the string its `flow(…)` states, absent for an agent type and where
none was read; its `input`, each field with its schema's text, or one text,
`ReactionInput` or `Schema.Null`, absent as `version` is; its `migrations`, each
older version it takes instances from with how, `no-transform`, `transform` or
`unread`, absent when it states none ([the walk](../topics/the-walk.md)); and a
flow's `steps`, its body as read, a `continueAs(…)` its step runs a `continue`
naming the flow it continues as, absent with no reading ([the
walk](../topics/the-walk.md), *A flow's steps*);
and a page's `calls`, the surfaces its files call, sorted, each once, `[]` for
none, absent where they were not read whole ([its
clients](../topics/project-client.md)), the map's model drawing each a
`calls-in` connector from the page to the surface, one naming no surface
unjoined; a page's `files`, its own, each of the client's files its calls are
read in and the places they import (the tRPC client, the sign-in client, the
caller), sorted, each once, absent where no file of its own was read; and a
client's `takes`, each of its files importing a file of a declared module,
keyed by its path, to those files, tests out, sorted, each once, `{}` for none,
absent where no file was read (`clientImportsAcross`), the map's model drawing
an `imports` connector from each page to the cards of each file its `files`
import, a file of no page (the client's routes) on no card. They are read,
never declared; the manifest's validation reads them as any field, a page's
`calls` or `files` not sorted, each once, refused.

An adapter of a port is `contracted` when a file runs it through the port's
contract and `uncontracted` when none does, counted in the module's ports
cell; a port is drawn only as `port(…)` is read, its file, its members and its
adapters, so none is drawn unchecked. A check the report lists
not run (`check`, its `notRun`) is drawn not run in the text and the page
alike, unless a deviation fails it.

`--format html` writes the observatory's page ([view](view.md)) as one file
that opens from disk with no server: the page `pnpm typecheck` builds into
`@psytogen/observatory`'s `dist/one-file/`, its script and its sheet inline,
its data one JSON block whose `<`, `>`, `&`, U+2028 and U+2029 are escaped,
and a content security policy under which it fetches nothing. It holds the
map's model, the check output, the coverage, the themes, Psytogen's own and
the project's `.psytogen/themes/`, each kept to its known properties as `view`
serves it, and the evals as `view`'s `evals`, `eval` and `evalRuns` reads
answer them reading no run: each eval's entry once, with its committed
result and that file's last commit as git reads it when the page is written,
each case's outcome and every page of its recorded history; every
read is answered from the file, the map laid out and routed in the page. It
draws the Map, Evals' committed results and Settings: Flows, Instances and an
instance are not built into it, nor the worktrees, a flow's diagram, the
Editor setting, an act asking first (`R`, `A`, `S`) or, in a page `map`
wrote, the changes (`d`); a file row copies its path, and each key says what
it does there (`frame.ts`'s `written`). It holds no path of the machine, no
theme of the home directory, no database and no eval's run, so a project
writes the same file on any machine;
`diff --format html` writes the newer side's, opening on its changes, with
no eval ([diff](diff.md)). `--link-base` is gone, refused as no
longer an option, exit 2. The running system is `psytogen view`'s.

On a terminal (`--format text`, stdout a TTY, no `--out`) the text and its site
map are painted ([design language](../topics/design-language.md)) from the
manifest and the check output with every string cleaned, each control character
U+FFFD;
JSON on a terminal has each character a terminal would act on and JSON leaves
as it is (U+007F, a C1 control, a bidirectional or zero-width character)
written as its `\u` escape, the value the same; the page on a terminal has each
such character U+FFFD, its line feeds and tabs kept, so a page whose data holds
none is the piped page byte for byte;
piped and under `--out` every byte is the data's.

The text map's tables, in this order, each under heads of its own and each
printed only when it has a row: `Entities`, `Facts` (each fact of an entity,
its entity, its version and its fields, `<name> <type>` with `?` for an
optional one, `-` for none, the version or the fields `not read` where they
were not), `Modules`, `Inputs` (each field a flow takes, in the order written:
the flow, the field and its schema, the field `-` where the input is one schema
with none), `Migrations` (each migration a flow states: the flow, the
version it is from, the one it is to, `the run time's` for an agent type, and
how), `Flows the worker begins` (each, and its module), `Gate` (in a project
that names one, each module holding it or a service: the gate's file, the
services it stops a caller at and those left open,
[access](../topics/access.md), *The gate*), `Personal data` (each marked
field: the entity, flow or table holding it,
its fact, `input` or `wait <name>`, the field's path, `*` a payload whole, and
`names the person` or `personal, of <whose>`,
[declarations](../topics/declarations.md)), `How long a person's data is kept`
(each kind of the manifest's `retentions` and its `kept`,
[declarations](../topics/declarations.md)), `Platform` (each
provider and wiring part, its layer and its purpose, `-` for none), `Ports`,
`Outside
systems` (each system a gateway's `reaches` names, ordered without regard to
case, then `not named` for those not read, and its gateways,
`<Module>.<name>`, ` (sends)` after one that sends),
`Clients` (when a deviation is placed on a client), `Stores` (each store, its
engine and its tables), `Tables` (each table whose columns were read, its store
and its columns as its model writes them, `<name> <Type>` with `?` or `[]`),
`Unmanaged`, `Config`, `Request stack` (the manifest's
`requestStack`, what `buildApp` registers in its order, each row `#`, `kind`,
`registers` with a mount's file after it, and `at`, its file and line,
[readers](../topics/readers.md), *The request stack*), `Callers written in code`
(the manifest's `callers`: each in words, and `at`, its file and line,
[readers](../topics/readers.md)), `Files taking the database client` (its
`databaseTakers`: what each takes, and its file), `Policy versions` (a row for
each version of its `policies`: the policy, its module, what it asks, the
version, the day it holds from and whether people are asked again, and its
text's file, [readers](../topics/readers.md), *Policies*); then its lines (among
them one
`opted out: <file> <hash's first 12>: <why>` per file an opt-out lists,
each followed by `  excuses <form>: <text>` for each line the check's
`excusedLines` holds of that file,
[readers](../topics/readers.md), *Outside the form*; the page's Coverage
panel lists each opt-out with the lines it excuses), then each
client's site map, headed
`client: <name>`, `form <form>`, `base <base>` (left out where none was read),
`layer <layer>` and `path <path>`, joined by `  ·  `, its pages each at its
whole path, its base first, named by its url's name (one no route was read
for at its name). A client's `base` is read, never declared: its web
provider's `export const BASE: string = "</p>";`, `/` for an `ssr` client,
absent where none was read or no reader ran
([a project's client](../topics/project-client.md)).
The text's `Config` table, after `Unmanaged` when a value was read: `name`,
`secret` or `plain`, and `read by`. The project's own caps (`limits`) and the
Psytogen packages it installs are the manifest's; the text map draws neither
([declarations](../topics/declarations.md)).
Where some module holds a service, the text's `Modules` table gains a
`services` column directly after `entities`
([the service layer](../topics/the-service-layer.md)). Where some
service uses a library, the text's `Modules` table gains a `libraries` column
directly before `checks`: each module's, by name, each once, `-` for none.
Where an entry point exports a file of a declared module, the text's `Modules`
table gains an `exported by` column after `entry points`: each entry point
exporting the module, `<specifier> (<n> files)`, `-` for none; the manifest's
`entryPoints` hold each one's `exports`, the files
([readers](../topics/readers.md)). Where a module's file imports another's,
the text's `Modules` table gains `taken by` and `takes` columns before
`checks`, each module's count of the files of other modules importing it and
of those it imports, read from every module's `takes`, `-` where none was read
([declarations](../topics/declarations.md)).

`map --around <name>` writes the slice of the map around one part, the walk
selecting its card on the page takes: what runs because of it and what
reaches it. Its JSON, keys sorted as the manifest's, holds `around`, the
part's id; `parts`, each part by its id, the one named its manifest record
whole and every other its record without `steps`, `values`, `types` and
`exports`, a card no record makes (a caller, an importer, an agent's tool, a
module of the server's composition) `{ kind, name }`; `connectors`, each
`{ kind, from, to }`, a relation a column holds alone with no key carrying
`held: "column"` beside a key's between the same tables, a table's relation to
itself `from` and `to` its own id; `files`, each part's
`file`, sorted, once; and `tests`,
the `.test` file beside each of those files that exists. Its text is the
part's id and its facts as the page's panel lists them, a provider's or a
wiring part's description named `purpose`, as the manifest names it, each
connector `<from> <title> <to>`, ` by a column, no key` after a held
relation, then `files` and `tests`, each `none` when
empty. A
name no part holds is refused, `psytogen: map: --around names no part
"<name>"; the nearest: <a>, <b>, <c>`, the three names nearest it; a name two
parts hold, `psytogen: map: --around "<name>" names <n> parts: <id>, <id>; give
one id`; with `--format html`, `psytogen: --around writes json or text, not
html`; each exit 2. Every part but a page and a template carries its `file`
([declarations](../topics/declarations.md)); no part carries its line.

See also: [mapping options](../topics/mapping-options.md),
[settings](../topics/settings.md), [readers](../topics/readers.md),
[declarations](../topics/declarations.md), [tables](../topics/tables.md),
[exit codes](../topics/exit-codes.md).
