# A project's MCP provider

A generated project's MCP provider, which serves the project's tools; the
briefing keeps a short bullet and points here. An agent type calling another
MCP server's tools does so through a gateway
([add gateway](../commands/add-gateway.md), `--mcp`), on the same SDK's
client, `@modelcontextprotocol/client`, at the server's version.

- MCP: the module `Mcp` in `backend/src/wiring/mcp/`, in the layer `wiring`,
  serves every tool in its `tools.ts` on `POST /mcp`, mounted in
  `backend/src/wiring/server/app.ts`; each tool,
  `tool({ name, service, approval })`, runs the service of a module it
  offers for the request's caller (`ran`, in
  `backend/src/providers/offers/offers.ts`, `source: "mcp"`), never the router,
  listed by the service's description and its input's schema, by which the
  MCP library decodes a call's input once.
  `Mcp` declares its route and every tool in its `surfaces.ts`, a tool as
  `<key>_<name>Tool` (the module whose service it offers declares none). The
  map reads the tools from `tools.ts`, the file `mcp.ts` imports them from, and
  each tool's reads and writes through its service; no setting names it, and a
  tool written there by hand and declared nowhere is an `undeclared-surface`.
  `POST /mcp` reads what its tools offer together.
  `tool()` takes its service as `serve` does, whole: a service whose answer is
  a stream is no tool's, and naming one fails the typecheck.
  Its package, `@modelcontextprotocol/server@2.3.1`, is written into
  `backend/package.json` by the first tool;
  `pnpm install` installs it.
  With auth the endpoint needs a session: without one it answers 401 and lists
  no tool.
  A client that is not a browser presents an Auth-issued key as
  `Authorization: Bearer <key>` with no cookie: the session reader matches its
  hash on the flow store and answers that user; revoked or expired, 401. A
  session token is never handed to it (no answer of `/api/auth/*` carries one,
  in a header or a JSON body) and, sent as a bearer, is no session, 401
  ([its auth](project-auth.md)). The
  first tool also writes Auth's key services and `pnpm command auth.issueKey`,
  `auth.listKeys` and `auth.revokeKey` offering them
  ([its auth](project-auth.md));
  how the project gets that secret to the client is its own.
  A tool's access is the endpoint's, `signed-in` with auth; its line is
  `tool({ name, service, approval })`, `approval` demanded by the typecheck
  where its service writes or sends (as `agentTool`), `add surface` writing
  `true`, and none for a module's `get` as `add flow` writes it, a read.
  The server lists each tool with MCP's tool annotations from that mark:
  none is `readOnlyHint: true`, `true` is `readOnlyHint: false` and
  `destructiveHint: true`, `false` is `readOnlyHint: false` and
  `destructiveHint: false`, and no other field.
  The annotations are hints a client may ignore: the client does the asking,
  and the server holds no call.
  A role is asked in the rule of the service a
  tool offers, never on its line: `psytogen add surface <Module>.<name>
  --binding mcp --access role:<name>` writes the service asking the role in
  the module's `rule.ts` (`holds<Role>`), as `psytogen add service --access
  role:<name>` does, refused by the service before anything else whatever
  surface offers it, so the tool answers only such a person and is drawn
  `signed-in admits role:<name>`, never narrower than it answers.
  A client that is not a browser sends no `Origin` and meets no CORS rule
  (`backend/src/wiring/server/security.ts`, [a project](project.md)).
  Sign-in and sign-up are stricter for one such client: Node's built-in
  `fetch`, which sends a browser's `Sec-Fetch-Mode: cors` and no `Origin`, is
  refused there, 403 `MISSING_OR_NULL_ORIGIN`, until it sends
  `Origin: <BETTER_AUTH_URL>`, the server's own origin (or one listed in
  `BETTER_AUTH_TRUSTED_ORIGINS`); `curl`, which sends neither header, is
  answered.
  A browser's MCP client on an origin that file allows may send `content-type`
  and `authorization`; MCP's own headers (`mcp-protocol-version`,
  `mcp-session-id`) are added to its `allowedHeaders` by hand when such a client
  is wanted.
  A service's refusal is answered inside a 200, marked `isError`, its text
  `<reason>; next: <next>`, the same whatever its kind (a tool's error is
  read by a model, and MCP gives a tool's error no code); a write another
  landed first is such a refusal too (`STALE`, [the service
  layer](the-service-layer.md)), never the server's failure.
  A service that fails on the server is answered the
  same way with the message a call the server failed is answered with: the
  function `answered` of `backend/src/providers/procedures/trpc.ts`, the
  project's own to change, which answers none under every `NODE_ENV` but
  `development`; the
  failure is one stderr line, `mcp: tool <name> (service <service>) failed:
  "<error>"` and, with auth, `; user <id>` ([a project](project.md), *The
  server's errors*).
  Input a tool's schema refuses, an unknown tool and an unknown method are
  answered by the MCP library, each a caller's own, and write nothing.
  A tool's service runs as a request from the address the request came from,
  so the flows it starts and the signals it sends are counted as every
  surface's are; a call past one of the journal's caps is answered an error
  in the cap's words, never as the server's failure, and writes no stderr
  line ([limits](project-limits.md)).
  Its tests: `backend/src/wiring/mcp/mcp.test.ts`, one text with auth or
  without, and, with auth, `backend/test/integrated/mcp.test.ts`, which holds
  the 401 a caller with no session is answered.
