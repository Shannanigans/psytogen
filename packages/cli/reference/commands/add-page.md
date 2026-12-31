# `psytogen add page`

## Usage

```text
  psytogen add page <name> --path </p> [--client <name>] [--reads <Entity>]
      [--tools <name>] [--streams <M>.<flow>] [--render <r>] [options] [root]
                                   add a page to a client: its component,
                                   route, url, declaration and test; with
                                   --reads, it reads an entity and reloads on
                                   its facts; with --streams, it starts a
                                   flow, shows its output as it arrives and
                                   answers its wait; with --policy, it shows
                                   a policy; --render, for an ssr client, how
                                   it is rendered

add page:
  <name>                the page's name; its component <Name>Page
  --path </p>           required: the page's whole path, its client's base first
  --client <name>       the client: required where two or more are declared
  --reads <Entity>      an entity whose router holds get and follow
  --tools <name>        repeatable: a tool the page may use
  --streams <M>.<flow>  a flow the page starts, follows and answers; an
                        agent type's with the agents that answer the person
  --policy <name>       a policy to show anyone (add policies first)
  --render <r>          ssr, required: server | client | static; refused for spa
  --access <a>          anyone | signed-in; default signed-in with auth
  root                  as add module; default "."
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

```text
add page:
  <name>                the page's name: a lower-case letter, then letters
                        and digits, at most 12 before pnpm install, so its
                        route line under the guard fits 80 columns, any
                        length after it; its component is <Name>Page
  --path </p>           required: "/" or "/"-led segments of letters, digits,
                        ".", "_", "~" and "-", or ":id"; :id once with
                        --reads or --streams, never without; the page's
                        whole path, its client's base first, and under no
                        other client's nearer base
  --client <name>       the client the page is added to: required where
                        backend/psytogen.ts declares two or more, refused
                        naming them; with one, that one
  --reads <Entity>      given once: an entity a module's entities.ts declares,
                        whose router holds get and follow (add flow writes
                        them); the page queries <key>.get({ id }) at the
                        path's :id and reloads through useReload on
                        <key>.follow({ id, after })
  --tools <name>        repeatable, once per name: a tool the page may use, a
                        lower-case letter, then letters, digits and _;
                        describe and a name given twice are refused; written
                        to the declaration's tools in order; an agent's call
                        of a tool the page does not name is refused while the
                        person is on it, so a chat page given none lets its
                        agent use no tool there
  --streams <M>.<flow>  given once, not with --reads: a flow add flow wrote,
                        whose module's router holds <flow>Start, <flow>Follow
                        and <flow>Signal; the page starts it from a button
                        with from (its path's pattern and :id; an agent type's,
                        its pattern alone, moving to its url at the id the
                        start made), through
                        <flow>Start (on the module's first flow, its start
                        makes the record and begins the flow in one
                        request); follows it, showing
                        the conversation's lines (what the person sent, what
                        the agent says as it arrives, each tool it called by
                        name and whether it ran) or, for a flow with none,
                        its steps and their states, read from the events
                        the server sends, never a fact (src/chat.ts
                        and its test, and src/ChatPanel.tsx, the
                        page's body, written while absent), a follow the
                        server refuses said in the page's alert, an agent type's
                        in one sentence beside Start; sends a message from
                        one box and Send (message, { text }), and answers
                        any other wait a person answers from a form whose
                        sentence names it, an object payload, each sent
                        with from (its path's pattern and :id); moves the
                        page, within the document, once, on a navigation the
                        server sends
                        (the client names no tool) read off a fact recorded
                        after the person last sent from the page and before
                        the flow next waits, never on one yielded again nor
                        after a send the server refused, never to a path not
                        the application's own; its declaration's streams
                        names it
                        an agent type's (a flow whose start takes an agent, as
                        add agent type writes it): its body
                        src/ConversationPanel.tsx (written while absent), which
                        reads agent.available, the agents that answer the
                        person; one, the page starts with it; several, chosen
                        among; none, plain words and no Start, alike whether no
                        agent exists or none answers them; the page names no
                        agent; after the chat src/InboxPanel.tsx (written while
                        absent): first
                        src/WaitingPanel.tsx (written while absent), what
                        waits for the person's answer through auth.waiting
                        with its count, each request with its call, input,
                        for whom, the flow that asked, since when, the
                        agent's words and whether it notified them, Grant
                        and Decline (a reason beside it) through
                        auth.answer, Show older requests by the cursor,
                        read again after
                        each answer; then the person's own inbox through
                        auth.inbox, newest last with who sent each and the
                        unread count, a request's notification one line
                        with what came of it where the server says, Mark
                        read up to here on each unread one (auth.markRead,
                        it and older), and, only where the agent talked with
                        runs at agent:<id>, a box writing to it itself, not
                        the conversation, through agent.send, a refusal in
                        its alert; read when the page opens, after a mark and
                        after an answer, so a reply landing later shows on
                        a reload
  --policy <name>       given once, not with --reads or --streams: a policy
                        policies.ts states (add policies first, refused
                        without it); the page shows its version in force, its
                        number, its day and its text, and an earlier one at
                        ?version=<n>, read through policies.read; access
                        anyone alone, also with auth, and for ssr --render
                        server alone; writes src/PolicyDocument.tsx and its
                        test while absent, and pins react-markdown and
                        remark-gfm in the client's package.json
  --render <r>          given once; required for a client of form ssr,
                        refused for spa: server (its loader on the server for
                        each request; with --reads, the entity's get through
                        the caller), client (a clientLoader, its
                        HydrateFallback the server's HTML, noindex; with
                        --streams, a chat page), or static (rendered at build,
                        named in prerender; --reads, --streams and a guard
                        refused)
  --access <a>          anyone or signed-in; default signed-in with auth, else
                        anyone; signed-in needs auth; role:<name> is refused,
                        since the client has no role guard
  root                  as add module; default "."
  needs a client (backend/src/providers/pages/pages.ts, written by add
  client, and a client backend/psytogen.ts declares: add flow, an agent type's
  among them, writes the pages' file before any client) and
  backend/package.json naming the back end's package. Writes, creating
  what is absent and never overwriting, in the client's directory
  clients/<client>/, src/pages/<Name>Page.tsx;
  inserts its import at // psytogen:page-imports and its route at
  {/* psytogen:page-routes */} in src/app-routes.tsx (with auth and
  signed-in, under AuthRequiredRoute, at
  {/* psytogen:guarded-page-routes */}), its url at // psytogen:page-urls in
  its client's paths, backend/src/paths/<client>.ts, and its path's
  expectation at that anchor in their test, <client>.test.ts, its
  declaration at // psytogen:pages in
  backend/src/providers/pages/pages.ts as <client><Name>Page, named by its
  url's name, no path (reads the entity, tools the names --tools gives) and
  its test at
  // psytogen:page-tests in src/app-routes.test.tsx (a guarded page's
  import at that file's
  // psytogen:page-imports, its test rendering it inside MemoryRouter, as
  the open page's does). A page declared, found by its identifier,
  writes nothing, whatever its tools, reads or layout; declared under
  another name, or stating path, render or access, its path a url of
  another page, or its url key taken with no declaration, it is refused.
  Refused and printed as add module, an absent anchor
  named in its own form. With auth the server trusts each
  client's dev server's origin in development, or
  BETTER_AUTH_TRUSTED_ORIGINS, and honours the session cookie on a write
  only from a trusted origin. For a client of form ssr:
  src/pages/<Name>Page.tsx (with --reads, <Name>Page.server.ts beside
  it), its route through urls at // psytogen:page-routes in src/routes.ts
  (signed-in with auth: inside the guard's layout, at
  // psytogen:guarded-page-routes), a static page's urls.<name>() at
  // psytogen:prerender in react-router.config.ts (urls's import, from
  @<project>/backend/paths/<client>, at // psytogen:imports), its url, its
  declaration (its render read from its
  module by the map, never declared), and its import and tests at
  // psytogen:page-imports and // psytogen:page-tests in
  src/routes.test.tsx
```

`add page <name> --path </p> [--reads <Entity>] [--tools <name>]
[--streams <Module>.<flow>] [--render server|client|static]
[--access anyone|signed-in] [--client <name>] [root]` adds a page to a client
`add client` wrote, `--client` naming it, required where `backend/psytogen.ts`
declares two or more (`add page needs --client <name>: backend/psytogen.ts
declares <names>`), the one declared where there is one, through the page
writer of the form its declaration names (a form with no client kind refused,
naming the forms; a project whose `backend/psytogen.ts` declares no client
refused, though `add flow` or `add agent-type` wrote the pages' file; a client
declared at a path other than `clients/<name>`, or stating no `form`,
refused); the page's path is whole and begins with its client's base, the web
provider's `BASE` (`--path <p> is refused: the client <name> is served at
<base>, so each of its pages' paths begins there`), every path of an `ssr`
client's at `/`, and lies under no other client's base nearer to it, which would
answer it (`--path <p> is refused: it lies under <base>, where the client
<other> is served, which answers it, not the client <name>`); a web provider
whose `web.ts` states its base in no line `export const BASE: string = "</p>";`
is refused, naming that form; a `backend/package.json` naming no package, whose
`./paths/<client>` the client imports, is refused (`add page needs
backend/package.json naming the back end's package, which a client imports its
paths from`);
in the client's directory `clients/<name>/`:
`src/pages/<Name>Page.tsx`, its import at `// psytogen:page-imports` and
its route, `<Route path={urls.<name>(…)} element={<<Name>Page />} />`, its path
written once in its client's paths, `backend/src/paths/<client>.ts`, at
`{/* psytogen:page-routes */}` (under `AuthRequiredRoute`, at
`{/* psytogen:guarded-page-routes */}`, when `signed-in`) in `app-routes.tsx`,
its url at `// psytogen:page-urls` in that paths file, and at the same anchor in
its test, `<client>.test.ts`, `expect(urls.<name>(…)).toBe("<path>");`, its url
called as its route calls it, broken after `toBe(` past 80 columns as Biome
prints it, its declaration at
`// psytogen:pages` in `backend/src/providers/pages/pages.ts`, as
`<client><Name>Page`, named by its url's name and stating no path (`reads` the
entity, `tools` the names
`--tools` gives, repeatable, each `^[a-z][A-Za-z0-9_]*$`, `describe` and repeats
refused, the line broken as Biome prints it), each name checked by
`psytogen check` against the tools `tool({ name })` of `@psytogen/flow` defines
under a declared module, `page-tool-unknown` at that file for one none
defines, compared only when a reader ran; an agent type's agent refusing, for a
message sent from the page, a call of any tool the page does not name, so a
chat page given no `--tools` lets its agent use none there
([a project's agent types](../topics/project-agent-types.md)); and its test at
`// psytogen:page-tests` in `app-routes.test.tsx`, a guarded page's rendering
it inside `MemoryRouter`, as an open page's does, since a page holding a chat
reads the router;
a page name is at most 12 characters before `pnpm install`, so its route line
under the guard fits 80 columns, any length once the project's Biome is
installed;
for an `ssr` client `--render` is required (`server`, `client` or `static`;
refused for `spa`), and it writes `src/pages/<Name>Page.tsx` (with
`--reads`, `<Name>Page.server.ts` beside it, the loader reading `<key>.get`
through the caller), its route,
`route(urls.<name>(…), "./pages/<Name>Page.tsx")`, its path written once in
its client's paths file, at `// psytogen:page-routes` in `src/routes.ts`
(inside the guard's layout at
`// psytogen:guarded-page-routes` when `signed-in`), a `static` page's
`urls.<name>()` at `// psytogen:prerender` in `react-router.config.ts` (`urls`
imported from `@<project>/backend/paths/<client>` at `// psytogen:imports` with
the first, in Biome's order), its url and its path's expectation, its
declaration, and its import and tests at `// psytogen:page-imports` and
`// psytogen:page-tests` in `src/routes.test.tsx`;
`static` refuses `--reads`, `--streams` and a guard, `--reads` takes `server`
and `--streams` `client`;
the map reads each page's render from its module (a `clientLoader` with no
`loader` `client`, a path in `prerender` in `react-router.config.ts` `static`,
any other `server`; a module setting its `clientLoader`'s `hydrate` the `render`
form's line, its render unread), a render it cannot
read (`prerender: true`) shown unchecked; a route in `src/routes.ts` that
names its path other than through `urls`, or a `prerender` entry other than
`urls.<name>()`, is one line of unread text naming the form;
`--reads <Entity>` takes the path's one `:id`, with auth refuses
`--access anyone` in either form (a page reading an entity is `signed-in`), and
needs the entity's module to hold `get` and `follow` (`add flow`), the page
querying `<key>.get({ id })` and reloading through `useReload` on
`<key>.follow({ id, after })`;
a read is asked once: a read the server refuses the page says at once in the
server's words, asking nothing more, an `ssr` page with the refusal's status
([a project's client](../topics/project-client.md));
`--streams <Module>.<flow>`, given once and never with `--reads`, takes the
path's one `:id` and needs the module's router to hold the flow's `<flow>Start`,
`<flow>Follow` and `<flow>Signal` (`add flow`), an agent type's page sending its
`message` through `<flow>Send` (`add agent-type`), the page starting the flow
from its button through `<flow>Start` in every form, with `from` (its path's
pattern and the `:id`; it names no tool, a page's tools being read on the server
from its declaration), which an agent type's start records and a plain flow's
start drops; an agent type's page sends its pattern alone and moves, once
started, to its url at the id the agent type's start made, its `:id` the
conversation's own: the start of the module's first flow offers its own start,
which writes the record, its owner the person, and begins the flow in one
request, so the record exists when the start answers, and a second press,
refused `CONFLICT` once the page shows the flow started, says nothing more; a
later flow's start begins it on a
record the person owns and refuses an id no record is created under
(`NOT_FOUND`, shown as the server's message); an agent type, known by its tools
file (`flows/<flow>.tools.ts`, which `add agent-type` writes), is streamed with
the agents that answer the person, below; following it, every segment of a
conversation from its first, those closed before the page opened among them,
showing `chatView` of the events (`src/chat.ts` and its test, and
`src/ChatPanel.tsx`, the page's body, written while absent, over
`conversationOf`, the one fold of a conversation, `@psytogen/runtime`'s, which a
person's list reads too: the
conversation's lines when the events hold any, `You: <text>` for a person's
message, one an erasure took text from saying `This message was erased on
<day>.`, the day in the reader's locale (`erasedOn`, a step's answer the same),
`Agent: <text>` for an agent's words, ` …` after them while their
pieces arrive (grouped by flow and step, a segment repeating its step names,
and dropped once their step settles), `The agent used <name>.` or `The agent
could not use <name>.` for a tool that ran or did not; else, but on an agent
type's page, the steps,
`<step>: done`, `failed` or `running`; by flow and `seq`, an event yielded
twice shown once; a wait for a message, a request or a timer said in a
sentence, any other in the answer form's, with a guard's reason, and the state
the last flow's, the server's last `state` event, none worked out on the page),
reading
the server's events alone
(`FollowEvent` and `FollowState`, imported as types from `@psytogen/runtime`,
which the client's `package.json` names, and `conversationOf` from
`@psytogen/runtime/conversation`, a module importing types alone, so of the
package the fold alone reaches its bundle; each state named where the page
picks its sentence, so a state the package adds or drops fails the client's
typecheck in `src/chat.ts`; no engine fact and no tool's name in the client),
sending a message from one box and **Send**, `message` with `{ text }` (Enter
sends; the box clears once the server takes it), shown while an agent type's
conversation goes on or a flow waits for `message`, and answering any other
wait a person answers (`answering` in `src/chat.ts`: never `message`,
`request`, a timer or a flow that has ended) from a form whose sentence names
the wait, an object payload, each sent with `from`, the page's path's pattern
(`PAGE`) and the
path's `:id` (`withFrom`), so an agent type is told the page of each message;
moving the page, within the document, on a
`navigation` the server sends (the follow's event; the client names no tool),
read off a fact recorded after the person last sent from this page and before
the flow next waits (`navigations` in `src/chat.ts`: `began` as the
follow begins, `sending` as the person sends, answering what the panel calls
when the server refuses that send, so a refused send marks nothing, `saw` for
each event), once, never to a path not the application's own (from its root,
never `//` or `/\`, holding no tab or line break), and a navigation yielded
again (a reload, Back, another tab, an admin following) moving nothing; a
navigation showing nothing in `chatView`; a guard's pause with its own key, a
refused start, answer or follow showing the server's message (a refused follow
no line), but an agent type's refused follow said in one sentence,
`NO_CONVERSATION` in `src/chat.ts`, the same whether no conversation is at the
id or another's is, beside **Start a new conversation**, which shows too once a
conversation has ended (a flow's page shows **Start** until its first event, a
follow refused before then said by nothing else, and follows the flow again once
its start is answered, or refused, as when it was started elsewhere); an
end with no sentence said `It has ended.`, an end the flow names said in a
sentence (`ENDINGS` in
`src/chat.ts`, one for each of the package's `AgentTypeEnding`, so a word the
package adds or drops fails the client's typecheck there), a failing flow
said as `STOPPED.failing`, a failed one as `STOPPED.failed` and a held one
as `STOPPED.held` or, its resume not a role's, `STOPPED.resumable`, never an
error or a reason of the server's, which are the operator's (`psytogen trace`),
its declaration naming the flow in `streams` and reading
none, each flow checked by `psytogen check` against the flows the manifest's
modules declare, `page-stream-undeclared` at the pages' file for one none
declares;
an agent type's page (a flow whose start takes an agent, as `add agent-type`
writes it) names no agent, which agents exist and whom each answers being data
an admin records: its body is `src/ConversationPanel.tsx`, written while absent,
which reads `agent.available` once, the agents that answer the person
([add agent-type](add-agent-type.md)); with one, the page starts each
conversation with it; with several, the person chooses among them; with none,
`NO_AGENT`'s plain words and no Start, the same whether no agent exists or none
answers them, naming no agent and no configuration, the server's log naming the
person for the engineer; its `FLOW` a `AgentTypeFlow`, sending messages through
`<flow>Send`; after the chat `src/InboxPanel.tsx`, written while absent: first
`src/WaitingPanel.tsx`, written while absent, what waits for the person's
answer (`auth.waiting`, its count, newest first, **Show older requests** by the
cursor the page answers), each request drawn as one (the call, its input, for
whom, the
flow that asked, since when, the agent's words, labelled so, and whether it
notified them) with **Grant** and **Decline** (`auth.answer`, a reason beside
it), the list read again after each answer, refused or not; then the person's
own inbox (`auth.inbox`, newest last, who sent each, the unread count), a
request's notification one line naming who asks, the request and, where the
server says it, what came of it (its state in the engine's words, who answered
or withdrew it and their reason), **Mark read up to here** on each unread one
(`auth.markRead`, it and every older one) and, only where the agent talked with
runs at its party id (`running`), a box writing to it there, labelled a message
to the agent itself and not to the conversation (`agent.send`), a refusal in
the page's alert,
read again after each answer; neither is followed, so a reply landing later
shows on a reload;
a page declared, found by its identifier, writes nothing, whatever its `tools`,
`reads`, path or layout; declared under another `name`, or stating `path`,
`render` or `access`, it is refused; a path its client's paths file already
returns, read as the map reads it (a parameter's name aside, a template literal
as a string), is refused, `the path "<p>" is refused:
backend/src/paths/<client>.ts holds it for another page`;
with auth the server trusts each client's dev server's origin in development
(`DEV_SERVERS` in `auth.ts`), or `BETTER_AUTH_TRUSTED_ORIGINS`, and honours the
session cookie on a write (a request other than `GET`, `HEAD` or `OPTIONS`) only
from a trusted origin ([access](../topics/access.md)): a page served from an
origin not listed reads as signed out when it writes.

See also: [the add commands](../topics/the-add-commands.md),
[access](../topics/access.md), [exit codes](../topics/exit-codes.md).
