# `psytogen view`

## Usage

```text
  psytogen view [root] [--port <n>] [--against <ref>] [options]
                                   serve the map as a page on this machine,
                                   print its address and open it in the
                                   browser; Ctrl-C stops it

view:
  --port <n>            the port on 127.0.0.1, 1 to 65535; default 4747
  --against <ref>       the commit d and v compare the working tree with;
                        default the main branch. Mapping it runs that
                        commit's psytogen.ts in a child process, as diff does
  --database <url>      the running system's database; else DATABASE_URL
                        in the shell or .env; read-only but for an act
  --by user:<id>        whom acts record and reads run as; default nobody
  the map draws in bands or rings (b); a click or the arrows select a card
  and light its reach; scroll pans, ctrl-scroll zooms; ? lists every key;
  ⌘K goes to any screen, card, flow, eval, instance or act. g f the flows,
  g i instances (space pauses), g a agents, g u users, g e evals.
  enter opens, esc returns. t tables, c deviations, d changes, v
  coverage, w the worktree watched, p the project, o a file in the editor
  Settings names. A change re-maps it. Asking first, R resumes and
  E ends an instance, C adds a case; on Evals R runs, A accepts. check's
  options apply: --service, --include, --external, --reader.
  exit 0 stopped (Ctrl-C); 1 a throw; 2 refused: a port taken, a project
  that does not map, an --against git cannot read; 143, 129 a signal
```

## Reference

`view [root] [--port <n>]` maps the project as `check` does, with the options
of [mapping options](../topics/mapping-options.md), a root inside the service
re-based to its project root, and serves the observatory's page
(`@psytogen/observatory`, built by `pnpm typecheck` into its `dist/page/`) on
`127.0.0.1` alone, at `--port` or `VIEW_PORT`, 4747. It prints `the
observatory, on this machine alone: http://127.0.0.1:<port>/?token=<token>` and
`Ctrl-C stops it`; on a terminal it opens the browser at an address whose token
opens the page once and only within a minute (`OPENER_MS`), since a browser's
arguments are readable by another user of the machine (`opener`; `open`,
`xdg-open` or `url.dll`, a failure to start one passed over). The token is
exchanged for an `HttpOnly`, `SameSite=Strict` cookie named for the port and
the address redirected without it; a request without the cookie is refused 403,
each run minting its own token. The server answers `GET` and `HEAD`, and `POST`
for an act alone (below), every answer with its policy headers (a content
security policy allowing the page's own files and nothing else, no inline
script or style element), a second `Host` 421, an address it cannot parse 400;
`/` goes to `/<project>/map`, every screen's address answers the page's
`index.html`, and its files are served from `/_assets/`.

