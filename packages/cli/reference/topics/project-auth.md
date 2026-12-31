# A project's auth

A generated project's parts with auth; the briefing keeps a short bullet and
points here.

- The schema, with auth: better-auth's four tables are its models `User`,
  `Session`, `Account` and `Verification`, as `auth:generate` writes them,
  and Auth's own `ApiKey` (`@@map("apiKey")`: id, userId, name, hash, optional
  expiresAt, createdAt), which holds only the SHA-256 hex of each issued key;
  the second migration, `00000000000001_auth`, creates them.
  Before it is built, the server compares `backend/prisma/migrations/` with the
  migrations `_prisma_migrations` records as applied
  (`backend/src/modules/Journal/migrations.ts`): each not applied is one stderr
  line, `database: migration <name> is not applied`, then
  `database: run pnpm --filter ./backend db:deploy`, and the start is refused,
  exit code 1;
  a database it cannot reach is one line naming it, then
  `database: run docker compose up -d --wait`.

- Auth: better-auth, in `backend/src/modules/Auth/`, over Prisma's client
  (`prismaAdapter`).
  Its tables are the schema's four models, made by `db:deploy`, and on each
  integrated test's database by the helper.
  A field better-auth should return is listed under `additionalFields` in
  `auth.ts`, then `pnpm --filter @<name>/backend auth:generate` writes it into
  the schema, keeping every field, relation and model added by hand, and
  `db:migrate --name <name>` migrates it;
  a field it does not list is the project's own, read through `prismaClient()`.
  `auth:generate` runs `backend/src/modules/Auth/generate.ts`, which reads the
  root `.env` through `loadEnv` alone, never `backend/.env` or
  `backend/.env.local`, and refuses as the server's start does, in one line,
  exit 1, never a stack (`checkStart`); it prints `auth: the schema is written`
  or `auth: the schema is up to date`, and each column that refuses every
  insert better-auth makes as one more line, `auth: Column "<field>" on table
  "<Model>" is required but Better Auth never writes it, …`, exit 0.
  Built, the server's instance compares the generated client with its options
  and logs `Prisma schema mismatch` and what is missing;
  it reads no database.
  Its options are `authOptions` in `auth.ts`, whole: every instance, the
  server's, the command runner's and `auth:generate`'s, is built from them
  (`createAuth`), so a setting made there, `advanced.database.generateId`
  among them, is the one each reads.
  Their `databaseHooks` hold each write better-auth makes to its four tables,
  a row made or changed (a sign-up, `update-user`, a session, an account, a
  verification), to what the store can hold: a field whose text holds U+0000
  or a surrogate with no partner, at any depth (`@psytogen/flow`'s
  `unstorableIn`, the one check a service's input is held to), is refused
  before the write, 400,
  `{ code: "UNSTORABLE_TEXT", message: "the user's name holds U+0000, which
  the store cannot hold; next: give it without U+0000" }`, nothing written and
  nothing logged. Two writes pass by the hooks, holding no caller's text: a
  session ended by its `expiresAt`, and a lock better-auth names by a user's
  id. Text inside a field's object is named by its keys (`profile.links.0`).
  Its config follows [the environment](project.md)'s rule, each value an
  export at `// psytogen:config` in `env.ts`, read with `readConfig`, named in
  `.env.example`, commented, none set there: `BETTER_AUTH_SECRET`, the secret
  sessions are signed with (`authSecret()`, a `Redacted`: it prints
  `<redacted>` and is unwrapped only where better-auth is handed it), under
  `NODE_ENV=development` with none or empty better-auth's own development
  secret, and spaces alone refused, since the project reads them as none and
  better-auth would sign with them: `auth: BETTER_AUTH_SECRET holds spaces
  alone, which the project reads as none and better-auth reads as a secret by
  itself; next: unset it, or set one from openssl rand -base64 32`; anywhere
  else required, and refused at the start, one line and no stack, naming the
  variable and never its value, when it is
  better-auth's development secret (known by its SHA-256, which better-auth's
  source publishes) or shorter than 32 characters, better-auth's own minimum:
  `auth: BETTER_AUTH_SECRET is better-auth's published development secret and
  NODE_ENV is <it>: only NODE_ENV=development, as pnpm dev sets it, takes it;
  next: set a new one, from openssl rand -base64 32`;
  `BETTER_AUTH_SECRETS` and `AUTH_SECRET`, which better-auth reads as secrets by
  itself (the first in place of `BETTER_AUTH_SECRET`, the second where none is
  given), are refused under every `NODE_ENV` wherever the library is built (the
  server's start, a command that asks for it, `auth:generate`) when either holds
  any value but the empty one, from the shell or `.env`, naming each and never
  its value: `auth: BETTER_AUTH_SECRETS is set, which better-auth reads as a
  secret by itself, past the checks BETTER_AUTH_SECRET is held to; next: unset
  it and set BETTER_AUTH_SECRET alone`; a session better-auth signed with
  either's value no longer reads once that value is unset: its user signs in
  again, and its row stays in `session` until it expires;
  `BETTER_AUTH_URL`, the public origin a browser opens (`baseUrl()`), under
  development the server's own address on `PORT` with none or empty, so an
  empty `PORT` is `http://127.0.0.1:3000`, required anywhere else, and there
  refused at the start unless it begins `https://`, which
  makes the session cookie `Secure`, or its host is a loopback one
  (`localhost`, `127.0.0.1`, `[::1]`): `BETTER_AUTH_URL is not https:// and
  NODE_ENV is <it>: the session cookie is Secure only over https; …`; a value
  that is no `http://` or `https://` URL, `localhost:3000` among them, is
  refused under every `NODE_ENV`, `BETTER_AUTH_URL is set but not read: it is
  no http:// or https:// URL; …`.
  better-auth's own choices by `NODE_ENV` are set from the rule: its rate limit
  on under every `NODE_ENV` but `development` (better-auth's own default is on
  under `production` alone), and its origin and CSRF check on everywhere
  (better-auth's default turns them off under `NODE_ENV=test` or `TEST`).
  A procedure built from `protectedProcedure`, or a route with
  `onRequest: [requireSession]`, reads `signed-in` on the map, read from the
  code: the builder's definition in `backend/src/providers/procedures/trpc.ts`,
  the hook's in `backend/src/modules/Auth/hooks.ts`.
  Both refuse a caller with no session, one whose session has ended among them,
  401 in the same words, `NOT_SIGNED_IN` beside the builder, the project's to
  change: a page says them ([its clients](project-client.md)).
  Every read of the session goes through one reader,
  `app.sessions.getSession(request)` (`backend/src/modules/Auth/sessions.ts`),
  asked once for each request, which answers the signed-in user's id and role
  alone:
  the tRPC context, both hooks, the MCP provider and a server-rendered page's
  caller.
- How long a person stays signed in: a session lives for seven days,
  better-auth's default, and one read when a day or more of them is gone is
  given seven days more, so a person who comes back within the week stays signed
  in, and one away for longer signs in again. `session.expiresIn` and
  `session.updateAge` in `auth.ts`, in seconds, change the two. A sign-in with
  `rememberMe: false` lasts a day at most and is never renewed.
  better-auth moves the session's date and answers its cookie anew: the reader
  keeps that cookie against the request, and the hook `sendRenewed`,
  beside it in `sessions.ts` and mounted once in `app.ts`, sends it on that
  request's own answer, as better-auth gave it, whatever the surface: a typed
  call, a route, a server-rendered page, the MCP provider, a refusal. A surface
  added later needs nothing. A cookie the answer sets itself is sent too, and in
  the renewed one's place where it is the same, so a sign-out still signs out.
  An answer that carries a session's cookie, better-auth's own among them, is
  kept by no shared cache, which would hand the session to whoever asks next:
  unless its `cache-control` says `private` or `no-store`, it is sent
  `no-store, no-transform` in its place, that once.
  A follow's stream sends it as it opens, its headers going out once; its
  session is read then alone, so none is renewed while it runs, and the page's
  next request, or the follow opened again, carries the next. A page left open
  on a follow so keeps its person signed in.
  A request with no session sends none: a forged or ended cookie, a write from
  an origin not trusted, another site's page; nor does a key. A cookie is
  written to no line of the server's output.
- An address is proved before it signs in:
  `emailAndPassword.requireEmailVerification` in `auth.ts`. A sign-up makes no
  session; it sends the address a link of better-auth's own token, good for an
  hour (`LINK_LASTS`, `letters.ts`), kept in no table. It is built from
  `BETTER_AUTH_URL`, never from a request's `Host`, or from the page the client
  named, `callbackURL`, where that is on an origin sign-in trusts: a client's
  `/verify-email`; with no page named, `/verify-email` on `BETTER_AUTH_URL`.
  The page asks for the password the account was made with and sends both to
  `POST /api/auth/confirm-email` (`confirm.ts`), `token` and `password`, since
  opening a link shows only who reads the address, not who signed up with it: a
  mail scanner, or the address's owner opening a stranger's sign-up, proves
  nothing. It answers 200; 401 to a password that is not that account's; 400
  to a link past its hour or whose sign-up another took the place of. It takes
  three tries in ten seconds from one network, as sign-in does. The library's
  own route, which proves by the link alone, is off (`disabledPaths`): it is
  also how the library changes an address, which nothing generated does, so a
  project that turns `changeEmail` on needs a page of its own for that. A link
  makes no session, and one used again changes nothing. A client's `/sign-up`
  says to look at the email, and `/verify-email`, as the sign-in page does by a
  link to it, asks for another (`send-verification-email`).
  A sign-up waits until it is confirmed: its account holds an address not proved
  and a password alone, and was never signed in to, so it owns nothing: whatever
  a person owns they made signed in or by a key. The next sign-up with that
  address takes its place, a new account with its own id, name and password and
  a fresh link, answered as any is, and the links and role of the one before go
  with it. So whoever signs up first with an address that is not theirs keeps
  nobody out of it and never signs in to it, whichever of the two confirms, and
  in whichever order. Any other account is never changed by a sign-up: one whose
  address is proved, one holding a key, a session, ended or not, or another
  means of sign-in, one last active on a day after it was made. Where such an
  account is not proved, the server says so as it starts: set `emailVerified`,
  in the table `user`, for an address you know to be its person's. Two sign-ups
  at once with one address are taken one after the other by one server, a silent
  one passed after ten seconds (`TURN_LASTS`, `turns.ts`).
  Whoever asks learns of no address. A sign-up with a known one answers as a new
  one does, status and body; where the address is proved it writes nothing, and
  its owner is told by an email with no link in it. The password's hash is
  worked out either way and no answer waits for an email; a new address costs
  its rows' writing besides. A sign-in with the right password of an address not
  proved is answered as a wrong password, 401, *The email or the password is
  wrong, or the address is not confirmed yet*, since whoever just signed up with
  a known address would else be told it is known (`handler.ts`). An email quotes
  no name the person gave, who may be a stranger writing to that address.
  What else signs in: a key, on a route, a typed call or the MCP provider, is
  asked nothing of its holder's address, since only a signed-in person or a
  shell issues one. No social sign-in is configured. A user `auth.provision`
  makes counts as proved: whoever runs it has a shell and vouches for the
  address, and the first admin signs in before any email can be sent. It takes
  the place of a sign-up waiting with that address, as the next sign-up would,
  so a stranger's keeps no operator out. No generated code changes an address.
- A forgotten password is replaced by a link in an email. A client's
  `/reset-password`, which the sign-in page links to, asks for the address
  (`request-password-reset`), and the link opens the same page, which asks for
  the new password and sends it with the link's token to `reset-password`. Both
  are better-auth's own, its token among them: random, held in `verification`
  as its hash alone, good for an hour (`LINK_LASTS`), and once, since the row
  is deleted as the password is written and only whoever deleted it writes one.
  A new password the library refuses, one too short, leaves the link good. A
  link used or past its hour is answered 400, `INVALID_TOKEN`, and the page says
  so and offers another.
  The link is built from `BETTER_AUTH_URL`, never from a request's `Host`, or
  from the page the client named, `redirectTo`, where that is on an origin
  sign-in trusts and its path ends in `/reset-password`; what follows the path
  is dropped. The token is in the fragment, after `#`, which a browser sends to
  no server, so no access log holds it. The library's own route from a link to a
  page, `GET /reset-password/<token>`, answers 404.
  A reset ends every session of the account, every key it issued and every other
  reset link it was sent, since whoever knew the old password may have signed in
  and issued a key, which would outlive it. It ends them before the password is
  written and again after: where the first fails, the answer is 500, the
  password is as it was and the link still works; where the second does, the new
  password holds and only a session or key made in between may stay, which
  another reset ends. A sign-in with the old password under way as it is written
  is waited for and its session ended, and a `change-password` under way takes
  its turn before it, within one server. Neither is waited for past ten seconds
  from its start (`TURN_LASTS`, `turns.ts`): the log says so once a minute, the
  reset goes on, and one still under way then writes neither session nor
  password but is answered 503, `TOOK_TOO_LONG`. A reset is passed so too, by
  the next, and its link still works if it had not been used up. A write the
  database had been sent before, and did not answer, may still land. So a
  program that calls with a key of theirs needs a new one, as the email and the
  page say. It does not end what the account did or made, a flow it began or a
  follow already open until that closes, nor an account linked at another
  service, where a project has added one: end those in `endAccessOnReset`
  (`auth.ts`). It makes no session: the person signs in. Asking for one ends
  nothing.
  Only an account whose address is proved is sent a link. One not proved is told
  by email to sign up again, which takes the place of the sign-up before it: its
  account may be a stranger's, and what they named and gave with it. So a reset
  never proves an address, and no account is open both to a reset and to being
  replaced by a sign-up. A link that confirmed an address goes on confirming it,
  with whatever password is then the account's, and changes nothing.
  An account with no password, one being erased or one of a sign-in service
  alone, is sent nothing, and a reset under way makes it none.
  Whoever asks learns of no address: the answer is the same, and waits for no
  email. The library asks the store more of an unknown address than of a known
  one, which many askings at once would show in the time; so each is answered as
  for that address with `.invalid` after it, which nobody holds, and its own is
  looked for after the answer, one at a time (`handler.ts`): one the database
  leaves silent is passed after the same ten seconds. The library's log line,
  *Reset Password: User not found*, would be of every asking and is left out
  (`auth.ts`); its others are written. An address is sent five of these an hour,
  whoever asks, kept for them alone out of its twenty emails: as many sign-ups
  as anybody makes take none of the five, and a stranger who asks for the
  owner's gives the owner a link that works, so neither keeps an owner out for
  longer than a link lasts. A reset link names the account and not the address:
  a project that turns `changeEmail` on deletes the account's rows of
  `verification` as the address changes.
- Email leaves by the port `Auth.mail` ([add port](../commands/add-port.md)):
  `ports/mail.ts`, whose `send` takes `to`, `subject` and `text`, and whose
  `ready`, asked as the server starts, dies naming the setting where no message
  could be sent. `AUTH_MAIL` names its adapter. `development`, under
  `NODE_ENV=development` when unset, sends nothing and prints the message on the
  server's output, its link too, and is refused under `production`. `resend`
  makes one request to Resend's web API, with no package of its own, by
  `RESEND_API_KEY` and `MAIL_FROM`, an address Resend has verified, and gives it
  ten seconds (`TIMEOUT`). Another service is `psytogen add adapter
  Auth.mail.<name>`, its two members blank until you write them, its
  settings read as it is made. Outside development the start is refused, one
  line, when `AUTH_MAIL` is unset or names no adapter, or a setting of the
  adapter is missing.
  An email that is not sent fails no request: the person sees what everybody
  sees and asks for another; the server's log says once a minute at most
  `refused: an email was not sent: Resend answered 403 validation_error; …`, or
  that it was not reached or did not answer in time, and never the address, the
  message or its link. It is not tried again. One address is sent five emails an
  hour at most at the asking of one network (`MOST_AN_HOUR`, `letters.ts`; an
  IPv6 address counts by its first 64 bits) and twenty at everybody's
  (`MOST_FROM_ALL`), five of those twenty by resets alone (`KEPT_FOR_RESETS`)
  and so fifteen by the rest, counted in the server's memory for 10,000
  addresses, the earliest forgotten first: past either nothing is sent, a
  sign-up takes no other's place, nor past as many places taken, the answer is
  the same and the log says so. So a stranger on one network cannot stop an
  address's owner from confirming it; one with three or more can, for as long as
  they go on, and signs in to nothing by it. Auth's service `sendMail` sends
  them, which no surface offers; code of the project's own that sends one calls
  `post` of `letters.ts`, naming who asked for it as the network it counts.
- The day a person was last active, `lastActive` on their account, a day in
  UTC: the last on which a request was let in as theirs, by their session or a
  key of theirs. A read counts as a write does, and so do a follow opened, a
  call an agent makes with their key, and one then refused, by its rule or past
  the account's cap, since they were there. It is not the day they last signed
  in: a session lasts for days. Not counted: a visitor, a session that has ended
  or a key revoked, a request another site's page sent, which has no session,
  one its address's cap refused before any session was read, a static file, a
  command run `--as` them, what an agent does by itself, and what an admin does
  to their account, which is the admin's day.
  A new account's is the day it was made; it is never null.
  That reader keeps it: the account's row, read with the session or the key,
  says the day held, and only where that is before today does the request run
  Auth's service `markActive`, one statement that never moves a day back, so the
  first requests of a day write once between them and the rest write nothing.
  Today is by the server's clock, in UTC. The write waits for nobody holding the
  account's row, and one that fails fails no request: a line on stderr, `auth:
  the day user <id> was last active is not kept, …`, names why, and their next
  request tries again. better-auth's own `get-session`, a page asking who is
  signed in, has read the account itself, so the day is kept from its answer and
  nothing is read twice; its other calls, sign-in among them, keep none.
  `quietSince(day, { after, limit })` (`backend/src/modules/Auth/activity.ts`)
  answers the people last active before `day`, never on it, their id and day,
  longest quiet first, a page at a time by the index on that column; `next`, on
  a full page, is the `after` of the one that follows, an item whole, since the
  person an id names may be back, or gone, by then. `isQuiet(id, day)`
  answers it of one person; a period of
  [its GDPR support](project-gdpr.md) runs from this day. No surface offers
  either. The day goes with the account's row.
  better-auth answers a person their own day in `get-session`, and refuses it in
  a sign-up or `update-user`, as it does `role`.
- A browser signs in from `BETTER_AUTH_URL`'s origin or one of
  `BETTER_AUTH_TRUSTED_ORIGINS` (comma-separated, each a whole origin, no
  wildcard; unset or blank under `NODE_ENV=development`, each client's own dev
  server on its port, `http://localhost:<port>`, the export `<NAME>_PORT`
  `DEV_SERVERS` in `auth.ts` lists, read with `readConfig` (a value not a
  number is refused, `<NAME>_PORT is set but not read`), and none elsewhere),
  and under `NODE_ENV=development` alone from the server's own address under
  `localhost` and `127.0.0.1` too (`trustedOrigins()` in `auth.ts`).
  A session is honoured on a write only from one of those: a request other than
  `GET`, `HEAD` or `OPTIONS` carrying the session cookie and an `Origin` not
  listed is read as having no session, so a signed-in procedure answers
  `UNAUTHORIZED` and a hooked route 401, and the server writes one stderr line
  naming the origin and the path;
  list the page's origin in `BETTER_AUTH_TRUSTED_ORIGINS`.
  A caller that is not a browser sends no cookie, or no `Origin`; it presents
  no session token: `auth.ts` configures no plugin of better-auth's, so no
  answer carries one in a header, and a bearer is a key.
  Auth issues its own keys: `issueKey`, `listKeys` and `revokeKey` in
  `backend/src/modules/Auth/services/`, written by the first MCP tool, asking
  `mayIssueKey` (`isOwner`) and
  `mayHoldKeys` (`anyOf(isOwner, hasRole(ADMIN))`) in Auth's `rule.ts` with
  `{ owner: <user id> }`. `issueKey` takes `{ user, name, expiresAt? }`,
  `user` the id `--as` names again, since `mayIssueKey` admits the key's
  owner alone, and answers `{ id, name, expiresAt, key }`
  once; only the key's hash is stored. `listKeys` takes `{ user, before?,
  limit? }` and answers that user's keys newest first, a page at a time by
  cursor in the form of every list (`backend/src/modules/Journal/page.ts`:
  `items`, each `{ id, name, createdAt, expiresAt }` and never a hash, and
  `next`, the `before` of the page after, on a full page), read by `keysOf`;
  a `before` naming no key of that user, another user's key among them, is
  refused `not found`, `before names no key of this user, so the page after
  it is not known`, next `read the newest page again`, the same words to its
  owner and to an admin. A request with `Authorization: Bearer
  <key>` and no cookie is matched by that hash on the flow store and is its
  holder or no session, better-auth never asked, so a session token sent so is
  none; a key beside a cookie is ignored (the cookie's session wins); a
  key on `/api/auth/get-session` is not a library session. That first MCP tool
  writes with them the commands `auth.issueKey`, `auth.listKeys` and
  `auth.revokeKey` offering those services
  ([add surface](../commands/add-surface.md)); how a project hands the secret
  to its outside client is the project's own.
  A role (a module's rule asks it, `hasRole(<ROLE>)`, `<ROLE>` a constant of
  `backend/src/providers/procedures/roles.ts`, listed in `ROLES`, and `admin`,
  which a module's default read rule admits and which answers a generated
  flow's `retry`; never a surface's gate) is the user's `role`, which
  better-auth's own routes never set (`input: false`). It is changed only by
  `setRoleOf`, which given an email alone changes nothing and answers the
  account holding it (its id, when it joined, whether it holds a session now,
  its role), since whoever signed up with an email holds it before proving it
  theirs, and gives no role to one whose address is not confirmed; given that
  account's id too it changes the role, by statements staged and committed
  together, which keeps the last user holding `admin` (every admin locked, `FOR
  NO KEY UPDATE`, in the order of their ids before the others are counted: a
  change of role waits on that lock, a new session's row does not); an admin's
  change stages one before them, which locks the admins the same way and
  refuses the change unless its caller is among them, so an admin demoted while
  their call runs is refused as it commits.
  Every other write of a person holding a role, by a run that asked who calls,
  is asked again as it commits: Auth's `callerStatement`, `SELECT 1 FROM "user"
  WHERE id = <id> AND role = <role> FOR SHARE`, refused `forbidden`, `the caller
  no longer holds the role <role>`, next `call it again`, is the caller
  statement of the store the server opens (`index.ts` hands `callerStatement`
  through `mountStore`, and the worker's `openStore` uses it) and
  the command runner's, so a write of a person whose role is taken away while it
  runs is refused, and a change of their role waits for a write already under
  way; it locks the caller's own row, shared, so two calls of one person never
  wait on each other. `setRoleOf`'s first statement asks its caller itself
  (`{ caller: true }`), in its place. That statement and the guard name
  `admin`, as `maySetRole` does: a rule widened past `admin` needs them
  widened with it, or its other callers are refused at the commit. `psytogen
  add provisioning` writes the two ways to give it: from a shell,
  `pnpm command auth.provision role <email> <role>`, offering Auth's service
  `provision`, which asks no rule, run once to see the account and again with
  its id, `role <email> <role> <id>`, to give the role; and
  Auth's service `setRole`, which an admin alone may run, `null` taking a
  role away, by the same two calls, the second with the account's `id`,
  offered by the command `auth.setRole` run `--as <admin id>`.
  It writes beside them Auth's service `users`, which an admin alone may
  run: the users newest joined first, a page at a time by cursor, each
  their id, role and join and never a name, email, key or session, offered
  by the command `auth.users`, which the observatory's Users screen runs
  ([add provisioning](../commands/add-provisioning.md)).
  No generated code deletes a user, and better-auth's own deletion route is
  off (`user.deleteUser` unset): nothing keeps the last admin against a
  deletion, so a project that turns it on, or deletes a user in code of its
  own, keeps one itself.
  Email sign-up is open, since a first run needs its first user and a new user
  reads nothing of anyone else's;
  `emailAndPassword.disableSignUp` in `auth.ts` closes it.
  The map reads the mount's two routes, `GET` and `POST /api/auth/*`
  (`handler.ts`), as better-auth's ([readers](readers.md)): `anyone`, as every
  route with no hook, the library deciding inside who may sign up and sign in
  (sign-up closed, sign-in stays open, so they stay `anyone`); reading and
  writing Auth's four tables through the library; never `write-by-get`. Its
  handler is read for the one library call alone: code added beside it is
  not read.
  The mount sends an answer whose type names JSON with every `token` key
  removed, at any depth, so a page's script reads no session token from a
  body: sign-up's, sign-in's and `change-password`'s own, and the session's
  in `get-session`, `list-sessions` and `update-session`
  (`revoke-session`, which takes a session's token, is left to a client
  holding one from elsewhere).
  It copies every header the library answers; with none of its plugins on, none
  carries a session token
  ([a project's MCP provider](project-mcp.md)).

- Modules and tables: every table of the schema belongs to one module, named in
  its `tables` (`backend/src/modules/<Module>/module.ts`): a model no module
  lists is `table-unowned` at the schema file, and a table two modules list is
  refused.
  `psytogen new` wrote `Journal` (`backend/src/modules/Journal/`: the facts
  table, its repository functions and, from the first flow, what the worker
  runs on), the provider `Offers` (`backend/src/providers/offers/offers.ts`,
  the offers every surface runs its service through) and `Auth`
  (`backend/src/modules/Auth/`: better-auth's four tables, Auth's `apiKey`, the
  code that mounts it, the service `me`, which asks Auth's `mayAskMe`
  (`rule(signedIn)`) before it reads, and its procedure `auth.me` in Auth's
  `router.ts`, and Auth's `rule.ts` holding who may ask `me` and who may issue
  and hold keys).
  A module `psytogen new` or a `psytogen add` writes is the project's own from
  then on, to change as it needs: a command recognises its own output on a
  second run and never regenerates a file the project changed.

- The server's security: `backend/src/wiring/server/security.ts`, the project's
  own to change, which `buildApp` (`backend/src/wiring/server/app.ts`) mounts
  first, so every route answers under it; its test, `security.test.ts`, needs
  no database and, alone among the generated tests, writes that file's values
  out itself, where the others read a value from the file that states it: a
  security default changed by accident fails it, and a deliberate change edits
  the test with the file. CORS, through `@fastify/cors` 11.4.2 (in
  `backend/package.json`): a page on another origin may call the server from a
  browser and read its answers only when `corsAllows(origin)` admits that
  origin, one of `trustedOrigins()` (`backend/src/modules/Auth/auth.ts`), read
  at each request, the list sign-in and the session reader use, so an origin is
  allowed in one place, `BETTER_AUTH_TRUSTED_ORIGINS` (a value the root `.env`
  gives counts). In development that list's default trusts each client's own dev
  server on its port, so a page served there may read the server's answers, as
  it may already sign in and write with the session.
  An allowed origin is answered with `credentials: true` (the session cookie),
  the methods `GET`, `HEAD`, `POST`, `PUT`, `PATCH` and `DELETE` (every method a
  route of the project may use), the request headers `content-type` and
  `authorization` (a JSON body, a bearer token) and no `maxAge` (each browser
  keeps its own): its preflight is answered 204 naming it, and an `OPTIONS` from
  it with no `Access-Control-Request-Method` 400.
  A preflight or a call from any other origin is answered naming no origin, so
  the browser hands its page nothing.
  A request with no `Origin` (a caller that is not a browser: an MCP client,
  `curl`, another server) is answered with no CORS header.
  The plugin answers a preflight in its own hook, before any route runs: a hook
  of the project's own written to do it would make `psytogen check` read every
  route without a hook of its own as access unread.
  Every answer carries the content-security policy `default-src 'self';
  script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline';
  object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors
  'none'`: everything from the server's own origin alone, no `<object>` or
  `<embed>`, no `<base>`, forms posted to the server alone, and no page of any
  origin may frame it.
  The policy is `contentSecurityPolicy()` of `backend/src/providers/csp/csp.ts`,
  the provider `Csp`, which `security.ts` imports for the headers and an `ssr`
  client's web provider for its pages, so neither imports the other; its test,
  `csp.test.ts`, writes the policy out as `security.test.ts` writes the headers.
  `contentSecurityPolicy({ nonce, hashes })` adds `'nonce-<nonce>'` and each
  `'<hash>'` to `script-src` and `style-src`, for a page whose inline scripts
  and styles carry the nonce or are named by their digests (a server-rendered
  client's pages: the nonce for a page no shared cache may keep, the digests
  for one rendered at build or one a shared cache may keep).
  An inline `<script>` or `<style>` element, or a script or stylesheet from
  another origin, is refused until a source admits it, so markup an attacker
  manages to write into a page does not run as the user; a source added to
  `script-src` or `style-src` (another origin, `'unsafe-inline'`) admits it for
  whatever an attacker can write into a page as well.
  `style-src-attr 'unsafe-inline'` admits a `style` attribute (React's
  `style={…}`), which can restyle an element but never run code; deleting that
  line refuses them, and every server-rendered `style={…}` with them.
  Three more headers go beside it: `x-content-type-options: nosniff`, so a
  browser takes a response's type as sent and never runs a text it guessed was a
  script; `referrer-policy: same-origin`, so a link to another site sends it no
  address of this one's pages, which may hold an entity's id; and
  `x-frame-options: DENY`, the frame refusal of a browser that reads no
  `frame-ancestors`.
  A route's own value of any of the four wins over the file's (a server-rendered
  page's policy, naming its nonce or its digests).
  A tRPC answer's own `Vary: trpc-accept, accept` replaces the `Vary: Origin`
  CORS sets: harmless as written, since no tRPC answer carries a cache header; a
  project adding cache headers to a tRPC `GET` answered to more than one origin
  adds `Origin` to its `Vary` there.
  Left out on purpose: `upgrade-insecure-requests` (a browser may upgrade the
  development server's `http://` requests), a report endpoint (the project has
  none) and `Strict-Transport-Security` (it commits a domain to HTTPS; the
  host's TLS front sets it).

- The server's errors: a request that fails on the server is one stderr line,
  written by `buildApp` (`backend/src/wiring/server/app.ts`, the project's own
  to change).
  A tRPC call whose error's status is 500 or more, each call of a batch its own
  and a subscription's stream after it opened too:
  `trpc: <query|mutation|subscription> <path> failed <CODE>: "<error>";
  user <id>` (`no user` without a session).
  A route that threw and is answered 500 or more:
  `http: <METHOD> <path> failed <status>: "<error>"`, the path without its
  query.
  `<error>` is the error's message, or its name where it has none, then its
  causes' the same way, five deep, the first line alone, at most 300
  characters, written as a JSON string (`errorLine`,
  `backend/src/providers/procedures/trpc.ts`, which the MCP server's line
  shares); no input, body, query, header or stack is written.
  An error answered below 500 (a refusal, an unknown procedure or route) writes
  nothing.
  The lines are the same in production.

- `pnpm dev` — every package's `dev` at once
  (`pnpm -r --parallel --if-present dev`): the server's, under
  `NODE_ENV=development`, where each auth value left unset takes its
  development value and a `BETTER_AUTH_SECRET` of spaces alone is refused in
  one line before it listens, and each client's that has its own.
  `pnpm build` — every package's `build` (`pnpm -r --if-present build`): each
  client's.
  `pnpm start` — the server for a host, `NODE_ENV=production`
  (`pnpm --filter @<name>/backend start`), serving each client's build under its
  base;
  as under any `NODE_ENV` but `development`, it refuses to start without
  `DATABASE_URL`, `BETTER_AUTH_SECRET` or `BETTER_AUTH_URL`, naming each at
  once before it is built, never falling back to the compose database or
  better-auth's development secret, which it refuses even when set, as it does
  a secret shorter than 32 characters, each one line and no stack before it
  connects to the database (`requireAuthConfig` in `checkStart`); given a
  secret better-auth itself refuses, it writes `auth: <better-auth's line>`
  and stops before it listens,
  exit 1;
  it listens on `PORT` and `HOST` (3000 on `127.0.0.1` unless set);
  behind a proxy, `TRUST_PROXY` makes the forwarded address, host and scheme the
  visitor's, the address better-auth's rate limit keys sign-in attempts by
  (the mount sets it as `x-client-ip`, read through `@psytogen/flow`'s `ipOf`;
  a request whose connection closed before its address was read is answered
  400 with one line, better-auth never asked)
  and the journal counts a caller who is not signed in by (`ADDRESS_STARTS`
  and `ADDRESS_SIGNALS`, [limits](project-limits.md)): without it every
  visitor has the proxy's address, and they share one allowance.
  `.env.example` names each.
