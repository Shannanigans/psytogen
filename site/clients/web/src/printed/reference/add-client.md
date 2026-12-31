# `psytogen add client`

## Usage

```text
  psytogen add client <name> --kind <form> --base </p> [root]
                                   add a declared client, named, of that form
                                   (spa: on Vite, React and React Router; ssr:
                                   React Router's framework mode, rendered
                                   inside the server), served at its base, to
                                   a project psytogen new wrote

add client:
  <name>                the client's name: a lower-case letter, then
                        lower-case letters and digits, at most 12; not
                        backend, client, compose or modulePaths, nor a name
                        backend/psytogen.ts already declares otherwise
  --kind <form>         required, no default: the client's form, spa (on
                        Vite, React and React Router in the browser) or ssr
                        (React Router's framework mode, each page rendered in
                        the server by its web provider); absent or naming no
                        client kind, refused, naming the forms
  --base </p>           required, no default: the path its pages begin with,
                        "/" or "/"-led segments of lower-case letters, digits
                        and "-"; not under /trpc, /api, /mcp or /health; one
                        another client is served at, or one lying under
                        another's or holding another's under it ("/" apart),
                        refused; an ssr client is served at "/" alone, so a
                        project holds one
  root                  as add module; default "."
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

```text
  writes clients/<name>/ (@<project>/<name>, depending on @<project>/backend
  by workspace:* and on the back end's @psytogen/mapper and @psytogen/runtime,
  each path one directory deeper; the chat page imports the run time's
  types): the routes, a home page at the base, a tRPC client typed
  by the server's ./router export, live.ts and their tests, and
  public/style.css, every page's stylesheet (element selectors alone, system
  fonts, light and dark by prefers-color-scheme, no request elsewhere),
  linked from the client's own origin by index.html (spa) or root.tsx's
  links (ssr), which the policy's style-src 'self' admits; with auth,
  better-auth's client, AuthRequiredRoute around the home page and a sign-in
  page under the base. Under backend/: the module Pages
  (backend/src/providers/pages/) while absent, the client's pages declared in
  its pages.ts as <client><Name>Page and its urls at // psytogen:client-urls
  in its urls.ts; the module Paths (backend/src/paths/,
  the layer paths) while absent, its path at // psytogen:modulePaths, and the
  client's paths, src/paths/<name>.ts and its test, exported by the back
  end's package as ./paths/<name>, which the client imports them by; and the
  client's web provider,
  backend/src/wiring/clients/<name>/, the module <Name>Client (layer wiring),
  its path at // psytogen:modulePaths, mounted as mount<Name>Client(app) at
  // psytogen:routes with its import at // psytogen:route-imports. Creates what
  is absent and never overwrites; inserts the client's reference at
  // psytogen:references in tsconfig.json, its source at // psytogen:include,
  the clients' layer (mayImport api and paths) at // psytogen:layers and the
  client at // psytogen:clients in backend/psytogen.ts; then its lines in
  compose.yaml, each at its # psytogen:<anchor>: the volume over its packages
  (client-volumes) and its name (client-volume-names), and for spa its dev
  server's port variable (client-environment) and its port (client-ports); a
  compose.yaml without the anchor left as it is, each line printed, "add by
  hand to compose.yaml (no single # psytogen:<anchor>): …"; then its bullet at
  the briefing's <!-- psytogen:runtime -->. Refused and printed as add module;
  the same client, its form and its base, writes only what is absent; the
  client of another form or base, a base another client holds or nesting
  with another's, another client's base its web.ts states in no
  export const BASE: string = "</p>"; line, or a declared client not at
  clients/<name> or stating no form is refused, exit 2, nothing written.
  ssr on a project with no backend/src/providers/csp/csp.ts is refused,
  nothing written, exit 2.
  So is a backend/package.json naming no @psytogen/mapper or @psytogen/runtime.
  What the kind adds to backend/package.json is written there, each name while
  absent, then "run pnpm install, …".
  For spa, the web provider serves clients/<name>/dist under any NODE_ENV but
  development and test, in the scope of its base (BASE in its web.ts),
  index.html for a page's path under it; the client's Vite base is the
  base, its dev server keeps the port <NAME>_PORT (5173 for the first client
  with a dev server of its own, then 5174, …, written into its
  vite.config.ts, compose.yaml and, commented, .env.example), its proxy
  following PORT; with auth, the port exported at // psytogen:config in
  backend/src/providers/env/env.ts, imported at // psytogen:env-imports and
  listed at // psytogen:dev-servers in backend/src/modules/Auth/auth.ts, so
  sign-in trusts its origin in development.
  For ssr, React Router's framework mode rendered inside the server at the
  site's root by its web provider, the purge adapter
  backend/src/providers/purge/purge.ts while absent; the client's build,
  which the provider loads by its path, clients/<name>/build, named at
  // psytogen:external in backend/psytogen.ts; SITE_ORIGIN, which pnpm build
  requires, written commented into .env.example while absent
```

`add client <name> --kind <form> --base </p> [root]` (and `new --client <name>
--kind <form> --base </p>`, after the project) adds a client of the project.
Every client is placed alike, the first as the second: its directory
`clients/<name>/`, its package `@<project>/<name>`, its declaration
`export const <name> = psytogen.defineClient({ name: "<name>", path:
"clients/<name>", layer: "client", form: "<form>" })` at
`// psytogen:clients`, the layer `client` every client shares (`mayImport:
["api", "paths"]`, so a client file importing any other file of the server is
a `forbidden-import`), its paths `backend/src/paths/<name>.ts` in the module
`Paths`, the back end's package's `./paths/<name>` (an export the package
holds is left as it is), and its web provider
`backend/src/wiring/clients/<name>/`, the module `<Name>Client` in the layer
`wiring`, mounted in `backend/src/wiring/server/app.ts` as
`mount<Name>Client(app)`.

Its name, its form and its base are always given, none defaulted: the name
`^[a-z][a-z0-9]*$`, at most 12 characters, not `backend`, `client`,
`compose` (its port's variable, `COMPOSE_PORT`, is the Env provider's own) or
`modulePaths`, nor an identifier `backend/psytogen.ts` exports otherwise; the
form one with a client kind, `spa` or `ssr`; the base `/` or `/`-led segments
of lower-case letters, digits and `-`, not under `/trpc`, `/api`, `/mcp` or
`/health`, which the server answers itself.
The base is stated by the code, never declared: the web provider's `BASE`
(`spa`), the client's Vite `base`, and its own pages' paths, its home page at
the base and with auth its pages that sign in, sign up, confirm an address and
reset a password.
Each page's path is whole, its base first; a page's declaration in
`backend/src/providers/pages/pages.ts` is `<client><Name>Page`, naming its
client and its url's name and no path, so two clients' pages never meet
there; the client's `urls` is added to `URLS` in `urls.ts` beside it, which
the server reads each page's path from.
Refused, writing nothing, exit 2: the client declared already with another
form (`backend/psytogen.ts declares the client <name> with form "<held>", not
"<form>"`) or another base (`the client <name> is served at <held>, not
<base>`); a base another client is served at (`--base <base> is refused: the
client <other> is served there`); a base lying under another client's
(`--base <base> is refused: it lies under <at>, where the client <other> is
served`) or holding another's under it (`… the client <other> is served at
<at>, under it`), `/` apart, which every base lies under; an `ssr` client at
any base but `/`, or a second one (`… a client of form "ssr" is served at the
site's root, /, alone, so a project holds one`); another client's base its
web provider states in no line `export const BASE: string = "</p>";`
(`… states no base for the client <other> in its one form, …`); a declared
client whose path is not `clients/<name>` or which states no `form`
(`… a client is named, lives at clients/<name>/ and states its form`). The
same client, its form and its base, writes only what is absent, each piece
found by its key.
`ssr` on a project with no `backend/src/providers/csp/csp.ts` is refused the
same way.

The server serves every client on its one port: each web provider in its
base's scope (`/` the root scope), so `/admin/…` reaches the client at
`/admin` and every other path the client at `/`, and `/trpc`, `/api/` and
`/mcp` neither. `spa`: its build `clients/<name>/dist`, served under any
`NODE_ENV` but `development` and `test` (`@fastify/static`, `index.html` for a
page's path under the base, the build's hashed `assets/` sent `public,
max-age=31536000, immutable`); in development its own Vite dev server under
its base, on its port `<NAME>_PORT` (5173 for the first client with a dev
server of its own, then 5174 and on, by its place among the declared clients;
`strictPort`, a port taken stopping it), its proxy sending `/trpc` and
`/api/auth` to the server on `PORT`; with auth, the port is an export
`Config.Port("<NAME>_PORT")` at `// psytogen:config`, imported at
`// psytogen:env-imports` and listed in `DEV_SERVERS` at
`// psytogen:dev-servers`, so under `NODE_ENV=development`, while
`BETTER_AUTH_TRUSTED_ORIGINS` is unset, sign-in trusts each client's dev
server on its port, read with `readConfig` ([a project's
auth](../topics/project-auth.md)). In a project that ran `add gdpr` the client
also has the page `accept`, which asks a person for the terms they owe ([a
person is asked](../topics/project-gdpr.md#a-person-is-asked)), and the page
`myData`, where they have their data, their answers and their erasure ([a
person's own page](../topics/project-gdpr.md#a-persons-own-page)). `ssr`: at
the site's root, each page rendered inside the server by its web provider
from its scope's not-found handler, under the server's content-security
policy ([a project's client](../topics/project-client.md)), `pnpm --filter
@<project>/backend dev` serving it and the server on one port; the client's
build, `clients/<name>/build`, which the web provider loads by that path in
production (`import("…/build/server/index.js" as string)`, a specifier the
layer rule reads and TypeScript does not resolve), named external at
`// psytogen:external` in `backend/psytogen.ts`, imported and never read;
`SITE_ORIGIN`, which `pnpm build` requires,
written commented into `.env.example` while absent; the purge adapter
`backend/src/providers/purge/purge.ts` (`noPurge`, the module `Purge`) while
absent. In production `pnpm build` builds every client and `pnpm start` serves
them all, as the image of [`add deploy`](add-deploy.md) does.

In `compose.yaml`, each at its anchor: at `# psytogen:client-volumes`,
`- client_<name>_node_modules:/app/clients/<name>/node_modules` and
`- ./clients/<name>/node_modules/.compose:/keep/clients/<name>`; at
`# psytogen:client-volume-names`, `client_<name>_node_modules:`; for `spa`, at
`# psytogen:client-environment`, `<NAME>_PORT: ${<NAME>_PORT:-<port>}` and, at
`# psytogen:client-ports`, the port published to this machine alone,
`- "127.0.0.1:${P}:${P}"`, `${P}` that same `${<NAME>_PORT:-<port>}`.
`new --client` makes the same insertions. A `compose.yaml` without the anchor,
or no such file, is left as it is, each line printed to add by hand, exit 0.
Last, the client's bullet, naming it and its form, at the briefing's
`<!-- psytogen:runtime -->`.

See also: [the add commands](../topics/the-add-commands.md),
[exit codes](../topics/exit-codes.md).