`map --format html` and `diff --format html` write the same page as one file
that opens from disk ([map](map.md)): the Map, Evals' committed results
(`map`'s page alone) and Settings, every read answered from the file; no
server, worktree, database, editor, act or eval's run.

The page reads, under `/api/<project>/`: `offers`, the reads it holds;
`map/<arrangement>`, the model of the map (`mapModel`) and its placement in
`bands` or `rings` (`placeMap`); `map/<arrangement>/<style>`, each connector's
path in `square`, `rounded`, `curved` or `flowing` (`routeMap`, `connectorPath`)
and what `layoutProblems` finds of them, the page's status line under the
overview counting the connectors routed and how many of them, if any, are drawn
on selection, then saying each found problem; `check`, the check output as
`check --format json` prints it; `flows`, each flow's row (`flowRow`: its
module, version, steps by kind, waits and who answers each, the flows it starts,
whether it continues into a next segment, its limits) in the order of module
then name; `flow/<name>`, that flow's row and its diagram
(`flowDiagram`), an unknown name or a further part 404; `themes` and
`theme/<file>`; `worktrees`, below; `changes/<arrangement>` and
`changes/<arrangement>/<style>`,
the map drawn over the union of the working tree and the main branch
(`unionOf`, `changesOf`), each card and connector one side holds alone or a
difference falls on marked added, removed or changed, a file an entry point
exports falling on the entry point listing it, a field of a provider, a wiring
part or a module holding no part (its `imports`, `takes`, `purpose`) on its
card, a module added or removed whole marked on its lane, a line of the
`requestStack` marking the lane of the module at the server's place changed,
beside the lines `psytogen diff <main> :worktree --format text` prints for the
manifest and the
deviations the working tree's check prints, the comparison a read state
(`Reading`): read, or failed in one line beside the working tree's own map;
`changes` alone, that read state without the map, what the Changes button
counts; `coverage`, `check`'s figures and each module's, the opt-outs of
`settings.optOuts` by file with their why, their hash and the lines `check`
found each excuses (its report's `excusedLines`), each marked added against
the main branch and each it no longer holds listed removed (`coverageRead`),
the comparison the same read state; and `events`, a server-sent stream. The
model, the placements, the routes and the diagrams are worked out in the
server, once a mapping, each when first asked: an arrangement never shown is
never laid out, and the page asks for an arrangement's routes only once
its cards are drawn, so the cards come first and the keys never wait on the
routes. A change under the include globs, to the service's `psytogen.ts`, to its
schema, to an eval's committed result or to its `cases/` or a file in it re-maps
the project and tells each open stream `changed` once for a
burst; the page reads the map again, keeping the arrangement, the camera and the
selection, a card no longer drawn unselected; a watch that fails is said
`unwatched` and the page says the tree is not watched. A page in a hidden tab
closes its stream and reads again when shown.

A theme is served as the properties of `THEME_PROPERTIES` it sets and nothing
else, each value of plain forms: numbers, lengths, colours, words, quoted
strings outside a function, and the functions `calc`, `min`, `max`, `clamp`,
`var`, `rgb(a)`, `hsl(a)`, `hwb`, `lab`, `lch`, `oklab`, `oklch`, `color`,
`color-mix`, `light-dark`, the gradients, `cubic-bezier`, `steps`, `linear`
and `drop-shadow`; a value holding any other function (`url(`, `image-set(`),
`@import`, `\`, `<`, a brace, a control character or an unclosed quote or
parenthesis is dropped, a theme that cannot be read is said in the top bar
([design language](../topics/design-language.md)).

The map: cards in their module's lane at their kind's depth (storage,
repositories, services and surfaces, the deepest first), or in
their kind's group (the clients, the callers outside and the importer, above
the project under *Outside the project*, the gateways under *Outside systems
the gateways reach*, one group a system, headed by their `reaches` as it is
written, over two lines broken between words when one does not hold it, ordered
by name without regard to case, one column wide when it holds one gateway, a
gateway whose `reaches` is not read under *Reaches not named*;
a gateway's card its name, tagged by its module; the configuration its file
reads a fact of its card, a secret said and the other modules reading it
named), the lanes' names on the project's fence;
a package imported is an `imports` connector onto its own entry point (`"."`):
from each service whose `libraries` name it, else from the entry point of each
module whose `imports` name a module of it and no service of the module does,
never between two modules of one package; *a project using it*, the importer,
its panel saying *a project that installs a package of this project*, alone in
its group *Imported by* and never a caller, imports each entry point read
`packed`; an entry point's card lists the files it exports, by the module
holding each (its files' module found as coverage finds a file's, `exports,
from <module>`), tagged with their count, a file of no module not listed; a
module of the layer `providers` or `wiring` is the server's own and no
module's: the lane *Platform*, the first inside the fence, at its left in
bands and first after the spine in rings, drawn as a client
is (its edge, and a bar holding its title and *the server's own*, each group
of it counting its cards), holds each one card,
`Provider` or `Wiring`, in a group of its layer laid out as any group is,
and the parts a wiring part holds (the server's own routes,
each group headed by its part and its way in, `Server · HTTP`), and those of
a module of the layer `paths` or `api` (`SHARED_LAYERS`), the paths and the
router's type the server shares with its clients, `Paths · Entry points`, no
lane of its own and no card for it, its layer checked as any (one holding no
part is a composition card); a provider's or wiring part's purpose
([declarations](../topics/declarations.md)) is not drawn on the map: it is the
card's description, as a service's is, which a card's title names on hover
after its kind and name; selected, its panel, headed by its kind, says it
whole first, as a service's (none is `check`'s `purpose-missing`, marked on the
card as any deviation is), what it *provides* (the files of it other modules
import; the names each exports are not on the map), what imports it, drawn on
selection, and, where nothing does, for a provider that no other module's file
imports it, for a wiring part that it is the server's start, at the server's
place, or that what runs it is not on the map; any other
module holding no part is one card of the server's composition, reading its
files as `check` counts them, its panel saying so, its layer and path lines of
it, in a group of its layer inside the lane of the module at the directory of
the server's place (*Where things live*, [the project](../topics/project.md))
at the services depth, after its templates, or, where no module holding a part
is there (a wiring part being in the lane *Platform*), in a last lane under its
layer, its panel listing the lines each way; an `imports`
connector runs, for each file of a module's `takes`, from each card of that
file to each card of each file it takes, a service's line to an entry point
being its `libraries`' alone: a file's cards are a service, gateway, repository
function, port, flow, command, read model or entry point by its `file`, a flow
also for its agent's tools', a template by its place
(*Where things live*), every command of a module for its registry, every tRPC
surface for its router and every HTTP route for its routes; a composition card
for any file of its module; a client's file each page whose `files` hold it
(its client's `takes`, [map](map.md)), so a page importing the shared tRPC
client is drawn importing the router's type, and a client's file of no page,
its routes file among them, is on no card; where any card, a service's or a
flow's alike, has a call line (reads, writes, reads and writes) to one of a
file's repository functions, its import of that file draws no line to the
file's repository functions, its call lines drawing those it calls, so a
service selected lights what its surface selected lights below it; a card
with no call line into the file keeps every line of its import; a
composition card's panel names the files on no
card under *taken by, on no card* and *takes, on no card*, and the panel with
no card selected,
under *Imports no line draws* (the model's `undrawnImports`), each module's
or client's import no line draws, as `<module> imports <module>: on no
card: <files>` or
`: only its tests import it`, correct code the status line does not count; an
`imports` line (the kind's `onSelection` in `CONNECTOR_KINDS`) is drawn, and
followed by a selection, only where one of its ends is selected, but one from
an entry point, the importer or a service to an entry point, so at rest only
those are drawn, the database provider selected drawing what takes it and a
service selected what it takes and the other modules' parts it imports;
the panel with no card selected lists, after the modules, the server's
*Request stack*, headed with the lane of the module at the server's place
(*Platform* where that module is a wiring part), each
entry in its order as `<n> · <kind> <name> (<mount's file>) · <file>:<line>`,
each path under the source root, then, where the code writes any, its *Callers
written in code*, each `<source> as <who> · <file>:<line>`, and its *Files
taking the database client*, each `<what> of <where> · <file>`, and its *Policy
versions*, each `<name>, asks <asks> · version <n> from <day> · <text's file>`,
`, asked again` after the day of one put to people again
([readers](../topics/readers.md));
a composition card is no part of its lane's count, the
last lane counting its modules; in rings each lane's
boundary drawn ring by ring from its arcs, a depth's title the layout left out
not drawn. Every label
is cut to its card in the theme's fonts, a card's label before its tag: a tag
cut to the room the label leaves, a count of files shortened to the count
alone, then left out, and below 34% the small text is
hidden. The connector style is Settings › Appearance's, one for every map. A
selected card is drawn bright, what runs because of it and what reaches it lit
and the rest dimmed, a group's edge, title and count, a lane's name and the
Platform lane's edge among them where nothing selected or lit is inside
(`holdersOf`), each connector followed as its kind's `selection` in
`CONNECTOR_KINDS` says: the lines code runs along (calls in, offers, offers its
agent, calls, writes, reads and writes, stored in, streams) followed on, down
from the card and up to it; a read followed through an entity or read model on
to its table alone; the flows an entity or a service starts, the flows a
service sends a message to and the read models an entity keeps followed down
from it unless a read reached it, and up from them only to its writers; a reach
of an outside system (reaches, delivers through) followed down to its gateway
and never on through it, a webhook's route being joined to its gateway by name
alone, and up from a selected gateway alone; an
import one step, so a service lights the entry points it imports and nothing
they import, a line drawn on selection from the selected card alone; a
relation one step from a selected table alone. An outside system is selected
as a card is, by a click on its group or by its name after `/`, its edge drawn
bright, each of its gateways and what each lights lit, its panel naming who
reaches it and its gateways by what each does (*Delivered to through*, *Calls
in through*, *Called through*). In
every style every
connector is painted under the titles and the cards with its stretch under a
card or any text cut out (every title's
line measured as drawn, or to its whole width where it is cut, a card's label
row from edge to edge, whatever its label and tag are cut to, and a change's
mark, each with a small margin), a lit line's glow drawn from it as cut, so
fading where it is cut, and that stretch painted again over them twice:
clipped to the cards less their text, and clipped to the text. Each of those
two copies is one layer of the lines not lit and one of the lit lines over it,
so lines meeting there are
never stronger than one: under a card a line not lit at the theme's
`--line-under` and a lit one at `--line-under-selected`, over text at
`--line-over-text` and `--line-over-text-selected`, so in every theme a line
passing through a card or a title can be followed, faintly, its text read as
if nothing crossed it, and a line ending at a card is whole to its edge with
its lit end; a selected card's connectors are told apart by their stroke and
their lit ends. The panel names
the card, a module's part as `<Module>.<name>`, its facts (a table's columns
among them, as the text map writes them; what a flow takes cut at three lines,
the whole on hover), its steps and its connectors each way, each a link, an
entry point's names after them and its files after them by the module holding
them; with nothing selected it counts the parts, the clients, the gateways and
the outside systems they reach, and those not naming what they reach, lists the
modules, each under its digit, and lists under *Not drawn whole* what the model
could not place or join, which the status line counts. The overview
draws the whole map and the view's frame; a click or a drag there moves the
view. The zoom reaches from an eighth of the whole map to 220% (to the whole map
where that is nearer), any point of the map can be centred, and the buttons
beside the zoom's figure name their keys. The map opens, and `b` turns it with
no card selected, whole below its tools where a card's name, 11 px at 100%, is
drawn at 6 px or more (`LEGIBLE`, 55%); a map too large for that opens at 55%
on the part of it holding the most cards whole, below its tools, with no card,
title or group under them and none across the pane's left edge, a band's name
among them; across, the map centred where it fits, else that part from its
left (`opening`). A pane resized before the map is moved opens it again; after,
it keeps the map as near the whole as it was. `0` fits the whole below the
tools, and `+` `-` or an arrow pressed while the view glides go on from where
it is going. A change that does not map leaves the map drawn as last read, the
status line saying why.
`b` and the Bands and Rings buttons change the arrangement in place, kept in the
browser with the theme, light or dark and the connector style; the cards glide
to their places, stilled under the system's reduced-motion setting. A focused
button answers `enter` and `space` itself, never a key of the screen, but a
key the table marks `over` (Instances' `enter`).

The store and the pages: `t` selects the store (again, the next; after the last,
none), each of its tables lit and every relation drawn, a relation a column
holds, with no key, dotted beside a key's between the same tables (`held`), a
second connector of one pair routed off the first's way so both are seen, and a
table's relation to itself a loop off its card's right side (else its left),
laid before every other line, which keeps clear of it, the
map framed on the tables by the opening's rule (`opening`): whole where their
names are legible, else at 55% on the part holding the most of them; `esc` lets
it go, the frame kept. With the store or a table selected the rest dims further
than for another card, so its tables and relations stand out on a large map. Its
panel says its engine, its tables counted as facts, derived and stateful, its
relations and those by a column, its tables under their modules (each its
columns and relations counted) and every relation as `one 1—n many`, each a
link. A table's panel says what holds it (`kept by` the read model keeping it),
then its relations both ways, its columns a row each with their type (`?`
optional, `[]` a list), *Written by* and *Read by*, each card with the services
calling a repository function under it, and *Kept from*, the entities its read
model is kept from. An entity's card is tagged `entity`, where a table's says
what it holds; its panel says its history, `every fact kept`, then *Facts*,
each fact by name with its version on the right (`version not read` where it
was not) and its fields a row each with their type as a table's columns are
(`?` optional), `no field` for none and `its fields not read` where they were
not. A client's group is selected as an outside system is, by a click or by its
name after `/`, its edge bright, its pages and what each reaches lit; its panel
says its form, base and path, then its pages by path, each a link
with its name, `▲` in red where `check` places a deviation on it, else `●`
declared and read in its routes or `○`, `not declared` or `not read` beside, and
how many are not declared. Each page's status is `clientPages`'
(`@psytogen/mapper`), the one pairing of a page read with the most specific
declared client its root lies under, which `check` and `map`'s site map read:
a page read and not declared is a card in its client's group, dashed and tagged
`sighted`, where its `undeclared-page` falls; a page of a client whose code the
reader did not read (the check output's `reading.clients` lacks its path) is
`declared; its client's code was not read`, unmarked, as `check` looks for none
of its pages. A page's panel says its directory, its status, the call its path
was `resolved from` where read, and the module listing it (`listed by`). The
reader reads pages only under the declared clients, so none is read under no
client. With nothing selected the panel lists the clients, each its pages
counted, and the stores, each its engine, tables and relations, after the
modules, each choosing it; then *Configuration*, each value the environment
provider exports a row, its name, `secret` where it is and the modules reading
it (`read by no part` where none does).

The Map's top bar says first what `check` says of the tree, Check: `passes`
or its deviations in red, counted from the map drawn, which holds them, then
its evals with no accepted result in amber where any is; then the Coverage
figure, `check`'s files covered of its total, both of the one mapping. A count
of deviations is a button, `c`, opening the Check panel. No readout of a top
bar is cut or squeezed: where the bar has not room for all, the rightmost is
hidden whole, then the next, so Database and Live go before a screen's own,
which it draws first; one in red (a Database not read, not answering or none
found, Check's deviations) goes after every other. The screens are in the
sidebar on the left, Settings at its foot, each by its name and key or,
collapsed, its key's letter; `\` or its button turns it, kept in the browser,
and with none chosen it is expanded on a window 1440 wide or more. Every
screen's key bar is one row (the design language's rule): it names keys, the
Map's gestures in `?` alone; where it has not room for all, its acts (the
`acts` group: Instances' `y`, `R` and `E`, Evals' own) are hidden after every
other entry, in the bar's order.
A key means what its screen binds it to (`t` the tables on the Map, the
timeline or diagram on an instance), and `?` lists the keys of the screen it
is pressed on.

The palette (`⌘K`, `ctrl K` or `:`, on every screen; the key bar's right end
says `? keys · ⌘K palette`) is the page's one "go to", in groups: the screen's
own, its keys of one press, or of presses that are one act's (`synonyms`: `+`
`=` zoom in), that it offers now (the key bar's rule for `c` and `C`, the row's
`acts` for `R` and `E`), on the Map each module by its
number and on Instances each state by its digit (`State waiting 4`); Go to,
the screens by their `g` keys; Choose, the project, the worktree watched, Light,
Dark or System, the sidebar and the theme; then the map's cards, clients and
outside systems, the flows and the evals the `evals` read lists, Flows' and
Evals' own first on their screens; and an
instance by its whole id (`<flow>:<key>`). The key list `?` and the key bar
read is its one source of acts. Typing keeps the rows whose names hold its
characters in order, a run and a word's start ranked first (`matched`), at
most sixty drawn (`PALETTE_ROWS`), the list scrolling and the foot counting
them, `60+` past that, of all; `↑` `↓` move, `enter` runs the row chosen and
`esc` closes. A card goes to the Map, selected and framed; an act runs its
key's own act, one asking first asking. It reads the map the Map holds, else
`map/<arrangement>`, and `evals`, only while open, its code loaded with the
page. The Map's `/` opens it holding the cards alone, one index and one
matcher. The top bar's Project (`p`) opens the projects: `psytogen view` serves
the one it was started in, marked, its root beside it, so `enter` or `esc`
closes it. `o` opens a file the reads name in the editor Settings › Editor
chooses, kept in the browser (VS Code, Cursor or none, the default): on the
Map the selected card's `file`, on Evals the eval's committed result, a click
on either doing the same. The browser opens the editor's own link,
`vscode://file/<root>/<path>` or `cursor://…`, each part percent-encoded,
built in one function (`editorLink`) from the root and a path a read sent,
none for a path absolute, holding `.`, `..`, an empty part, a backslash or a
control character; with none chosen `o` copies the path from the root. The
server runs nothing for it. `root`, asked only while an editor is chosen or
the projects are open, answers `{ root, shown }`, the absolute root of the
tree read, a watched worktree's own (`worktree=` as the map's reads take it),
and `shown` the same with the home said `~`, behind the reads' door: the
bound `Host`, the run's cookie and a `Sec-Fetch-Site` of the page itself, so
another port of this address, another site or a `file:` page is refused 403;
it is the one answer holding an absolute path. The Evals, Instance and
Settings screens' code is loaded when one is first opened.

