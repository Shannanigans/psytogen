# `psytogen add module`

## Usage

```text
  psytogen add module <Name> [root]
                                   add a declared module, its router and its
                                   rule, to a project psytogen new wrote, and
                                   register it; its entity is add entity's

add module:
  <Name>                the module's name: an upper-case letter, then letters
                        and digits; not App, Then, Call or Apply, nor a key
                        the composer already holds. At most 16 characters
                        before pnpm install, so every line generated with it
                        fits 80 columns (refused, "…; run pnpm install first
                        and the name is taken"); any length once the
                        project's Biome is installed. Its router's key is
                        <Name> with the first letter lower-cased
  root                  the project's root, holding backend/psytogen.ts (the
                        service must be at backend/, as new writes it); default
                        "."
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

```text
  writes backend/src/modules/<Name>/: module.ts, router.ts and rule.ts, its
  anchors alone, // psytogen:imports and // psytogen:rules; its entity, facts,
  fold and repository are add entity's; every rule and read is written by
  the command that writes its first caller, creating what is absent and
  never overwriting; inserts its path at // psytogen:modulePaths in
  backend/psytogen.ts, and its router's key and import at // psytogen:routers
  and // psytogen:router-imports in backend/src/wiring/trpc/appRouter.ts. Every
  anchor a command inserts at is checked before it writes anything: one
  absent (the file missing, or the marker there zero times or more than once)
  refuses it, exit 2, "psytogen: add <kind> is refused, nothing written: <file>
  holds no single <mark>", each such marker named after "; ". Else prints
  "written N · skipped M" and each skipped path; only a briefing bullet, when
  no briefing holds <!-- psytogen:runtime --> once, is printed after them, "add
  by hand to <file> (no single <!-- psytogen:runtime -->):" and the bullet; a
  file a line was inserted into counts as written, never skipped. A bullet is
  known by its lead, its first line's "- <lead>:": one the briefing's list
  holds in other words, or more than once, is replaced where the first
  stands, "replaced in <file>, its words changed: <lead>" printed. Each line
  inserted takes the file's own line ending, read from its first line break
  (CRLF or LF; a file with none, LF), and the file is written with that one
  ending on every line; backend/package.json, when a command writes into it,
  keeps its own line ending the same way. A thing a command writes is known
  by its key, read by parsing its file whatever its layout, comments or line
  width: a property by its name in its object, a declaration by its exported
  identifier, an import by each name it binds and its source, a list entry
  by the name or string naming it, a schema model by its name. One present
  is left alone, never rewritten, and an import is made only with a block
  that uses it; a file that does not parse refuses the command, exit 2,
  naming it. A module is add module's own while its module.ts holds
  // psytogen:module-tables once; its key in the composer with no module.ts
  is another's, refused. Once it has written, with the project's own Biome
  installed (node_modules/.bin/biome under the root), every add and new
  --client formats the files it created or inserted into, of the kinds Biome
  reads, by biome check --write --linter-enabled=false: formatting and import
  organising under the project's biome.json, no lint fix. Biome failing
  prints "not formatted: run pnpm exec biome check --write <files>", exit 0
  still. Before pnpm install nothing runs, the hand layout at 80 columns
  stands, and each name's limit for that layout holds (module 16, surface
  32, page 12, flow 26, read model 3 to 18). Takes no other option
```

`add module <Name> [root]` (`<Name>` at most 16 characters before `pnpm
install`, so every line generated with it fits 80 columns, refused `…; run pnpm
install first and the name is taken`, and any length once the project's Biome
is installed and formats what the command writes) adds
`backend/src/modules/<Name>/` to a project on that layout: `module.ts`, the
module's declaration; an empty router, `router.ts`; and `rule.ts`, holding only
its anchors, `// psytogen:imports` and `// psytogen:rules`, where a role a
service asks (`add service --access`) and a table's rule (`add table`) are
written, the imports they need as one block each. It registers the module at the
anchors `new` wrote (`// psytogen:modulePaths`, `// psytogen:routers`,
`// psytogen:router-imports`). A module of services, gateways, tables and
templates needs nothing more; one whose records have a history takes an entity,
its facts, fold, repository and create rule, from
[add entity](add-entity.md), which `add flow`, `add agent-type`, `add seo` and
`add read-model` need and name when it is absent.

*The anchors it registers at, and how every `add` inserts a line, are in
[the add commands](../topics/the-add-commands.md).*

See also: [the add commands](../topics/the-add-commands.md),
[exit codes](../topics/exit-codes.md).
