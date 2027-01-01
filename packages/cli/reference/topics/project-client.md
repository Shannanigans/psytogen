# A project's client

A generated project's clients, each of the form `spa` or `ssr`; its briefing
keeps a short bullet a client and points here. A project holds any number:
each named, in `clients/<client>/`, its package `@<name>/<client>`, served by
the server under its base, the web provider
`backend/src/wiring/clients/<client>/` (`BASE` in its `web.ts`, `/` for an
`ssr` client, which is served at the site's root); every path below is under
the client's directory, `<client>`, unless it names `backend/`. Each page is
declared in `backend/src/providers/pages/pages.ts` as `<client><Name>Page`,
named by its url's name and stating no path; `--client <client>` names the
client of `add page` where there are two or more.
Each client's pages' paths are its `urls`, written once in
`backend/src/paths/<client>.ts`, the module `Paths`, alone in the bottom layer
`paths`, which imports nothing and which every layer of the back end and every
client may import; the back end's package exports the file as
`./paths/<client>`, and the client's routes and links import `urls` from
`@<name>/backend/paths/<client>`, which holds no server code. The map reads a
page's path through the file its route's `urls` resolves to, as the layer rule
resolves an import; one other than the client's paths file (its own
`src/urls.ts`) is read the same and is one line of unread text, once for
that file, at the first import of it, `the paths of a client's pages are the
urls of <the paths file>, which its routes import from the back end's package:
<the import>`. A page's path is its url's, whole, its base first: the map reads
it through the page's route (`unchecked` where none was read), and the server
through `backend/src/providers/pages/urls.ts` (`URLS`, each client's `urls` by
the client's name, a line each `add client` adds), `declared.ts` calling its
client's url of its name with `":id"`; a declaration naming no url of its
client, or two pages at one path, stops the server's start, naming them.
`declaredPages` keys each page by its path, a `DeclaredPage` `{ name, path,
reads, tools }`, `name` the path; it is built when the server first imports it,
so a page declared in `pages.ts` is read with no other edit, and any module of
the server may import it, never the client. An export of `pages.ts` that is no
page fails the typecheck.
The map reads each client's base from its web provider in that one form,
`export const BASE: string = "</p>";`, in either quote, its semicolon there or
not (an `ssr` client's `/` by its form), and draws it beside the client's form
([map](../commands/map.md)); the `base` of `vite.config.ts` is not read. A
provider stating its base any other way, or none, is the `base` form's line,
`outside-the-form <provider>: the client <c>'s base; write …`, no base drawn
([readers](readers.md), *Outside the form*). A page read at a path outside its
client's base, which the client never serves, is
`page-outside-base <paths file>: the client <c> is served at <base>, its page
<path> outside it; write its path under <base>`, failing `declared`, with no
opt-out, so a `BASE` moved alone is one for each of its pages. A path two
things answer is `route-registered-twice` at each file, a
parameter's name aside, each drawn ([declarations](declarations.md)): two
routes, in either form, of one client or of two, at one page path, React Router
answering the first, and of two clients the one at the deeper base answering a
request for it, or the server's start refusing both where the pages module
(`declared.ts`, a flow's or an agent type's) keys every page by its path; and a
base equal to another client's, or one under the other (`/` apart, the overlap
`add client` refuses), the inner base's `<base>/*` at both providers. A base
outside its form, opted out or not, is not read, so neither its overlap with
another client's base nor its pages' paths under it are checked.

A page calls the server in the forms the templates write, and the map reads
them as its `calls`, the surfaces it names, sorted, each once
([map](../commands/map.md)): from its module (an `spa` page's, the file its
route's `<XPage />` is imported from; an `ssr` page's, its route's) and every
`.ts` or `.tsx` file of the client's `src` it imports or re-exports from by a
relative import, followed through theirs, `src/trpc.ts`, `src/context.ts` and
`src/auth.ts` not read. `trpc.<key>.<procedure>`, `trpc` imported by name
from `src/trpc.ts`, and `<alias>.<procedure>` after a top-level, unexported
`const <alias> = trpc.<key>` call `<key>.<procedure>`, whatever follows;
`<ctx>.get(callerContext).<key>.<procedure>(…)`, `callerContext` from
`src/context.ts`, calls `<key>.<procedure>`;
`authClient.<…>`, from `src/auth.ts`, calls the sign-in library's mount,
`GET /api/auth/*` and `POST /api/auth/*`;
`fetch("/<path>", { method: "<METHOD>", … })`, the path and the method
written as strings and nothing spread, calls `<METHOD> /<path>` where the
server serves that route (`add files`' `src/upload.ts`, `POST /api/files`).
Any other use of those three (one
imported from another file, the three files imported whole or re-exported,
an alias exported, a name bound again), a dynamic `import(…)`, and a
`fetch(…)` in any other form, `new EventSource(…)`, `new WebSocket(…)` or
`new XMLHttpRequest(…)`, bare or on `window`, `globalThis` or `self`, is the
`call` form's line,
`outside-the-form <file>: <its first line>; write …`, opt-out allowed, and no
page whose files hold one has its calls read ([readers](readers.md), *Outside
the form*). A call of a surface no module
declares is `page-call-unknown <file>: page <p> calls the surface "<s>",
which no module declares`, at the call's file, failing `surfaces-declared`
([declarations](declarations.md)). A page whose module is not read (an `spa`
element wrapping another) has no calls read, and no line, as its access.

- A client of form `spa`, on Vite, React and React Router.
  `pnpm --filter @<name>/<client> dev` serves it on Vite's dev server under its
  base, `http://localhost:<port>`, which passes `/trpc` and `/api/` to the
  server, as the server keeps them from pages, on its port, `PORT` (3000
  unless set), the first of the shell and the
  root `.env` holding more than spaces (`vite.config.ts`).
  The dev server keeps its port, `<NAME>_PORT` (5173 for the first client
  with a dev server of its own, then 5174 and on, unless set, read as `PORT`
  is), or stops, and `pnpm dev` stops the server with it; with auth, `add
  client` exports the port as a `Config.Port` of
  `backend/src/providers/env/env.ts` and lists it in `DEV_SERVERS`
  (`backend/src/modules/Auth/auth.ts`), read with `readConfig`, so under
  `NODE_ENV=development`, while
  `BETTER_AUTH_TRUSTED_ORIGINS` is unset, sign-in trusts each client's dev
  server on the port it keeps, and on no other.
  It listens on `HOST` when that is set, read as `PORT` is, and on Vite's own
  `localhost` when it is not.
  Under compose (`docker compose up -d --wait`, [a project](project.md)) the
  client runs in `app` beside the server, `HOST` set to every interface of the
  container, and is published on `http://localhost:<port>` (`<NAME>_PORT`) to
  this machine alone: open it by that name, the origin sign-in trusts, since
  `http://127.0.0.1:<port>` is another origin and sign-in refuses it
  (`INVALID_ORIGIN`). Its packages are the container's own, in a volume over
  `clients/<client>/node_modules`, which `add client` and `new --client` add to
  `compose.yaml` with the port. An `ssr` client has the same volume and no port
  of its own: the server serves its pages.
  Its routes are in `src/app-routes.tsx`, each page's path named through its
  `urls`, where it is written once:
  `<Route path={urls.<name>(…)} element={…} />`, a guarded page under the
  guard's `<Route element>`; a route naming its path any other way (a literal,
  an expression the paths file does not resolve, a path not beginning with
  `/`, `index`) is one line of unread text naming the form, `an spa page's
  route is <Route path={urls.<name>(…)} element={…} />, the path <name>
  returns in the back end's src/paths/<client>.ts beginning with /`, its page
  not drawn and nothing under it read;
  its pages are declared in `backend/src/providers/pages/pages.ts`, the module
  `Pages` in the layer `providers`, where the back end's code may import them
  and the client imports none of it, who may open each read from the guard
  its route sits under.
  The project's `pnpm typecheck` and `pnpm test:unit` cover it.
  `pnpm build` writes `dist/`;
  under `pnpm start` (`NODE_ENV=production`), as under any `NODE_ENV` but
  `development` and `test` ([a project](project.md)'s environment), the web
  provider (`backend/src/wiring/clients/<client>/`, mounted in
  `backend/src/wiring/server/app.ts`) serves it from the server on its one port,
  each page's path answered with `index.html`; under those two it mounts
  nothing.
  Every answer the server sends under `pnpm start`, `index.html` and the build's
  files among them, carries the server's content-security policy and three more
  headers (`backend/src/wiring/server/security.ts`, the policy itself
  `backend/src/providers/csp/csp.ts`, [a project](project.md)): the
  page loads one module script and one stylesheet, `public/style.css`, from the
  server's own origin and holds no inline script or `<style>`, so it needs no
  nonce, and a `style` attribute (React's
  `style={…}`) is admitted (`style-src-attr`).
  In development the page is Vite's, on its own port, and carries no policy, so
  Vite's inline refresh preamble and hot reload are untouched: a page the policy
  would refuse shows it only under `pnpm build` and `pnpm start`.
  No `<meta>` policy is written into `index.html`: a `<meta>` cannot
  carry `frame-ancestors`, and it would bind the development page too.
  Vite's dev server sets no CORS header of its own (`cors: false` in
  `vite.config.ts`): the page calls the server through the dev server's
  own origin and needs none, so a page on another origin may read nothing Vite
  serves, and of what it passes to the server only what the server's policy lets
  that origin read.
  A client served by another host: that host sets the header (the value
  `contentSecurityPolicy()` of `backend/src/providers/csp/csp.ts` answers), the
  page's origin is listed in
  `BETTER_AUTH_TRUSTED_ORIGINS` (with auth) or in `ALLOWED` in
  `backend/src/wiring/server/security.ts`, and the client needs the server's
  absolute address and its credentials sent (`fetch`'s `credentials: "include"`,
  `EventSource`'s `withCredentials`), which the generated client does not write.
  `src/trpc.ts` sends each subscription over server-sent events and
  batches every other call;
  a batch is one request whose path joins its calls' names, so the server
  takes a path parameter of up to `MAX_PARAM_LENGTH` characters
  (`backend/src/wiring/server/app.ts`; Fastify's own bound is 100 characters,
  and a longer path is answered 414), a bound every parametric route of the
  server shares, the project's own among them;
  calls made together go as one request while its URL is at most
  `MAX_URL_LENGTH` characters (`src/trpc.ts`: 5,000 as generated, the
  project's to change, `Infinity` for no bound) and as several when it would
  pass it, since a read's input is in the URL and a server refuses a request
  line and headers past its limit (Node answers 431 past 16 KiB of the two
  together, a proxy before it often sooner); the count is of the URL as tRPC
  writes it, and a browser then sends each apostrophe of an input as three
  characters; a call whose own URL passes the bound is sent by itself, as long
  as it is, and the server answers it; the bound stays at or under
  `MAX_PARAM_LENGTH`, the two raised together;
  `src/live.ts`'s `useReload(subscribe, onEvent, onTrouble)` calls `onEvent`
  for each event a subscription yields while the page is mounted, as a page
  reading an entity reloads on its module's `follow`; a follow that loses its
  connection, is answered anything but 200, meets a failure of the server's own
  or is refused by a cap is told to
  `onTrouble` in words and opened again from its last event after 5, 10, 20, 40,
  80 and 160 seconds (`TRIES`), then no more, the words saying to load the page;
  open again, `onTrouble` is told `undefined`; a refusal by a rule is told once
  and never tried again;
  its `refused(error)` tells the server's refusal (a tRPC error of the code
  `FORBIDDEN`) from any other failure, and `problemOf(error)` is what a page
  says of either: the error's message, the server's own words, or `the request
  failed` where it has none.
  A page with words of its own for a failure (the sign-in pages, the policies
  asked, a person's data) says the server's in their place, by
  `unavailable(error)`, where the person's session has ended, and where the
  server takes nothing for now, as where a sign-in took too long
  ([its auth](project-auth.md)) or while a deploy pauses it
  ([its deployment](project-deploy.md)): what reads is served in a pause, so a
  page opened then is whole, what was typed stays, and the same press goes
  through once it is over.
  A server that did not answer is told in one line, `UNREACHED` (`src/live.ts`):
  `reached(fetch(…))` fails with it where nothing answered, or where a proxy
  answered 502 or 503 in the server's place, Vite's under `pnpm dev` among them.
  A proxy's 504 is a server that was reached and may have done the work, so it
  is told in another, `LATE`, which asks for no second press. A proxy's answer
  is one without `x-content-type-options`, which the server puts on every answer
  of its own (`HEADERS`, `backend/src/wiring/server/security.ts`): keep it
  there, or a 502 of the project's own is told as a server that did not answer.
  `src/trpc.ts` sends each query and mutation through `reached`, so
  `problemOf(error)` is that line, and so does `add files`' `src/upload.ts`;
  with auth, `src/auth.ts` hands the sign-in library the same line as an answer,
  since the library throws what its fetch throws, and a form that awaits it
  would say nothing. The policies asked and a person's data then say in their
  own words what was not saved. They are read again only after a refusal that
  may mean the policies changed, not where the server did not answer, takes
  nothing for now or the session ended.
  `pnpm psytogen add page <name> --path </p>` adds a page: its component in
  `src/pages/`, its route, url, declaration and test at the client's
  `psytogen:page-*` anchors;
  `--reads <Entity>` reads the entity's `get` at the path's `:id` and reloads on
  its `follow`;
  the read is asked once: a failure, a refusal among them, the page says at
  once, in the server's words, and asks nothing more. A record the module's
  `create` made in the request is there when `create` answers
  ([access](access.md)), so a page opened straight after it reads the record on
  its first ask. A page that shows a flow from its start follows the flow,
  whose rule is its starter's from the start: `--streams`.
  `--streams <Module>.<flow>` starts that flow from the page's button through
  `<flow>Start`, with `from` (the page and the path's `:id`; the page names no
  tool), which an agent type's start records and a plain flow's drops: the start
  of the module's first flow offers its own start, which writes the
  record, its owner the person, and begins the flow in one request, and a
  later flow's start begins it on a record the person owns; shows the
  conversation's lines (what the person sent, what the agent says as it
  arrives, each tool it called by name and whether it ran), every segment of a
  conversation from its first, or, for a flow with none but an agent type, its
  steps and their states, read from the events the server sends, never a fact
  (`src/chat.ts`,
  over `conversationOf`, the one fold of a conversation, `@psytogen/runtime`'s,
  which a person's list reads too), sends a message from one box and **Send**
  (`message` with `{ text }`, an agent type's through its `<flow>Send`) and
  answers any other wait a person answers from a form whose sentence names it,
  through its `<flow>Signal` (`answered` and `answering` in `src/chat.ts`), each
  an object payload sent with `from`, the page's
  path's pattern (`PAGE`, its url called with `":id"`) and the path's `:id`
  (`withFrom` in `src/chat.ts`), so an agent type is told the page of each
  message; it moves the page, within the document, on a navigation the server
  sends (the follow's event; the client names no tool), read off a fact
  recorded after the person last sent from this page and before the flow next
  waits (`navigations` in `src/chat.ts`), once; a send the server
  refuses marks nothing; a path not the application's own (from its root,
  never `//` or `/\`, holding no tab or line break) is never followed, and one
  yielded again (a reload, Back, another tab, an admin following) moves
  nothing; a guard's pause with a key of its own
  (`<the flow's id>@<the seq of its wait_started>`), so two presses are one
  answer and a press for an earlier pause answers no later one.
  An agent type's page names no agent: its body, `src/ConversationPanel.tsx`,
  reads `agent.available`, the agents that answer the person, starting with the
  one there is, letting them choose among several, and saying `NO_AGENT` with no
  Start where none answers them, whether or not any agent exists; after the
  chat it renders `src/InboxPanel.tsx`: first
  `src/WaitingPanel.tsx`, what waits for the person's answer (`auth.waiting`,
  its count, newest first, **Show older requests** by the cursor), each request
  drawn as one
  (the call, its input, for whom, the flow that asked, since when, the agent's
  words, labelled so, and whether it notified them, all as text) with
  **Grant** and **Decline** (`auth.answer`, a reason beside it), read again
  from its first page after each answer, refused or not, so an answered one
  leaves it; then the person's own inbox (`auth.inbox`), newest last with who
  sent each and the unread count, a request's notification one line with
  what came of it where the server says, **Mark read up to here** on each
  unread one (`auth.markRead`, it and every older one) and, where the agent
  talked with runs at its party id, a box writing to it itself, not to the
  conversation, through `agent.send`, a refusal in its alert. The inbox is read
  when the page opens, after a mark
  and after an answer, refused or not, never followed: a reply shows on a
  reload.
  A refused start, answer or follow shows the server's message, a refused
  follow no line, but an agent type's refused follow one sentence
  (`NO_CONVERSATION` in `src/chat.ts`), the same whether no conversation is at
  the id or another's is, beside **Start a new conversation**; an end the flow
  names is said in a sentence (`ENDINGS` in
  `src/chat.ts`, the project's to change, one for each of the package's
  `AgentTypeEnding`: an agent type's `end`, `budget`, `unpriced`, `idle`,
  `length` and `refused`, so a word the package adds or drops fails the client's
  typecheck there), a failed flow as
  `STOPPED.failed`, a failing one (a run failed and will be tried again,
  which every follower the module's rule admits is shown, the starter as an
  admin) as `STOPPED.failing` and a held one as
  `STOPPED.held` (no resume this follower may send) or `STOPPED.resumable`,
  never
  an error or a reason of the server's. The page's state, `ChatState` (the
  package's `FollowState`, the engine's `InstanceState`: `open`, `running`,
  `retrying`, `waiting`, `failing`, `held`, `completed`, `failed`, `ended` or
  `closed`, each named where the page picks its sentence, so a state the
  package adds or drops fails the client's typecheck in `src/chat.ts`), is
  the server's last `state` event, the engine's reading, and none before
  the first; the page works out none of its own, and its wait, its sentence,
  its end and the name its form sends are read from it: a waiting flow alone
  shows a wait; a flow the event says has ended (its `end`) shows its
  sentence, `It has ended.` where it names none, and no answer form; a held
  flow shows its sentence, and the form sends the signal that resumes it, for a
  user the server named it to, the one the wait's answer
  admits
  ([its flows](project-flows.md)), the server refusing anyone else.
  The client reads the follow's events as `@psytogen/runtime`'s `FollowEvent`
  and `FollowState`, the types the server's follow sends, imported as types
  alone, and folds them by `conversationOf` from
  `@psytogen/runtime/conversation`, a module importing types alone: the
  client's `package.json` names the package, and of it the fold alone reaches
  the bundle.
  `pnpm psytogen check` fails a page whose `--tools` names a tool no module
  defines with `tool({ name })` from `@psytogen/flow` (`page-tool-unknown`), or
  whose `--streams` names a flow no module declares (`page-stream-undeclared`).

- A client of form `ssr`, on React Router's framework mode, rendered inside the
  server at the site's root.
  `pnpm --filter @<name>/backend dev` serves it and the server on one port,
  `PORT` (3000 unless set): the web provider
  (`backend/src/wiring/clients/<client>/`, mounted in
  `backend/src/wiring/server/app.ts`) runs Vite in middleware mode there and
  renders each page on the server. The files Vite answers there are not counted
  against the server's request caps ([its limits](project-limits.md)).
  The web provider answers every path no route of the server holds from its
  scope's not-found handler, so it registers no route, and each page under the
  server's content-security policy (`backend/src/providers/csp/csp.ts`, which
  the web provider imports as the server's headers do, [a project](project.md))
  naming a fresh nonce, 16 random bytes, which
  `entry.server.tsx` reads under `nonceContext` (`src/context.ts`) and
  gives React Router's `<ServerRouter>` and React's stream, so every inline
  script they write carries it.
  `root.tsx` links `public/style.css`, every page's stylesheet, from the
  server's own origin (its `links`), which `style-src 'self'` admits.
  `root.tsx` writes it on `<meta property="csp-nonce">`, whose nonce Vite gives
  the styles it injects in development, and `useNonce()` reads it back in the
  browser from that element's `nonce` property (a browser hides the attribute),
  so hydration renders every nonced element as the server did.
  A page rendered at build carries no nonce: the provider reads each prerendered
  `index.html` when the server starts and answers that page under a policy
  naming each of its inline scripts and styles by its SHA-256 digest.
  Such a page has one address, its path in `prerender`: a GET or HEAD of it
  with more slashes (a trailing one, or two together), in other letters' case
  or as its `index.html` is answered 301 to that address, its query kept,
  `public, max-age=0` as the page's file is, so the file is never sent at
  another address or under the server's general policy (`addressOf` in
  `backend/src/wiring/clients/<client>/web.ts`); the path is compared as sent,
  never decoded, and a server-rendered page's path is answered as its routes
  decide.
  Nor does a page a shared cache may keep, since the cache sends one copy to
  everyone and a nonce in it would be no secret: `shareable(cacheControl)`
  (`src/seo/site.ts`) is true unless the `Cache-Control` says `private`
  or `no-store`, in any letter case (true where there is none), so `CACHE`'s
  pages are and `PRIVATE`'s are not; `entry.server.tsx` renders such a page
  with no nonce, once every part is ready, as for a crawler, and clears
  `nonceContext`, and the provider, seeing that the render used none, reads
  the answer whole and sends it under a policy naming each of its inline
  scripts and styles by its digest.
  A page whose loader defers a value (`<Await>`) is then sent once the value
  is ready, not its shell first.
  A `.data` answer, a redirect and a resource route are no render of the
  entry's and are sent under the nonce's policy.
  In development every page keeps its nonce: Vite gives it to the styles it
  injects, which no digest names.
  A `style` attribute (React's `style={…}`) is admitted (`style-src-attr`), as
  on a `spa` page; an inline `<style>` element or script written without the
  nonce is refused.
  In development Vite's own CORS is off (`cors: false` in the provider's
  `createServer`), so the server's policy alone names which origin may read an
  answer.
  The server's `dev` watches `backend/src` alone: a page's edits reload without
  a restart, and a change outside `backend/src` (a linked package) takes a
  restart by hand.
  With auth, open `http://127.0.0.1:<PORT>`, `BETTER_AUTH_URL`'s default origin,
  to sign in.
  A loader reads through `context.get(callerContext)` (`src/context.ts`),
  the server's tRPC router called in the same process with the request's
  session and the visitor's address (Fastify's `request.ip`, read through
  `@psytogen/flow`'s `ipOf`), its source
  `page`, so the first HTML holds its data and a start or a signal a loader
  makes is counted by that address as a typed call's is
  ([its limits](project-limits.md)).
  The request's session is `context.get(sessionContext)`, of the type
  `Session` in `src/context.ts`, read from the router's context: the server's
  own, the signed-in user's id and role or null, and null without auth.
  React Router is handed each request at the URL it names (`requestUrl` in
  `backend/src/providers/offers/request.ts`): its path and query appended
  to the scheme and host the server reads for it (the `Host` header, or a
  trusted proxy's forwarded ones under `TRUST_PROXY`), so `//evil.example/x`
  is a path React Router answers as it answers any path it has no route for,
  never a host a loader sees; the server has already reduced an absolute-form
  target (`GET http://evil.example/x`) to its path (`originForm`,
  `backend/src/wiring/server/app.ts`); any other target (`*`), or a `Host`
  that is not a host alone (none, a path, a user, a space), is answered 400
  with one line, `NO_URL`, before any page is asked.
  With auth the guard, `src/components/AuthRequiredRoute.tsx`, is a middleware
  (`export const middleware: MiddlewareFunction[] = […]`), which React Router
  runs for every route a request's path matches, before any loader: a request
  with no session for a page inside it is answered a redirect to the sign-in
  page, a client navigation's request for that page's data alone
  (`<path>.data?_routes=<page>`) among them. Its loader answers `null`: it
  makes a client navigation into the layout ask the server, which runs the
  middleware, where a page with no server loader would ask nothing.
  The routes are in `src/routes.ts`, each page's path named through its
  `urls`, where it is written once:
  `route(urls.<name>(…), "./pages/<Name>Page.tsx")`, a guarded page inside the
  guard's `layout`;
  the pages are declared in `backend/src/providers/pages/pages.ts` (the module
  `Pages`, layer `providers`), each one's render read from its
  module and who may open it from the guard its route sits under.
  `pnpm build` writes `build/`, which `pnpm start` serves, the web provider
  loading its server build by its path, `build/server/index.js`, which
  `backend/psytogen.ts` names external (`// psytogen:external`);
  it needs `SITE_ORIGIN`, the site's public origin, from the shell or the root
  `.env` (`.env.example` names it; refused without it), and in development the
  page's origin is `SITE_ORIGIN` when set, else the server's own address on
  `PORT`.
  The project's `pnpm typecheck` and `pnpm test:unit` cover it.
  `src/trpc.ts` sends each subscription over server-sent events and
  batches every other call;
  a batch is one request whose path joins its calls' names, so the server
  takes a path parameter of up to `MAX_PARAM_LENGTH` characters
  (`backend/src/wiring/server/app.ts`; Fastify's own bound is 100 characters,
  and a longer path is answered 414), a bound every parametric route of the
  server shares, the project's own among them;
  calls made together go as one request while its URL is at most
  `MAX_URL_LENGTH` characters (`src/trpc.ts`: 5,000 as generated, the
  project's to change, `Infinity` for no bound) and as several when it would
  pass it, since a read's input is in the URL and a server refuses a request
  line and headers past its limit (Node answers 431 past 16 KiB of the two
  together, a proxy before it often sooner); the count is of the URL as tRPC
  writes it, and a browser then sends each apostrophe of an input as three
  characters; a call whose own URL passes the bound is sent by itself, as long
  as it is, and the server answers it; the bound stays at or under
  `MAX_PARAM_LENGTH`, the two raised together;
  a page rendered on the server reads through its caller, in the server's
  process, and sends no request;
  `src/live.ts`'s `useReload(subscribe, onEvent, onTrouble)` calls `onEvent`
  for each event a subscription yields while the page is mounted, as a page
  reading an entity reloads on its module's `follow`; a follow that loses its
  connection, is answered anything but 200, meets a failure of the server's own
  or is refused by a cap is told to
  `onTrouble` in words and opened again from its last event after 5, 10, 20, 40,
  80 and 160 seconds (`TRIES`), then no more, the words saying to load the page;
  open again, `onTrouble` is told `undefined`; a refusal by a rule is told once
  and never tried again;
  its `refused(error)` tells the server's refusal (a tRPC error of the code
  `FORBIDDEN`) from any other failure, and `problemOf(error)` is what a page
  says of either: the error's message, the server's own words, or `the request
  failed` where it has none.
  A page with words of its own for a failure (the sign-in pages, the policies
  asked, a person's data) says the server's in their place, by
  `unavailable(error)`, where the person's session has ended, and where the
  server takes nothing for now, as where a sign-in took too long
  ([its auth](project-auth.md)) or while a deploy pauses it
  ([its deployment](project-deploy.md)): what reads is served in a pause, so a
  page opened then is whole, what was typed stays, and the same press goes
  through once it is over.
  A server that did not answer is told in one line, `UNREACHED` (`src/live.ts`):
  `reached(fetch(…))` fails with it where nothing answered, or where a proxy
  answered 502 or 503 in the server's place, Vite's under `pnpm dev` among them.
  A proxy's 504 is a server that was reached and may have done the work, so it
  is told in another, `LATE`, which asks for no second press. A proxy's answer
  is one without `x-content-type-options`, which the server puts on every answer
  of its own (`HEADERS`, `backend/src/wiring/server/security.ts`): keep it
  there, or a 502 of the project's own is told as a server that did not answer.
  `src/trpc.ts` sends each query and mutation through `reached`, so
  `problemOf(error)` is that line, and so does `add files`' `src/upload.ts`;
  with auth, `src/auth.ts` hands the sign-in library the same line as an answer,
  since the library throws what its fetch throws, and a form that awaits it
  would say nothing. The policies asked and a person's data then say in their
  own words what was not saved. They are read again only after a refusal that
  may mean the policies changed, not where the server did not answer, takes
  nothing for now or the session ended.
  A call a loader makes through `callerContext` that the server refuses, by a
  rule, a cap or as `unavailable`, throws the answer it is (`caller.ts`), which
  the loader leaves alone: the page has the refusal's status and, by the root's
  `ErrorBoundary`, its words, a cap's `Retry-After` too, and the server logs
  nothing for it. An address with no page is a 404, *Page not found*. Any other
  error is a 500, *Something went wrong*, its message in the log alone. Each
  says so in a sentence and links to `/`. Neither the page nor its data is kept
  by a cache.
  A page's `meta` and `headers` come from `src/seo/site.ts` (`pageMeta`:
  its title, description and canonical link under `ORIGIN`, `noindex` with a
  query string; `headersFor`: `CACHE` for a page anyone may open, `PRIVATE`
  (`private, no-store`) for any other, set in that one file);
  a loader throws `notFound()`, `forbidden(message)` (403),
  `movedTo(url)` (301) or `gone()` (410) from
  `src/seo/http.ts`, an entity's path its id first (`idSlug`).
  The purge adapter is `backend/src/providers/purge/purge.ts`, `noPurge` by
  default.
  `pnpm psytogen add page <name> --path </p> --render <r>` adds a page,
  `--render` required: `server`, its module's `loader` run on the server for
  each request (with `--reads <Entity>`, its `get` through the caller, reloaded
  on its `follow`);
  `client`, a `clientLoader`, its `HydrateFallback` the server's HTML, `noindex`
  (with `--streams <Module>.<flow>`, a chat page, an agent type's among them;
  where `add files` ran, its form takes files, picked or dropped, each
  uploaded to `POST /api/files` before the message is sent,
  [add files](../commands/add-files.md));
  `static`, rendered at build, its `urls.<name>()` in `prerender` in
  `react-router.config.ts` (`urls` imported with the first), refusing
  `--reads`, `--streams` and a guard.
  Its module in `src/pages/`, its route in `src/routes.ts` (a
  guarded page inside the guard's layout), its url, its declaration and its
  tests (`createRoutesStub`) at the client's `psytogen:*` anchors.
  `pnpm psytogen check` reads each page's render from its module (a
  `clientLoader` with no `loader` `client`; a path in `prerender` `static`;
  any other `server`) and the map shows it; a module setting its
  `clientLoader`'s `hydrate` is the `render` form's line, its render unread;
  a route in `src/routes.ts` that names its path other than through `urls`
  (a literal, `index`, `prefix`) is one line of unread text naming the form,
  and its page is not drawn; so is a `prerender` entry other than
  `urls.<name>()`, and then no page carries a render;
  a render it cannot read (a `prerender` that is not a list) is shown unchecked;
  a route whose module exports no page as its default is no page and one line
  of unread text naming the form: a file the site serves (a sitemap, a feed) is
  a route of the server offering a service, as `add seo` writes them
  ([its SEO](project-seo.md)).