The changes, coverage and deviations (`d`, `v`, `c`, and the Changes, Coverage
and Check buttons, one at a time, before the zoom and Fit, Changes counting the
changes' lines once `changes` is read, drawn or not, Coverage flagging the
opted-out files where any is, and Check, there only where `check` reports a
deviation, counting them in red; the top bar's Coverage figure turns coverage
on too): each draws its panel over the map's left, the map fitted again as a
panel opens or closes, and while it is open the fit and every framing (`0`,
`z`, a module's digit, a line or an opt-out chosen) place the map in the part
of the view right of it. A line of the changes chooses its card, or frames its
module's lane; an opt-out frames its module; the changes' *Would fail check*
counts the deviations and opens the Check panel, which lists them. Coverage
tags each module's lane, and the Platform lane with its parts' files, at the
fence with its files and opt-outs, a tag that would meet one before it moved
away from the fence, down in bands and outward in rings, by whole steps of its
height until it meets none. No request names a ref. The commit compared with
is `--against`'s (refused at the start in one line, exit 2, if it begins `-`,
holds a space or a control character, or names no commit), else the main
branch: the branch
origin's `HEAD` names, else `init.defaultBranch`, else `main`, else `master`,
the first that is a local branch; a repository holding none says so in the
panel. Each read resolves it to a commit id by one
`git rev-parse --verify --end-of-options <ref>^{commit}`, and only that id
goes further. **Mapping that commit runs its `psytogen.ts` and declaration
files as code**, as `diff` does: the server runs
`psytogen diff <commit> <commit> --format json --out <file>` in a child process
with the view's mapping options, never in its own, in a directory of its own
under the system's temporary directory, removed when it ends, so a file the
declaration writes by a relative path never lands in the tree and what it
prints is never read as the map; the child's heap is held to 2048 MB, its
answer to 64 MiB and its time to a minute (`COMMIT_MS`), then `SIGTERM` and
five seconds later `SIGKILL`; what a stopped child left is removed by `diff`'s
rule for a run whose process is gone, so no `psytogen-diff-*` worktree is left,
and the server's stop stops a child still running. One child runs at a time,
a commit's or a worktree's, reads of one share it, and the two latest maps are
kept, commits and worktrees together; a
failure is kept with its commit and said in the panel in one line, the root
written `.` and any other absolute path `…`, never as a failed read. A server
killed outright (`SIGKILL`) leaves a running child to its own end. Start
`psytogen view` only where you would run `psytogen diff` against that branch:
never on a repository whose main branch you do not trust, outside a sandbox.
Coverage reads nothing else; its comparison with the main branch is the same
child's map.

