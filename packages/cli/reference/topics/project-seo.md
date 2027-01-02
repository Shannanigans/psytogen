# A project's SEO

A generated project's SEO routes; its briefing keeps a short bullet and points
here.

- SEO: `psytogen add seo <Module>` wrote `/sitemap.xml` (the index),
  `/sitemaps/<n>.xml` (files of at most 50,000 URLs and 52,428,800 bytes),
  `/robots.txt` and `/rss.xml`: routes of the module
  (`backend/src/modules/<Module>/routes.ts`), each offering a service
  (`sitemap`, `sitemapFile`, `robots`, `feed`), declared as http surfaces of
  the module, from its service `entries` (`services/entries.ts`), answering
  nothing until the project fills it in from a read model; `seo.ts` holds the
  documents' text, the cache they are kept by (`CACHE`), the fixed pages
  (`PAGES`) and each entry's path (`pathOf`), the project's to set: while
  `PAGES` and `entries` are both empty, `/sitemap.xml` is 404. Each service asks
  the module's rule `mayCrawl` (`rule.ts`, `rule(anyone)`) first, and reads the
  site's origin through the gateway `origin`, `SITE_ORIGIN`, a `Config.String`
  or a `Config.URL`: under development, unset, the server's own address on
  `PORT`; refused unset under test and production.
  `backend/src/modules/<Module>/purge.ts`'s `purgedAfter` purges an append's
  paths once it lands: wrap the worker's store with it when a real adapter is
  set.
  An entry's `id` and a purged path take the entity's bare id, a read model
  row's `state.id` or a fact's own `id`, never a row's key or a fact's
  `entityId`, which hold the stored id `<Entity>:<id>`.
