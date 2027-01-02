# `psytogen add seo`

## Usage

```text
  psytogen add seo <Module> [root]
                                   add, for the client of form ssr, the sitemap
                                   index and its files, robots.txt and the
                                   feed as routes of a module, each offering
                                   a service, from its entries, and the purge
                                   follower

add seo:
  <Module>              the module, as add module took it; its router key is
                        <key>
  root                  as add module; default "."
  needs the ssr client and the flow worker (add flow writes it); once a project
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

```text
  needs a client whose form a crawler reads, the project's one ssr client,
  whatever others it declares (with none, refused naming the forms it
  holds), and the flow worker (add flow writes it); once a project. Writes,
  creating what is absent and never overwriting, in
  backend/src/modules/<Module>/: the services services/sitemap.ts (the index
  at /sitemap.xml, refused not found while there is no URL), sitemapFile.ts
  (/sitemaps/:file, files of at most 50,000 URLs and 52,428,800 bytes),
  robots.ts (/robots.txt) and feed.ts (/rss.xml, RSS 2.0), each yielding the
  service services/entries.ts (answering [] until the project fills it in
  from a read model); seo.ts (the documents as text, the cache they are kept
  by, the fixed pages and each entry's path) and seo.test.ts; the gateway
  gateways/origin.ts (SITE_ORIGIN); purge.ts (purgedAfter, the follower
  purging an append's paths once it lands) and purge.test.ts; and
  surfaces.ts, routes.ts and samples.ts while absent. Inserts mayCrawl,
  rule(anyone), which each of the four services asks first, at
  // psytogen:rules in the module's rule.ts, anyone and rule imported while
  absent; at // psytogen:routes in the module's routes.ts the four routes, each
  app.route({ method: "GET", url, handler: handle(<service>, <type>) }),
  with handle's, the services' and seo.ts's imports; the module's routes
  registered in backend/src/wiring/server/app.ts while they are not; four
  declarations at // psytogen:surfaces, GET /sitemap.xml, GET /sitemaps/:file,
  GET /robots.txt and GET /rss.xml, each name and module;
  SITE_ORIGIN at env.ts's // psytogen:config, its name at index.ts's
  // psytogen:env-imports, and readConfig(SITE_ORIGIN) at // psytogen:start
  in backend/src/wiring/server/index.ts; and the SEO bullet at the briefing's
  <!-- psytogen:runtime -->, once (see new --harness). Refused, writing
  nothing: a refused module name, a module not added, a module with no
  entity (naming add entity), no client, no client
  of a form a crawler reads, the flow worker absent, another
  module holding the sitemap or a name declared on another binding. The
  same module again writes nothing. Prints as add module, then, as it writes
  seo.ts, one line: PAGES there and services/entries.ts are to be filled by
  hand, /sitemap.xml answering 404 while both are empty
```

`add seo <Module> [root]` (for the project's `ssr` client, its one client a
crawler reads, whatever other clients it declares; refused where it holds none,
naming the forms it holds) adds, for a module `add module` and `add entity`
wrote on a project with the flow worker, the site's crawl files as four
routes of the module, each `app.route({ method: "GET", url, handler:
handle(<service>, <type>) })` in its `routes.ts`, offering a service of the
module in one line:
`GET /sitemap.xml` (`sitemap`, the index; refused not found, answered 404,
while there is no URL), `GET /sitemaps/:file` (`sitemapFile`, files of at
most 50,000 URLs and 52,428,800 bytes, any other name refused not found),
`GET /robots.txt` (`robots`) and `GET /rss.xml` (`feed`, RSS 2.0); `handle`'s
second argument, `XML`, `TEXT` or `RSS` of the module's `seo.ts`, sends the
service's answer as a document of that type, `Cache-Control` its `CACHE`
([the service layer](../topics/the-service-layer.md)). Each declared in the
module's `surfaces.ts` by its name and module alone, read `anyone` from the
route, which has no hook, and drawn with the reads and writes of the service
it offers. Each service asks the module's rule `mayCrawl`, `rule(anyone)` in
its `rule.ts`, first, so the map draws each admitting anyone because the code
says so; then yields the module's `entries` (`services/entries.ts`, answering
`[]` until the project fills it in) and the gateway `origin`, the site's public
origin, `SITE_ORIGIN`, a `Config.String`, as the command writes it, or a
`Config.URL` the project had: under development, unset, the server's own address
on `PORT`; refused unset under test and production; `readConfig(SITE_ORIGIN)` at
`// psytogen:start`. The module's routes are registered in the server's `app.ts`
while they are not.
With them the purge follower `purge.ts` and its test, and the SEO bullet once;
the purge test builds its facts from the module's `samples.ts` (the create
command and the facts it leaves) and names each fact's path by its entity, so
a create that leaves several facts purges one path once; the command writes
that file as `add entity`
writes it where the module holds none, listed as written, and leaves alone where
it is there; where the module's `decide` takes no `create`, as `add flow`
reads it (the agents' module, a corpus's), the file is not written and
`add flow`'s line `by hand: <samples.ts> is not written: …` is printed, naming
`add seo`: the project writes it, `sampleFacts` giving the facts one of its
entities holds;
once a project.

See also: [the add commands](../topics/the-add-commands.md),
[exit codes](../topics/exit-codes.md).