The Check panel (`c`, or the top bar's Check, one at a time with the others)
lists every deviation in `check`'s words and order (`describeDeviation`), as
many as Check counts, each placed, once a mapping in the server, on what the
map draws (`deviationsOn`): the card its name gives (a surface, a flow, a
table, a gateway, a page, a template, a port, a read model, a provider's or
wiring part's purpose), else the one card whose file it names, else the card or
lane of the module covering that file or the group of the client covering it,
where it draws a page.
The card is edged red over a red hatch with a `!` before it, where no change
marks it, and its panel says the deviation in red; a lane's or a client's title
takes the `!`, a client's edge red; both arrangements draw the marks; a card
selected keeps its red edge beside the selection's reticle. Chosen, a deviation
selects its card or frames its lane or client, its row saying which lane or
client when it is not a card. One with no place (the declaration, a file no
module or client covers, unmanaged code) is listed off, saying why in a few
words, and still counted. The panel is drawn once a mapping, not as the map
moves. A tree `check` passes draws
no mark, and the key bar names `c` only where Check counts a deviation; `c`
says so in the status line.

Watching (`w`, and the top bar's Watching, on every screen): the worktrees `git
worktree list --porcelain -z` gives from the root, read by the `worktrees`
read, each named by its directory's last name, its branch (or *detached*) and
its head's short id, the one `psytogen view` runs in marked, a locked one said
locked, one whose directory is gone listed and never chosen, a bare entry left
out; and the database the `DATABASE_URL` of its own `.env` names, at the root's
place inside it, by host, port and database name alone, *shared with* the
others naming the same three, *no database in its own .env* for none. The
`.env` is read as [trace](trace.md) reads the project's, only when it is a
regular file (a link followed), opened without waiting, so a pipe or a device
in its place is passed over; no connection is made, and the URL's user,
password and query never leave the server. Every text read from a worktree has
its control and direction characters drawn `�`, and no answer but `root`'s
holds an absolute path. The arrows, `j` and `k` choose a row and `enter` or a
click watches it: the address
gains `?worktree=<id>`, an opaque id, and every read of the map (`map`,
`flows`, `flow`, `changes`, `coverage`, `check`) takes it, the links keeping it;
the one `psytogen view` runs in drops it. Such a read whose parts are not its
form, or whose query holds two `worktree=` or one that is not sixteen
hexadecimal digits, is 404 before any worktree is listed or mapped; then it
lists the worktrees again and matches the id whole, an id not listed or a gone
worktree 404. A read that takes no worktree reads no `worktree=`, as no read
reads the rest of a query, and no request names a path or a ref. A worktree
other than the one `psytogen view` runs in is mapped as a commit is, **its
`psytogen.ts` run as code**: `psytogen diff :worktree :worktree <its root>
--format json --out <file>` in the same child, under the same bounds and one at
a time, writing nothing into any worktree and making none; its map is kept with
the commits' and followed by a watch of its own until it leaves them, a change
re-mapping it; one that does not map is a read state (`Reading`), failed in one
line naming the worktree, the root written `.` and any other absolute path `…`,
said where the map would be, never a failed read. The changes then compare that
worktree with the main branch. Start `psytogen view` only where every worktree
is one you would run `psytogen diff` in.

Flows (`g f`, `/<project>/flows/<name>`): the flows the map reads, from the
manifest, listed with their module, version (a kind says so), steps, its waits
by name, the flows each starts and whether it continues into a next segment,
then, where the database answers, its open instances, every open state of it
on the first page of `flowCounts` added (`openOf`), `0` where a short page
does not name it, `–` past a full page or where none is read; the arrows, `j`
and `k`, a digit or a click select one, the address keeping it. The top bar
says how many flows and how many of their instances are open, the list's
counts added (`openOfFlows`), a `+` where one is past its ceiling or `–`, from
the screen's own reads, one `flows`, `database` and `flowCounts` a tick, then
the database and Live; the side's
first section the flow's open instances, running, waiting and failing · held,
red where either counts one, open and retrying where any is (`flowSideOf`), and
`⏎ its instances`, as `enter` opens Instances at the flow. Its diagram is drawn
from its steps in the theme's properties, at one size, a wide one scrolled: a
step's box with what it calls, an ask with its turns and tools, a wait, a timer
and a guard dashed, a branch's diamond with its `yes` below and its `no` to the
right, a loop's edge back over its steps, each answer (by the keys of the
object it answers, else as written) and refusal where it ends, the steps the
gate and a retry stand over framed, and a step that
continues joined back to the start, each edge ending in an arrowhead; with a
`retry` wait, held below, its edge saying what holds the flow (a step out of
attempts where a step or an ask is drawn; a body's mistake, other code or five
failed runs in any): when one step or ask alone can hold, the gate never, the
held edge leaves it and the retry's arrowhead lands on it, which runs again with
its attempts afresh (the body replayed from its top, the steps done answered
from the journal), else both meet the frame's corner under no step, the retry
saying the step that held runs again, or with no step that it goes on where it
stopped; and below it `ended`, by [end](end.md) or `endFlow` in code, which end
a flow held or not, its state then `ended`, the edge and the legend saying so;
beside it the legend of what is drawn, the waits with who answers each, what it
takes, each field with its schema, cut at three lines, the whole on hover, the
flows it starts and its limits. An agent type is its one ask, closing into its
next segment; its `request` wait answered by anyone its tool's rule names,
its `renew` wait by the end of a person's streams, for an always-on agent,
saying the most people a request notifies, and its Offers each drawn as Agents'
Offered draws it, with no configuration, an unmarked tool saying to whom a call
its rule refuses may
be asked for (`a call its rule refuses may be asked for: a request to
<who>`). `enter` on a
flow's card on the map opens its diagram, and on Flows opens Instances at the
flow chosen; `esc`, `g m` or Map's link returns with the view and the selection
kept.

Where the map holds the engine's `facts` table (`hasJournal`), `view` reads the
running system from the database [trace](trace.md) reads, found when it starts:
`--database`, else `DATABASE_URL` in the shell, else in the root's `.env`
(`journalUrl`). It opens the engine's store on it once, two connections, every
transaction read-only (`default_transaction_read_only`, set through the URL's
`options`), and closes it when it stops. Under `/api/<project>/`:
`flowCounts?after=`, `statePage?state=&reason=&flow=&before=&limit=`,
`comingUp?before=&limit=`, `latestFacts?before=&limit=`,
`endedPage?state=&flow=&before=&limit=`, `endedCount?flow=`,
`heldCounts?flow=` and `dueCounts`,
each the engine's read of that name, `flowCounts` every flow's rows of each
open state, then a page of the flows holding a row after `after`, the last
flow of the page before, each its open rows by state and its ended rows, each
counted to 1,000 (`FLOW_COUNT_MOST`), `next` the page's last flow when it holds
50 (`FLOWS_A_PAGE`), `null` on a short page, every flow's ended rows not sent
(`endedCount` counts them), `endedPage` of one ended state
(`completed`, `failed`, `ended`, `closed`) or of all, `endedCount` of each ended
state in one answer keyed by the state, each of one flow when `flow` names it (a
flow no row holds counted 0, its page empty) or of every flow, `statePage`'s
`reason` the held rows whose hold records it, `heldCounts` the held rows of each
reason and in `none` those whose hold records none, each to the engine's
ceiling, 1,000 (`HELD_COUNT_MOST`), of one flow or of every flow, `dueCounts`,
taking no
query, of the ruler Coming up draws in one answer, cut where the page's ruler
is (`dueBounds`, one statement both read) at the instant it is asked, `at`: the
rows due before it (`overdue`),
in each of its 48 bins, equal in log time from then to a day (`bins`), and
from a day on (`later`), 50 spans, a row at a bound in the span it opens,
and the first row due in each span Coming up labels (`LABELLED_SPANS`: from a
minute, five, a quarter hour, an hour and four hours to the next, the last to
a day) from `at` (`firsts`), each `comingUp` of one row after a cursor at the
span's start, kept where it is due before the span's end,
each answering `Answered`:
the counts, `flowCounts`' and `endedCount`'s each to the engine's ceiling,
1,000 and 10,000
(`ENDED_COUNT_MOST`, never the caller's), `dueCounts`' each to 100, the
engine's ceiling, 5,000 (`DUE_COUNT_MOST`), over its 50 spans, which no caller
can widen, or `{ rows, next }`, each row of
`statePage`, `comingUp` and `endedPage` the engine's with `stepAt`, the step
the engine says it is at, and a held one's `holdReason`, the engine's
`holdReasonOf`, each fact of `latestFacts` with `state`, the state of its
instance's row (the store's `rows`, one read of the page's ids) where the fact
is that instance's newest, its `head`, else `null`, `next` the page's last
row as the next page's `before` takes it, `null` on a short page, `endedPage`'s
the row's id and its lifecycle whole, read back as data and rebuilt, never
evaluated; or one line, `the code states no journal`, where a database is looked
for, or `cannot read the journal: <line>`, the words every command that reads it
says ([versions](versions.md)), the URL, its password and the user Postgres
names taken out. A key a read does not take or
takes twice, a `limit` not a whole number from 1 to 50 (50 when absent), a
`state` not open for `statePage` (the ended rows are `endedPage`'s) or not
ended for `endedPage`, a `reason` not a word of `HOLD_REASONS` or given with a
`state` other than `held`, an empty `flow` or `after` or a `before` not the
read's own `next`
is refused 400 in one line, before any read.
`instance?id=&before=&limit=` answers one instance, `null` for an id with no
row: its row as `statePage` sends one, `agent` the party it runs at when it is
an agent's (`agentAt`), its journal's facts in `seq` order, at most `limit`
(50) up to the row's `head`, or below `before`, so the row and the page are of
one moment, `next` the `before` of the page below (`null` at the first fact),
the page's `spans` as the engine's `traceOf` draws a journal, the one
[trace](trace.md) draws each journal by, given the page and its first fact, and
its thread's newest ten segments (`SEGMENTS_MOST`), each its id, number, state
and hold's word: a row, two ranges of the journal's index, the thread's open
segment and its segments' rows, whatever the journal holds. Beside them,
`inbox`, its inbox's newest messages up to the row's `inbox`, at most `limit`,
newest first, one range of the inbox's index; `wrote`, the parties whose
inboxes the page's `step_completed` facts name in `entities` (`stepEntities`,
`recipientIn`), at most ten (`WROTE_MOST`); and `delivery`, for an outside
party's delivery and for each outside party in `wrote`, where it stands as the
engine's `outboxOf` answers it, its open segment and the first message it has
yet to deliver, that message's state (`waiting`, `sending`, `held`) and the
message itself, else `null`: at most four indexed reads an outside party. An
`id` absent, empty or given twice, or a `before` not a `seq` of at least 2, is
refused 400.
Each fact and message `latestFacts`, `instance`, `familyFacts`, `actsOn` and
`inbox` send carries, where an erasure took text of it, `erased`, the engine's
`erasureOf` of it whole, `{ at, person?, by?, words }`, who by the
`person_erased` of its stream, read by the index of its kind only where a page
holds one ([the store](../topics/the-store.md)); the page draws `words` and
takes no empty value for an erasure. `instance` answers `erased` of the
instance too, the last erasure of its journal or of a message its inbox holds
that it has not taken, the rule [migrate](migrate.md) refuses it by, else
`null`: asked of the store in one query, no fact sent for it, and only where one
of the two holds a `person_erased`.
`children?id=&before=` answers an instance's children and what it cost, `null`
for an id with no row: `count`, its children counted to 10,000
(`CHILD_COUNT_MOST`) by the engine's `childCount`, a child a thread a step of it
started, read by its current segment, one level, and those completed among
them; `alone`, what its steps cost, the engine's `costOfSteps` of its visible
`step_completed`, `answer_misfit` and `answer_lost` facts as `completedSteps`
reads them to 1,000 (`STEPS_MOST`):
the calls, those unpriced, the credits, each as last corrected, the tokens in
and out, and each model's; `withChildren`, the same of it and every segment of
each child on the first page; `done`, the names of the steps it completed, those
a snapshot its journal opens with carries among them; and `rows`, a page of
its children newest first after `before` (`childPage`, 50), each its row as
`statePage` sends one with `cost`, what every segment of its thread cost,
`next` the page's last child as the next page's `before` takes it, `null` on a
short page. A figure read with `more`, a count past its ceiling, steps past
theirs or children past the first page, is at least what it says. Each limit
is the server's: an `id` absent, empty or given twice, a `before` not the page
before's `next` whole, or any other key, `limit` among them, is refused 400.
`familyFacts?id=&before=&limit=` and `actsOn?id=&before=&limit=` are the
engine's reads of those names: the first an instance's facts with those of
each segment of each flow its steps started, one level, the second the acts
performed on it from outside (`isAct`), each fact raw, at most `limit` (50),
newest first, after `before`, `next` the page's last fact as `latestFacts`
takes it, `{ entityId, seq }`, `null` on a short page; a family the engine
refuses, past 1,000 journals (`FamilyTooLarge`), answers `{ tooLarge: 1000 }`
and no fact. An `id` absent, empty or twice, a `limit` not from 1 to 50, a
`before` not the page before's `next` whole, or any other key is refused 400.
`history?id=` answers what adding the instance as an eval's case copies, as
`psytogen history` would write it, `null` where no `flow_started` is its own:
its `head`, the highest `seq` of its own facts, its own `facts`, the other
`entities` its steps name, the `bytes` of `historyText` and `words`, a
person's by sender (`wordsIn`: each `wait_ended` that took a signal from a
`user:` party, a `message` where it took `message`, else an `answer`). It
reads at most 10,000 facts (`HISTORY_MOST`, the reads' largest count), its
own and its entities' together, each entity's highest `seq` read before it
is loaded (`recordHistoryWithin`), and past them answers in one line that
`psytogen history` writes it whole, loading nothing more; an `id` absent,
empty or twice, or any other key, is refused 400. A history holding a fact an
erasure took text from is refused in one line, in the words its eval refuses it
in ([eval](eval.md)), so the case act refuses it too.
`inbox?party=&before=&limit=` answers a party's inbox (`user:<id>`,
`agent:<id>`, `flow:<id>` or `outside:<Module>.<gateway>/<destination>`, the
party as `recipientOf` reads it): its highest `seq`, its messages at most
`limit` (50) up to it, or below `before`, newest first, `next` the `before` of
the page below, and an outside party's `delivery` as above: two ranges of the
inbox's index, then the delivery's reads, whatever the inbox holds. With no
`party`, it answers every party's newest messages as `{ rows, next }`: the
engine's `latestOfKind` of `message_received`, at most `limit` (50), after
`before`, the page before's `next` whole, one statement on `facts_feed` and no
read a message. Each message, either way, is sent with `party`, the party whose
inbox it is on as the engine's `addressedTo` names it (a plain flow's
`flow:<id>` among them, `null` for an inbox no party id names), and `signal`,
whether its `isSignal` reads it a signal to a wait rather than a message, both
from the fact alone. A `party` empty, twice or no party with an inbox of its
own, a `before` not a `seq` of at least 2 with a party or not the page before's
`next` without one, or any other key, is refused 400.
`database`, which takes no query, says `no journal`, `none found`,
`not answering` or `answering`, by host, port and name alone, `live` once the
store's wakes are heard; the top bar's Database and Live read it. Each wake of
the store, and its listener's `LISTENING`, tells each open page `journal` on its
one events stream, at most once a `SWEEP_INTERVAL`, two seconds; nothing
polls. A watched worktree's own database is not read: the running reads refuse
`worktree=`.

Instances (`g i`, `/<project>/instances`) draws those reads. Each state is
drawn by one mark, held in one table on the page: `○` open, `▷` running and
retrying, `◇` waiting, `▲` in red failing, held and failed, `●` in blue
completed and `○` ended and closed. A strip counts the instances by state in the
engine's words and order, `0` every open state (*not over*), `1`–`6` `open`,
`running`, `retrying`, `waiting`, `failing` and `held`, and `7` *over*, every
state that is over, its count the four below it added, with a `+` when any of
them has one, the open states' from `flowCounts`' every flow's (`1,000+` past
its ceiling); beneath it a line, `over:` `●` completed, `▲` failed, `○` ended,
by [end](end.md) or `endFlow`, and `○` closed, each as `endedCount` gives it
(`10,000+` past its ceiling) and each a choice by a click, or by `7` again,
which turns from every one over to completed, failed, ended, closed and back,
failed in red and chosen by `x` too; beneath that `held:`, each reason holding a
held row (`heldCounts`, every flow's, `1,000+` past its ceiling) as `▲` in red,
its count and its word, a choice by a click or by `6` again, which turns from
every held row to each of `HOLD_REASONS` and back, the reason chosen drawn
though it holds none, then `no reason <n>`, low,
the rows whose hold records no reason, no choice, `statePage` taking none;
`held: none` where no row is held; the state chosen narrows the table, a
reason to the held rows of it
(`statePage`'s `reason`), the head saying `held · <reason>` and counting them
by `heldCounts`, of the flow chosen where one is. The table is a
page of `statePage`, held, then failing, then by when each is due, or for a
choice of those over a page of `endedPage`, newest first by when each was; each
row its state's mark, its id (its segment when past the first), flow, state,
where it stands, who started it, how long since, its journal's and inbox's
highest `seq`, and when it is due, or, headed `over`, how long since it was
(its row keeps no error, result or next segment of its end: the pane below and
the Instance screen read them, and say an erasure's words where one took text
of it), every fact the row's own, and where it stands:
why a held one is held, a word of `HOLD_REASONS`, as the pane's state says it
too, the step it is at as the row says it, never read again on the page, then
its lifecycle's wait open, attempt and failures since it last moved, a low `–`
for one over with none. `↓` past the last row reads the next page and `↑` above
the first the one before. The flows (`f`, then `↑` `↓`) are
every flow holding an instance, one whose instances have all ended among them,
a page of `flowCounts` at a time in its order, each its version, its steps,
asks and timers in order and its waits as the map reads them (nothing for a
flow the map does not hold), its open instances by mark and `●` its ended
ones, each as `flowCounts` counts them (`1,000+` past its ceiling), and a bar
of their shares; above them every flow's row, its marks the strip's open counts
and its `●` the strip's ended count, saying how many flows the pages walked
hold (`+` while a next page is) and how many instances, the open and the ended
together. `↓` past the last flow reads the next page after it and chooses its
first flow, every flow where it holds none, `↑` above every flow's row the
page before and its last flow, the head saying the page and a note the next.
A tick reads `flowCounts`, `endedCount` and `heldCounts` once each, and the
second once more for the flow chosen while one ended state is chosen, the
third while one reason is, whatever the flows. The table's
head counts its rows of the state chosen, as the strip does; a flow
chosen narrows the table, open or ended, the head naming it and counting its
rows, the open and every ended state by its row on the rail, the figure its
`●` draws, and one ended state by its `endedCount`, while the strip, saying
so, counts every flow.
Coming up draws a ruler in log time from now to a day on the server's clock,
the screen's clock set by `dueCounts`' `at`; of a page of `comingUp`, fifty,
and `firsts`, the next seven rows not yet due and the first in each later span
as the read cut them are marked (one rule, `dueLineOf`, its words
`LABELLED_WORDS`), each labelled with what is due (a retry, a timer, a
deadline, a wait woken before its deadline or a run), its id without its
module, cut to the pane, and how long until it, its mark red where the row
needs a person and lit for the row selected; the rows already due are counted,
not labelled, one lit mark at now; marks, leaders and labels glide toward now
between the page's clock's ticks, a label newly marked shown once its
neighbours have moved, and under reduced motion step with it. `c` gives
Coming up the keys and back: `↑` `↓` walk its labels, the one walked
underlined, and `enter` opens its instance, as a click on a label does.
Beside the ruler a bar for each bin holding a row, from `dueCounts` alone,
each span's count in the bin its middle falls in as the clock runs, those due
by now in the first, its width by its count against the most of any bar, a
count at its limit marked `+`; the line beneath says how many are due now
where any are, how many more fall within the day and how many later, as
`dueCounts` counted them, `+` past a limit, on two lines where one would be
squeezed past seven tenths. Latest is `latestFacts`' newest
twenty, each
its time, its kind in words, id and `seq`, an id too long for its line cut
before the key after its last `:`, then under the kind its step and what it
says in words, cut to a line: one table on the page (`kindWords`) names each
kind the engine writes (`step started`, `waiting`), an end from outside `ended`
where the body's own is `failed`, one the engine does not write as it is
written; one rule (`factStep`) gives a fact's step, a wait's `wait <name>`; and
one statement (`factWords`) words each kind from its payload alone, never its
JSON and never its step, a deadline to come counted down; a fact with neither
step nor words has no second line. A fact its instance's newest is marked by
that row's state, the server's `state`; an older fact, whose state its row no
longer holds, and a fact of no instance have a low `·`, and none is marked by
its kind alone, which would be a second reading
of the lifecycle. The pane below
the table is the selected row: its mark and id, its state, flow, segment and
step, its flow's chain as the map names it with the step the row says it is at
(`isStepOf`, as the Instance screen's diagram matches it), or the wait it holds
open, marked by the row's mark, what it holds as labelled
pairs, for one over when it was, labelled `over`, in place of its chain and
due, after its state and flow what its end fact says (`factWords`: a failure's
error, a result, the segment it continues as), read by `instance` of that fact
alone (`before` its `seq` plus one, `limit` 1), cut at three lines, and the
acts the server says it offers as buttons, none for an ended row.
`m` turns
Latest to messages and back: with no party named, `inbox`'s every party's newest
twenty; `/` names a party in a line, `enter` taking it and an empty line every
party's again; a party named, its newest twenty, under the party its inbox's
highest `seq` and, for an outside party, where its delivery stands, the message
it waits at marked with
its state. Each message is two lines: its time, its sender and its party, each
a link to that party's own and the sender cut first, then its name, a signal's
marked `SIGNAL` as a label is drawn, and its number. On each
`journal` the screen reads again what it shows, keeping the row
selected by its id, or the row now in its place when it left; `space` holds it
still until pressed again, which reads it all again. `y` copies the selected
id; `enter`, or a double click, opens the row on the Instance screen,
whatever holds focus but a text field or a dialog (a filter or a row a click
left it on among them), and Instances keeps what it showed and selected until
it is shown again. `tab` gives the keys to the list from the flows, Coming up
or a filter, the list bracketed while it holds them; on Instances the
browser's Tab is the screen's but in a text field or a dialog, and `shift+tab`
stays the browser's, reaching every control back. With no
journal, no database found or one not answering, the screen says which in the
top bar's words, with its line, and draws no pane.

The Instance screen (`/<project>/instances/<id>`, not in the navbar) draws
`instance`, Instances marked and the top bar's Instance and Head saying its
id and head: the id with its state's mark, *always on* with its agent; its state
and why it is held, in the words of Instances' selected row, its flow and the
version it started at, its segment of its thread and who started it, with the
error its hold fact names when that fact is on the page; then what that row
holds beside its state, its children counted and those completed, what it cost
alone and with its children (credits to four places below one, `+` where a
figure is at least what it says), and the acts it offers. Below, one pane holds
two tabs, Timeline, shown first, and Diagram, each a button of one tablist led
by `t`'s badge, as the Map's Bands and Rings are led by `b`'s, the pane's words
beside them cut short before either; `t` turns
from one to the other, and the tab chosen is kept while the page moves from
instance to instance. Under Timeline, the pane is as tall as its lanes while
Facts keeps at least eight rows, lanes past that scrolling within it, its ruler
kept in view and *↓ more below* at its foot while one is hidden. Diagram is its
flow's diagram as Flows draws it from the map, drawn whole within its pane,
with its legend's entries, the step the row says it is at, or the wait it holds
open, outlined bright, solid and bold, a pointer above it breathing (still
under reduced motion) and `here` beside it, washed and pointed red where it is
held or failing (`placeOn`, by the name the card
marks, `nodesAt` the one match of a place to its nodes, `isStepOf` a step's:
its own name, each `*` the map reads for a key any text, and an
ask's turns `<name>-<turn>` and its tools' runs `<name>/<tool>` or
`<name>-<turn>/<tool>`, so an ask's or an each's step is marked, as done
is), the legend's *this instance is here* only where a node is marked, and
where none is, the diagram's first line `here now: step <name>,
which the map does not draw` or that the engine names none; the step or wait
of the fact chosen in Facts (`factPlace`: a step's facts their `step`, a wait's
their `name`, none for any other) bracketed, following `↑` `↓` `]` `[`, the
legend's *the fact chosen* only while one is; each step the instance completed
(`children`'s `done`) drawn done and every other step not reached, none not
reached while the steps read were not all of them, and the legend's *done in
this run*, or *segment* for a conversation, and *not reached* where it shades;
an ended instance marks none and the pane's
head says it is over, a place not on the map is said, and a flow not on the
map is said, with the place. Timeline draws the page's spans to scale up to 4 s
between moments (`GAP`), a longer gap drawn short on a log of its length and,
past twice `GAP`, broken with its length on the ruler (`scaleOf`), the pane's
head saying `to scale to 4s, a longer gap broken`, first fact to last, on to now
while it has not ended, its first moment inset from the lane's edge so the first
box and its label are whole: a ruler with a tick for each moment, the journal's
lane with each step a box and each wait a dashed box, named inside, a row of its
own where it overlaps another, each row as tall as the lines under its boxes, a
step cut at each attempt its trace records, a failed attempt red, one begun
before the page cut at its left, one open running to the right with a wait's
deadline under it, a square for each fact, the fact chosen's square and the
box of its step or wait marked (`barOf`, the last of its `factPlace` begun at
or before it), the head's line and tag, and the
inbox's lane with each message of `inbox` in that time as its name and sender,
a dotted line
to the fact that names it as the signal that ended a wait; under an ask's step
its model and credits, a bar of its tokens in and out, and its tokens, from its
span, two lines its row grows by; then a lane for each of its newest three
children (`CHILD_LANES`), whichever page Related lists, its own trace as
`instance` reads it drawn on the instance's time, the pane's head saying how
many more,
and `c` hiding or showing them and their facts in Facts; `+` `-` zoom it
and `0` draws it whole. Facts lists a page of its facts, oldest first: where it
has children and `c` shows them, a page of `familyFacts`, its head `<n> facts ·
with children`, the timeline keeping its own journal's newest page while Facts
pages the family, else of its own journal, `· this instance`, its head naming `c
children` where it has any; each its `seq`, where (`journal`, or a child's id
cut to its key, the row dim), time since the instance started, time, kind,
step and what it says, in Latest's words, on
one line, the fact its hold or end names marked as Instances marks its row and
each fact the trace marks a failure, by an event carrying an error, red; a
family the engine refuses lists its own page, the head saying `this instance
alone` and a line under it `With its children's segments it is more than 1,000
journals: each child's facts are on its own screen, r Related.`; an erased
fact, in Facts, Fact, Inbox, Acts and Instances' Latest, says its erasure's
words after what is left, dim and never red, and the header the instance's; Fact
the fact chosen whole, headed where it is, under its kind its step and what it
says (`factSays`), a wait's
name, deadline and end as its span has it, then its payload. `↑` `↓` choose a
fact, above the page's first reading the page before by the page's cursor and
below its last the page after; `]` `[` the next step or wait of its own on the
page or the last; `enter` on a child's fact opens it on this screen; `.` the
head; `t` the timeline or the diagram; `u` the parent; `f`
its flow on Flows; `1`–`9` a segment of its thread, newest first, listed above
the side's panes when it has more than one; `y` copies the id; `space` pauses;
`C` adds it as a case of an eval of its flow, asking first (Acts), the key
bar showing `C case…` only where the row offers it;
`esc` returns to Instances as it was. On each `journal` the page is read again,
the fact chosen kept by its `seq`. A delivery's header says where it stands and,
on one line cut to the pane, the body of the message it waits at. Cost, beside
Fact, says what it cost alone and with its children, credits and tokens in and
out, each model's asks and credits, and the calls unpriced. `r` turns to
Related, its parent, `wrote` and the page of its children, each its mark, id,
state and cost on one line, the id cut first, the line chosen kept in view: the
arrows choose a party or a child, below the last child
reading the page after and above the first the page before, `enter` or a click
opening Instances at a party's messages or a child on this screen. `i` turns to
Inbox, listing `inbox`: the arrows
or a click show a message whole in Fact. Acts, under Related where `actsOn`
answers an act or `a` turned to it, lists `actsOn`, each act its `seq`, time,
`resumed` or, low, `ended` where it is the end the row's lifecycle names (the
page reads no act's kind), `by` the party its fact records or `nobody
recorded` where it records none, and an end's reason; `a` turns to it, saying
`No act` where none was, the arrows or a click show an act whole in Fact,
below the last reading the page after by its cursor and above the first the
page before.
`i`, `r` or `a` again, `]`, `[`, `.` or a
click on the facts returns to them, the pane the arrows move in bracketed.

Users (`g u`, `/<project>/users`) lists the project's users, 50 a page,
newest joined first, through the read `users`, `GET
/api/<project>/users[?before=<next>]`, which reads no table itself: it runs
the project's own command `auth.users` (`psytogen add provisioning` writes it)
by its command runner, `node <root>/backend/src/wiring/command-runner/main.ts
auth.users [--as <id>] <page>`, no shell, in `view`'s own environment but
for `DATABASE_URL`, the reads' database with every transaction read-only (a
URL that cannot be parsed so runs nothing), `--as` the id of `--by
user:<id>` and nothing else, so the project's rule (an admin alone) decides
what is listed, and with no `--by` nobody, whom it refuses: the authority is
the database `view` already holds and the person `--by` already names, and
the page keeps nothing. The page is `{ before, limit: 50 }`, `before` the
`next` the page before answered, 1 to 2,676 characters with no control
character, any other query 400 with nothing run; a page asked again while
it runs is answered by that run; the run is stopped past 30 s or 1 MiB
written; each row keeps `id`, `role` and `joined` and every other key is
dropped, an answer whose id or `next` is no such cursor or whose `joined`
is no instant being no page; a refusal is its last line, the URL's password
never shown; the read answers `the project offers no auth.users` while the
map holds no such command. The screen draws each row's id, role and the day
it joined; the chosen user's pane `user:<id>`, their role, join and how many
messages their inbox holds (the `inbox` read); `j`/`k` past the page's last
or above its first read the page after or before, as `‹ newer` and `older ›`
do; `m` opens their messages on Instances' Latest, `y` copies their party
id. The top bar says whom the read ran as (`Read as`). It never acts on a
user. Not on a written page.

Agents (`g a`, `/<project>/agents`) lists the project's agents, 50 a page,
by id, through the read `agents`, `GET /api/<project>/agents[?before=<next>]`,
the same door as `users` and its every guard (one form, `ProjectRead`, in
`view-project.ts`), running the project's own `agent.list` (`psytogen add
agent` writes it), so the agents' rule decides what is listed; each row keeps
`id`, `standing` (`standingOf`'s word), `model`, `role`, `tools`,
`delegates`, `callers`, `by` and `seq`, every other key dropped (a persona or
responsibilities never reaches the page), a standing that is not
`standingOf`'s, a `seq` below 1, an id whose `agent:<id>` passes 2,676
characters, a word with a control character or more rows than 50 being no
page. Beside it the journal's `flowsAt`, `GET
/api/<project>/flowsAt?parties=<JSON array>`, 1 to 50 distinct party ids of
at most 2,676 characters each: each thread at its id, its open segment's row
(`current`, then one `rows`), `null` where no flow was started there. The
screen draws Agent types (each agent type the map draws, its version, for whom
it acts and how many tools it is offered); each row's flow mark, id, its flow's
agent type, acts for, role, standing, its flow's state and inbox, a row washed
red when its flow is held, a `retired` one low; the chosen
agent's pane `agent:<id>`, standing, agent type, role, why its flow is held, its
model, callers and delegates, who configured it at which `seq`, its flow's
segment, head and inbox and that segment's spend (`children`); Offered, its
agent type's tools, each its name, `asks` where marked `approval: true` and its
configuration names it, and on its right what its service admits (the
map's words, cut with the whole in its title); under it whether its
configuration names it, by the name the agent knows it by (a service's own),
and for one marked, to whom each call's request goes, the map's `approvers`
(`a request to <who>`), the agent type's `access` saying the most people a
request notifies; and its inbox (the
`inbox` read). `enter` opens its flow on the Instance screen, `m` its
messages, `y` copies its party id;
`j`/`k` past the page's last or above its first read the page after or
before. It never acts on an agent. Not on a written page.

Evals (`g e`, `/<project>/evals/<Module>.<eval>`) reads, under
`/api/<project>/`: `evals`, which takes no query, each eval the manifest
declares, in its modules' order, its flow, its points, changes and `pass` as the
check reads them from its file (`sightEvals`) with `pointsText`'s and
`passText`'s words, its committed result as the check reads it (`null` for none,
`unreadable` for one not of its form), the result's file and `resultSeen`, its
content as read (`contentSeen`: its sha-256, `none` for no file, `unreadable`
for a link out of the root), `commit`, that file's last commit as git reads
it from the root (`git log -1` and `git status` of the file, each run apart
from the server's loop, no hook run, no optional lock taken, the path a
literal one, never a pattern): its short `id`, its time `at`, `changed` where
the tree's file differs from it and `shallow` where a shallow clone's history
ends at it, the file's last commit it or an earlier one; `null` where git
holds none (a file never committed, a path out of the root), `no repository`
where the root is in none; and how many run files it has under the root's
`.psytogen/evals/`, its `directory`, its `cases` as `listedCells` heads them,
each its name, whether it holds an outcome and its history's id, facts, bytes,
last fact and state (the row its facts make, `rowOf`), its `cells` as
`evalCells` lists them from its cases' files, `left`, each case's point it never
reaches, and `cuts`, where each
recorded case is cut at each point it reaches (`resolvePoint`), none with its
points or changes unread, `refused`
the line refusing that listing or `null`, and `unaccepted`, whether `check`'s
`report.unaccepted` lists it, beside `caseName`, the pattern of a case's name
and its words, the server's, which the case act holds a name to, and
`outcome`, an outcome's rule (`OUTCOME_RULE`): its most bytes, 4,096
(`TEXT_MOST`), the pattern of the characters it refuses, of the `u` flag, and
its words, the server's, which the case act holds an outcome to;
`eval?name=&case=&after=&limit=&run=`, the eval named as `psytogen eval` takes
it, `<Module>.<eval>`, with a case's recorded
history (`case`, `recorded` when not given), `cases/<case>.history.json` beside
its result (`evalDirectory`, `caseFile`), with its `outcome`'s words to 4,096
bytes (`TEXT_MOST`), trimmed, `cut` where they hold more, `null` for none: a
file of at most 8,192 bytes read whole, a larger one only to its first 4,099,
its words those after the whitespace there, and `cut` though all past them
were whitespace; read by `historyAt`
as the eval reads it: the case, its id, how many facts of the flow's own it
holds and how
many of the entities its steps read, and the flow's own facts on the page, the
first `limit` (50) `seq`s after `after`, `next` the last of a full page; with
`run`, a run's file as `evalRuns` names it, read by `readEvalRun`, `replayed`:
the facts that run replayed on the page's `seq`s, each its `seq`, `kind`,
`payload` and `recordedAt` alone, with how many it keeps and the last one's
`seq`, its `person` and its `answers` on the page's `seq`s, as its file keeps
them ([eval](eval.md)), with `answered`: how many the recording gave, how many
the person gave and the `seq` of the person's `first` (`null` for none);
`kept: false` for a run with no result, `unreadable` for one not read, a file
of a form before its answers among them; the page's `seq`s are the history's
facts' and the run's, so one cursor pages all three; and
`evalRuns?name=&before=&limit=`, its runs as `readEvalRuns` reads them, newest
first by their files' names (a later run of a cell begun in the same millisecond
first), at most `limit` (50) after the file `before` names, present or not, only
those files read, `next` the last one's file, each with its file, `seen` (its
content as read), case, start, state and, ended, its end, time taken and
`error`, never its process or host, and a completed run its `result` with
`agrees`, the answer of `agreement`, the comparison `psytogen eval` makes,
against the committed result as the eval reads it, and where it differs the line
the command prints. The files are found from the name alone: the server resolves
a declared eval to its module's path, its result, its history and its runs'
directory, and never reads a path a request names; a result or history a link
leads out of the root is read `unreadable`, a history holding an erased fact
`{ refused }`, why the eval refuses it, which the screen says once,
its cases' line or the history's place, and an eval's runs, and its history
with a `run`, are refused while its runs' directory or a `.json` in it is a link
or no plain file of its own (`strayIn`). A `name` absent, empty, twice or not of
that form (a path among them), a key not taken (`worktree=` among them: the
evals read are the root's), a `limit` not a whole number from 1 to 50, an
`after` not a `seq` or a `before` or `run` not a run file's name of that eval is
refused 400 in one line, before any file is read, and a `run` of another case
than `case` is refused 400 in one line; an eval not declared is `null`. Each
read reads the files again, `evalRuns` the run files of the page it sends, an
eval's `cells` once a mapping; nothing is written. `.psytogen/` re-maps nothing:
a run, an accept or a case from the page tells the page's events stream `evals`
and maps the project again, as a change to its files does, so the screen reads
again at once and again once mapped, its `unaccepted` and `cells` that
mapping's, with no watcher needed; a run from a shell is drawn at the next
re-map or reload.

The screen lists the evals, each with its committed passes (`k of n pass`,
`no accepted result`), its flow, its cases and how many hold an outcome,
points, changes and rule, its committed result's commit and age
(`committed <id> · <age>`, the age from `at` by `ageWords`,
`committed <id> or earlier · shallow clone` where `shallow`, `· changed since`
where `changed`, `result not committed` where `commit` is none, `result in no
repository`), and its runs here; the eval chosen heads the rest: its flow, a
link to its diagram on Flows, its cases by its points by its changes, Results'
committed column headed by the same words after `committed`.
Results draws each case's head, folded at open but an eval's only case
(`space` folds and unfolds it, kept while the screen is open): its
listed cells' committed passes or `no accepted result`, `OUTCOME` where it
holds one, `from a failure` where its history's
state is failed or held, its committed marks grouped by change and the points
it never reaches; a head chosen draws its case in Fact's place, its outcome's
words (4,096 bytes at most, the cut said), history, who recorded it (`from
<id> · by <party>` as the case names, `· nobody recorded`, or `recorded`'s `by
the eval's first run`), last fact and passes, each point it reaches pinned on
its history at its listed cut. Under an
unfolded head, its `cells`, the
committed result first and each run of the page beside it, newest first, each
its verdict and
score, the committed entry's reason or whether the run agrees with it, how many
facts differ and its credits; a run of another cell `—`, a run not ended its
state; under them the line refusing the cells, a run file not a run, by name, or
the runs' refusal. Below,
Recorded, the recorded history headed by its case and id, each other point's
cut, the cell chosen's cut
(`point <point>: replayed from here`) and its stop drawn between its facts, each
fact its `seq`, time after the first, kind, step, what it says (Latest's words)
and a
step's credits; beside it Replayed, row by row on the same `seq`s, the facts up
to the cut copied from Recorded, then those the run chosen replayed, timed from
its start, a fact the run's `differing` names marked `≠`, with the cut and where
its replay stopped; the committed result, which keeps no replayed facts, says
so in one line and lists its pairs,
each `seq`, the recorded kind and the replayed one; a run of another cell says
`this run did not run this cell`; a blue line where the run left the
recording, its first `differing`. Fact the fact chosen on both, what each says
there, who answered a signal the run took and the points declared there, and
This cell its result, `BY OUTCOME` where the outcome ruled, its person (a
committed entry's where it was accepted with one, else `the committed result
keeps none`) and what its four agents spent. `↑` `↓` choose an
eval, a cell or a fact, `←` `→` a run (left of the committed result, the list;
right of the last, the older runs), the cell and the fact chosen kept in view,
`enter` opens the eval and then the cell's case's history, `]` `[` step the
history, read again from its first page when another case or run is chosen,
`esc` backs out. The top bar counts the evals declared, those `unaccepted`
marks, as the Map's Check counts them, and the run files here, in place of
Coverage and the database. An eval with no accepted result and no run here
says what it runs and the command that runs it. `R` runs the cell chosen, or in
the history the point cutting at the fact chosen under the cell's change, `A`
accepts the run chosen and `S` stops the run the page started, each asking first
(Acts). Where no finished run is chosen, the committed column or a run not
ended, or no run is here, `A`, its key or its button, asks nothing and the head
says why in red until a dialog next opens, `nothing accepted: …`, naming the
key that chooses a run, or `R` where there is none; so does `R` with no cell
chosen, at a fact no point cuts at or while the page's run runs, and `S` with
none going.

Refused in one line, exit 2: a taken port
(`psytogen: view: port <n> on 127.0.0.1 is taken; name another with --port`), a
`--port` outside 1 to 65535, a project that does not map
(`psytogen: view: <its first line>`). Ctrl-C stops the server, exit 0; `SIGTERM`
143 and `SIGHUP` 129, each after the server is closed. One instance's journal
is [trace](trace.md)'s and [history](history.md)'s.

## Acts

Every act is in one table, `ACTS` of `packages/cli/src/view-acts.ts`: the body
it takes, its lane, and whose authority it acts with, an engineer's or a signed
in person's. Each is an engineer's today, whoever can open the database, and
its caller, `--by`, is handed to each call. Two acts of one lane exclude each
other, the second refused 409, nothing run; acts of two lanes run side by side,
fenced by the engine as two shells' are; a stop is in no lane:

| lane | acts |
|---|---|
| `instances` | `end`, `resume` |
| `evals` | `run`, `accept`, `case` |
| `journal` | `resumeHeld`, `migrate`, `reprice`, `refold` |
| none | `stop` |

The page carries the six of them that are not the `journal` lane's, each opened
by a capital key and asking first.
Two are on an instance, from Instances' selected row or the Instance screen: `R`
resumes a held one, as `psytogen resume` does, and `E` ends one that is not
over, as `psytogen end` does, with a reason. Which acts a row offers is the
server's answer, sent with each row as `acts`: `end` where the engine says it is
not over (`over`, which `endFlow` asks), `resume` where its state is `held` and
its flow's code lists a `retry` as the map reads it, and `case` on any row whose
flow a declared eval names. The dialog names the instance, its flow, its state
and hold, the database it writes to by host, port and name as the driver reads
its URL (the reads' database, which the acts write to), what the act writes and
who it records (`--by user:<id>`, a person, else nobody); `enter` acts and `esc`
cancels, its two buttons the same, and an end's reason is required.

Three are on Evals: `R` runs one cell of an eval, a case at a point under a
change, as `psytogen eval <Module>.<eval>/<case>:<point> --change <change>`
does, `A` accepts the run chosen into the committed result, as `psytogen eval
<Module>.<eval> --accept-run <run file>` does, and `S` stops the run the page
started, as Ctrl-C stops the command's. The run's dialog names the eval, case,
point, change, history and what the run writes, a run file and nothing
committed, says that where the flow, its person or its judge asks a model the
run spends that model's credits, as the command's does, with what the
committed run of the cell spent, and the command; `enter` closes it and the
head says `running …`
until the answer's line. The accept's dialog says which file is rewritten and
the cell's verdict, score and facts differing before and after, the run's file
and the command; a refusal is drawn in it. `S`, while the head says `running …`,
opens the stop's dialog: the eval, case, point and change, that `SIGINT` is sent
to the Vitest the page started and its close waited for, and that nothing is
committed and a run file it wrote stays whole, read interrupted where its cell
had not ended; once sent, the head says `stopping …` until the run's own answer,
`<eval> was stopped (exit 130)`.

An act is `POST /api/<project>/act/<name>`, its
body a JSON object of strings of at most 4,096 bytes (`TEXT_MOST`), a case's
12,288 (`CASE_BODY_MOST`, three times it: an act's own and twice the outcome's,
each of its bytes at most two in JSON). End's and resume's: the
instance's `id`, the `state` and `head` (its journal's highest `seq`, in digits)
the dialog showed, and for an end its `reason`. It is refused, nothing run,
unless every one of these holds: the bound `Host`; the run's cookie; exactly one
`Sec-Fetch-Site: same-origin` and one `Origin` equal to
`http://127.0.0.1:<port>`; `Content-Type: application/json`, which a form of
another site cannot send without a preflight, and every preflight is refused,
403 where it says another site and 405 where it says none, no answer ever
carrying an `Access-Control-*` header; no `?token=` and no query; a body within
its bound (413), read with no length given too; then the act's own reading of
it, an unknown or repeated key, an id that is empty or the store cannot hold, a
state or head missing, an end with no reason, one over 1,000 characters or
holding a control character or a line or paragraph separator, each 400 in one
line. Run's: `eval`, the eval's declared `<Module>.<eval>`, and `point` and
`change`, names its file declares; accept's: `eval`, `run`, the run's file as
`evalRuns` names it, and `runSeen` and `resultSeen`, the run file's and the
committed result's content as the page read them; stop's: `eval`, or `act`, an
act on many; any other is 400 in one line. A lane is held until its act answers,
or, for an act on many, until it is over. `offers` names the acts that write a
database only where one is found, run, accept and stop always, and `by`, whom
an act records. `GET` or `HEAD` on an act is 405, and `POST` anywhere else.

A page on another port of `127.0.0.1` is same-site, and a cookie names no port,
so the browser sends the run's cookie with what that page asks; but every such
request carries `Origin: http://127.0.0.1:<its port>` and `Sec-Fetch-Site:
same-site`, which no page can set, so its reads and acts are refused 403. A
JSON `POST` from it is preflighted and the preflight refused, so it is never
sent; a form or a `no-cors` request is refused before its body is read. It
cannot read the cookie (`HttpOnly`); it can write one of the same name, which
the server passes over unless it holds the run's token, so a planted cookie
neither opens the door nor shuts it. A `file:` page or a sandboxed frame says
`Origin: null` and another site, and the cookie, `SameSite=Strict`, is not sent
with what it asks: refused alike. A browser that sends no `Sec-Fetch-Site`
cannot act at all. A client that is no browser and holds the run's token,
which `view` prints on its standard output, or its cookie sets every header
and acts: that is whoever holds the database, the authority every act runs
under, since a process of this machine reading `view`'s output or the
project's `.env` reaches the database alike.

Each act first reads the row again on the reads' connection and refuses, 409 and
nothing written, where it moved since the dialog showed it: its state or its
head differs, or no row is recorded. Then it runs the command's own answer,
`endAnswer` or `resumeAnswer`, through its service, on a store opened for that
act alone and closed after: the reads' connections stay read-only. The engine
fences the end again at its own read (`StaleWrite`), refuses one a worker is
running at that moment (`it is running now; next: end it again`), and refuses a
resume of a flow not held. Its answer is `{ "line": "…" }`, 200 with the line
the command prints, which `view` also prints on its standard output, or 409 with
the refusal, its URL, user and password taken out; the page says the answer in
one line and reads the screen again, or draws the refusal in the dialog, which
then only closes. An act of another process at once, a shell's `psytogen
resume` beside the page's end, is fenced by the engine alone, as
[resume](resume.md) says.

Run and accept find the eval by its declared name in the latest mapping, the
point and change by the names it declares and the run by a file `readEvalRun`
reads now; nothing a request sends reaches a path, the eval's environment or a
command line but a name so found. Each is refused, 409 and nothing run or
written, while the eval's runs' directory or a `.json` in it is a link or no
file of its own. Then each runs the command's own `evalAnswer` from the root,
as `psytogen eval` does: the project mapped again, the eval's file under its
module, the project's Vitest given `view`'s environment, its output printed
where `view` prints; an accept's `acceptRun` given what the page read,
refusing a run file or committed result whose content is no longer that, or
one that is a link, a second name of a file or under a directory leading out
of the root, the result's checked in the same synchronous stretch as its
write. Its answer is 200 with the command's line where it exits 0 or 1 (each
cell ran, agreeing or differing), else 409 with its refusal or `did not
finish` line, which ends `its output is printed where psytogen view runs` when
the run printed any; the run's own failure is in its run file, drawn in its
cell. A run spends what the command's spends: where the flow, its person or
its judge asks a model, that model's credits.

A stop names the eval of the run going from the page, behind the same door, and
is refused 409, nothing sent, where no run of that eval is going or its stop was
already sent. It sends `SIGINT` through the signals the run's `evalAnswer` is
given, as Ctrl-C reaches `psytogen eval`: to the process group of the Vitest
that run started alone, its close waited for and `SIGKILL` sent after 10 s; a
stop asked before that Vitest is started reaches it as it starts. The stop
answers 200 at once with `stopping <eval>/<case>:<point> under <change>: …`,
printed where `view` prints; the run answers 409, `<eval> was stopped (exit
130)`. The engine writes a run file whole, by a temporary file renamed over it,
so a run stopped before its cell ended leaves its start, read interrupted once
its process is gone, and one stopped after leaves the cell's end.

One is on the Instance screen: `C` adds the instance as a case of an eval of
its flow, as `psytogen history <id> --out
<its directory>/cases/<name>.history.json` does, view's `--by` its `--by`
(the case naming nobody where none is given), with an outcome beside it
where one is given. A flow no eval names offers none: `C` says `<flow> has
no eval: psytogen add eval <flow> writes one`. The dialog warns that the file
is meant to be committed and holds a person's words, counted (`history`'s
`words`), names the instance, state and head, the eval it joins (`↑` `↓` in
the name field another of the flow's), its cases, what it copies and its
size, both paths from the root, the name's rule, the optional outcome, under
it as it is typed, in red, the `evals` read's `outcome` rule in its words
where its UTF-8 bytes or a character break it, adding held, and the command;
`enter` in the name, or `⌘` `enter` in the outcome, adds; `esc`
cancels; Tab is the browser's. Its body is `eval`, `id`, `name`, `head`, the
head its `history` read showed, and `outcome`, optional. It is refused 400,
nothing read: a name not `^[a-z][a-z0-9-]{0,63}$`, a head not digits, an
eval not declared, an outcome over 4,096 bytes (the `eval` read's bound, so
the page shows each it wrote whole) or holding a control character but a
line break or a tab, a lone surrogate or a direction override (U+202A to
U+202E, U+2066 to U+2069), refused in the rule's words, `the outcome takes
<words>`; 409, nothing written: the eval's directory
absent, a link, or leading out of the root, its `cases/` a link or leading
out of it (`ownDirectory`) or a listing `readEvalCases` refuses, a case or
an outcome of the name there, no row, a row of another flow than the
eval's, a history past `HISTORY_MOST` or with no start, or one whose own
highest `seq` is not the `head` sent. The history is read once, as
`history?id=` reads it, on the reads' read-only connection, so the case
holds what the dialog said; nothing the act does can write the database.
Then, in one synchronous stretch, the directories are checked again, the
eval's `cases/` made where it is absent, its real path held under the root's,
and the history written whole and new, `historyText`'s bytes as `psytogen
history` writes them, a temporary file beside it made with exclusive
creation and linked into place (`writeNew`), so nothing of the name is ever
replaced, a file or a link written meanwhile, or one differing only by case
on a filesystem that folds it; then the outcome the same way. An outcome
that cannot be written removes the history written, and a `cases/` the act
made is removed where nothing was written and it is empty, the refusal
saying so. It writes the working tree alone, nothing committed, and its
line, `added cases/<name>.history.json[ and its outcome] to <eval>; nothing
committed`, never holds the outcome's words; the page's events stream is
told `evals`, and the cases' watch re-maps.

### Acts on many

Four act on as many instances, calls or rows as there are, each by running the
project's own command in a process of its own (below): `resumeHeld`, every held
instance of an `agentType`, as `psytogen resume <Module>.<agent type>`;
`migrate`, a `target`, a flow or an instance's id, as `psytogen migrate <target>
--apply`; `reprice`, the calls `since`, `until`, `model` and `adapter` choose,
with the `reason` it takes, as `psytogen reprice --apply`; and `refold`. No
screen asks them yet.

Each takes `shown` too, in digits: how many the page showed it would touch, the
`count` of its dry read, or for `resumeHeld` the sum of `heldCounts`. It counts
them again first, and where there are more, or none, writes nothing. Fewer goes
on, since instances move while a person reads. A count `heldCounts` cuts short
is as long here, so the page that shows `1,000 and more` asks for them all.

It is answered 202 as it begins, `<the act> has begun`, and holds its lane
until it is over. How far it is, is the read `acting`, the last one asked of
this `view` or `null`, and the events stream says `acting` as it moves, twice a
second at most: its `act`, `words`, `by`, `began` and `shown`, its `state`, how
many are `done` and `refused`, its `line` once it is over, and then its
command's `data`, each list of it cut to its first 100.

| `state` | |
|---|---|
| `counting`, `writing`, `stopping` | it is going |
| `ended` | its command read every one, some perhaps refused |
| `refused` | more than was shown, or none: nothing written |
| `failed` | its command could not go on |
| `stopped` | a stop, or `view` ending, ended it |

`stop` with `act` sends the command `SIGTERM`, and `SIGKILL` 5 s after: each
instance, call or row is a transaction of its own, so what was written stays
and the rest is as it was, and the act asked again finds the rest. `refold`
tells no count until it ends, and then counts the cost rows with the instances'.
`resumeHeld`, `migrate` and `reprice` record the caller as the command's `--by`;
a row folded again records no fact, so for `refold` `view`'s own output alone
says who asked.

### The commands its server runs

These reads answer what a command's `--format json` writes: `versions`, `plan`
and `drift`, which take no query; and, dry, `migrate?target=`,
`reprice?since=&until=&model=&adapter=` and `refold`. Each answer is the
command's exit `code`, 0 or 1, and its `data`, its lists of instances and rows
cut to their first 100; the three dry ones add `count`, what applying would
touch, and `refused`. A refusal is a `failed` line, the command's own.

The command is this command line's own binary, run in the service's directory
in a child process, so the project's code it loads is never in the server, and
reads its database on a connection that can write nothing. What the project's
code prints is passed over. One asked again while it runs is run once. It is
stopped at 240 s, before a browser gives up on it, and at 64 MiB of output; an
act's own has no such bound of time. `deploy` runs no command: the server reads
it, by the service `deployed`, on a connection of its own that can write
nothing: the last deploy, the pause that stands and the servers heard ([a
project's deployment](../topics/project-deploy.md#the-pause)).

See also: [check](check.md), [map](map.md),
[mapping options](../topics/mapping-options.md),
[design language](../topics/design-language.md),
[exit codes](../topics/exit-codes.md).
