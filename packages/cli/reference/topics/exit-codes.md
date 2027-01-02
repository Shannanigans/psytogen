# Exit codes

```text
Exit codes:
  0  check: no deviation; map: written (whatever the deviations);
     diff: written (whatever the differences); drift: compared (whatever
     it lists); new, add: files written, or
     every file already there; trace, history: written; versions: every
     version readable; end: the flow ended; resume: every retry recorded,
     or an agent type with none held; migrate: every instance migrated, or
     shown with no problem, or none of another version; backfill: every
     marked kind read, or none marked; refold: no row wrong, a cost row
     among them, or each corrected;
     reprice: nothing to correct, or all corrected; plan: the
     deploy may go ahead; eval: every case agrees with the committed result,
     or was accepted; view: stopped (Ctrl-C); board: written, or every byte
     already so; --help; --version
  1  check: at least one deviation; versions: a version its module's
     upcasters cannot read; eval: a case that differs from the committed
     result; resume: an agent type's held instance not resumed, or its run
     stopped once one was tried; migrate: a flow's instance not migrated, or
     shown with a problem, or its run stopped once one was tried;
     refold: a row wrong, not applied, or a journal it cannot be folded from;
     reprice: a cost that would change, not applied, or a call with an adapter
     and still no price;
     plan: open instances no server would run, their flow not left waiting, or
     that would go on by a changed flow's code, the change not named safe, a
     fact this code cannot read, or a migration of the database that failed
     before;
     view: a throw
  2  a usage error (new: a bad project name, a harness not in the table,
     no --psytogen in Psytogen's checkout, a release directory missing one of
     its seven tarballs or
     not packed from the build running new;
     add: a refused module name, a service not at backend/; add entity: a
     module not added, or not add module's; add
     ways-of-working: a root that is not a directory; add service: a
     refused module or service name, a module not added, an --access other
     than role:<name>, a role with --no-auth; add gateway: a refused
     module or gateway name, a module not added; add surface: a refused
     surface, service or role name,
     a module not added, a surface name declared on another binding,
     an option of another binding, an access other
     than anyone with --no-auth, --access on agent or command or other than
     role:<name> on mcp, a role on mcp with --no-auth, an --offers
     naming no service of the module, a procedure offering a service
     already there with no --kind, an agent's offer under another name
     than its service's, a --flow not <Module>.<agent type> or naming no agent
     type, a service named as a tool the agent type already offers, a project
     holding no providers/offers/offers.ts; on command, a command named
     index, package.json absent or not JSON, a declaration otherwise, a
     command file with no declaration; add flow: a refused flow
     name, a module not added or with no entity, a start, follow or
     signal key or declaration with no flow file,
     a declaration naming another thing or stating a field the map reads,
     a tool of a start's, follow's or signal's name, a taken alias;
     add eval: a refused module or flow name, a module not added, a flow
     whose file is absent;
     add migration: a refused module or flow name, --from absent or no
     version it names a file by, a module not added, a flow whose file is
     absent, the version the flow is at, an entry it did not write;
     add read-model: a refused name, --from or --kept absent, a --kept not
     one of the four or given twice, a refused table, an entity, a module
     or, but for inline, the flow worker absent, a declaration kept another
     way or in another table, settings without its helpers;
     add seo: a refused module name, a module not added or with no
     entity, no client, no client of a form a crawler reads, the flow
     worker absent, another module holding the sitemap, a name declared on
     another binding;
     add agent: an --access other than signed-in or role:<name>, no auth,
     the flow worker absent, a module Agent add agent did not write, its
     keys with no configuration.ts, or with it on another builder than
     --access names, a model held with no read model, settings without its
     helpers;
     add corpus: a refused module name or --dims, a module.ts it did not
     write or with no entity, a facts.ts without its four kinds, its read
     model with no retrieval.ts, a model held with no read model or
     mapping its tables, settings without its helpers, a prisma.config.ts
     with no // psytogen:prisma-config, add flow's refusals;
     add agent-type: the module Agent, no add agent, a refused model name, a
     module with no entity or holding no repository.ts or rule.ts, a flow
     add agent-type did not write, add flow's refusals;
     add provisioning: no auth, add surface --binding command's refusals;
     add gdpr: no auth, a module Acceptance it did not write, a model
     taking its tables or their names;
     add table: a refused module, name or table, a module absent or with
     no rule.ts, a model taking the name or table;
     add port: a refused module or port name, a module not added;
     add adapter: those, a refused adapter name, a port not added;
     add template: a refused module or template name, a module not added;
     add page: a refused name, path, --reads, --streams or access, no
     client, an entity undeclared or without get and follow, a
     flow without its start, follow or signal, a page declared under
     another name or stating a field the map reads, its path or url key
     taken, a client
     whose declared form has no client
     kind; --render absent for ssr, given for spa, or not one its --reads,
     --streams or access takes; new --client
     and add client: no name, form or base, a name or base refused, a
     form naming no client kind, the client declared of another form or
     base, a base another client holds, a client declared off
     clients/<name> or stating no form; add
     page: no --client where two or more are declared, or one naming
     none); an option given to a command that does not take it
     (below);
     --version given a command, --all without --help; an option no
     longer taken (--link-base, --live, --live-limit); map: an --around
     naming no part or two, or given --format html; trace, history, end,
     resume, migrate: a second argument; end: no --reason or an empty one, an
     empty --by; migrate: --before with --to, a --to that is no whole number
     of 1 or more, a --by that is no party id, --every beside a flow, --before
     or --to, --leave-waiting without --every; history, resume, view: a
     --by that is no person's party id;
     history: a --from naming no fact of the history, or given with
     --out; a
     service listing
     fastify or @psytogen/flow among its dependencies with no reader given
     or in its settings (check, map, diff, view, versions); an error from
     the extractor
     (a broken declaration, a missing psytogen.ts), from git (diff: a ref that
     names no commit, declarations the extractor cannot read), or from
     writing a file (new); trace, history: no database, a psytogen.ts in
     the working directory that cannot be read when its .env is looked for,
     a flow the journal does not hold, a journal that cannot be read, a file
     that cannot be written; versions: no database, a project that does not
     map, a journal that cannot be read; end: no database, a psytogen.ts in
     the working directory that cannot be read when its .env is looked for,
     a flow that cannot be ended (none recorded there, one that is over, one a
     worker is running), a journal that moved while it was read, a journal that
     cannot be read, nothing written; resume: no database, a project that does
     not map, a flow that is not held, a flow whose code lists no retry, a hold
     that moved while it was read, a journal that cannot be read, an agent
     type's run stopped before any instance was tried, nothing
     written; migrate: no database, a project that does not map, a flow whose
     code is not registered or will not load, an id the journal does not hold,
     an instance named alone that is refused or shown with a problem, a journal
     that cannot be read before any instance was tried, nothing written;
     backfill: an argument, no database, a project whose registrations will not
     load, a fact its module cannot read, a database that cannot be read, the
     pages before it kept; refold: an argument, no database, a database that
     cannot be read, the rows corrected before it kept; reprice: --apply
     without --reason or --reason without it, a --by without --apply or that
     is no person's party id, a --seq with no flow id or that
     records no cost, a --credits with no --seq, a time with no zone, no
     database, a project that does not map, an adapter that cannot be read, a
     flow the journal does not hold, a database that cannot be read, the
     corrections before it kept; plan: no database, a
     project that does not map or load, a --leave-waiting of no flow, a
     --stay-paused of no migration, a database or its migrations that cannot
     be read; eval: an unknown module or eval, a
     case that did not finish (an unknown point or change among them); view:
     a port taken, a --port outside 1 to 65535, a project that does not
     map, an --against beginning -, holding a space or a control
     character, or naming no commit; board: a brief whose front
     matter it cannot read, a file named with no state's prefix, a board with no
     Status board table, a file that cannot be read or written, the board
     untouched; drift: no recipe, a line of it that is no command, a
     recipe opening with no new, a later line that is no add, a line the
     command line refuses (new's release not this build's, an add naming a
     root of its own, among them); every command and --version, not
     --help: an install holding more than one build of Psytogen's packages
     (--help too where the command line cannot be loaded beside it);
     one line on stderr
  130, 143, 129
     diff, drift, eval: interrupted by SIGINT, SIGTERM or SIGHUP, its
     worktrees (diff) or its replay (drift) removed or its run ended (eval)
     first; view: ended by SIGTERM
     or SIGHUP (143, 129), the server closed first
```

An option given to a command that does not take it is refused, exit 2, in one
sentence for every command: `--<option> does not apply to <command>; it applies
to <commands>`, the command named as typed (`check`, `add flow`) and the
commands that take the option in the help's order, two joined by `and` and more
by commas and a last `and` (`--database does not apply to check; it applies to
trace, history, versions, end, resume, migrate, backfill, refold, reprice, plan
and view`).
`add` with no kind, or with a word naming none, takes no option and is named
`add`. Of two or more such options the first typed is named, and the refusal
comes before anything else the command reads, its arguments among them.
Which options a command takes is stated once, in its record under
`packages/cli/src/commands/` (its `options`); `--help`, with `--all` or
without, and `--version` are answered before any command is read.
