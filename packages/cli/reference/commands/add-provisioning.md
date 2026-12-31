# `psytogen add provisioning`

## Usage

```text
  psytogen add provisioning [root]
                                   add the commands that make a user and
                                   give a role, and their services

add provisioning:
  root                  as add module; default "."
  Writes Auth's service provision
  (backend/src/modules/Auth/services/provision.ts and its test), its
  gateway credential (backend/src/modules/Auth/gateways/credential.ts) and
  the command auth.provision offering it
  (backend/src/modules/Auth/commands/provision.ts, its test, and
  backend/test/integrated/Auth.provision.test.ts); inserts maySetRole and
  SET_ROLE_REFUSED at
  // psytogen:rules in Auth's rule.ts (which psytogen new writes with the key
  rules), as add service inserts a role's rule; Auth's service setRole
  (backend/src/modules/Auth/services/setRole.ts, its test, and
  backend/test/integrated/Auth.setRole.test.ts); the command auth.setRole
  offering it, as add surface --binding command --offers writes one; Auth's
  service users (services/users.ts, its test, its read Auth/users.ts and
  backend/test/integrated/Auth.users.test.ts), mayListUsers at
  // psytogen:rules and the command auth.users offering it; and, with the
  first command, the runner. A role is given in two steps:
  pnpm command auth.provision role <email> <role> shows the account holding
  the email and gives nothing; the same with [<id>], that account's, gives it.
  Refused, writing nothing, with no backend/psytogen.ts, as add surface is;
  on a project written --no-auth: add provisioning needs a project with
  sign-in: this one was written --no-auth, so it has no users to
  provision; where Auth's rule.ts is absent; and where it holds no single
  anchor the insertion needs, naming it. A second run writes nothing.
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

`add provisioning [root]` writes the two ways a role is given: the command
`auth.provision`, which makes a user and gives a role from a shell, whoever
has a shell and the database running it, as they could write the table; and
Auth's service `setRole`, which an admin alone may run, in the application.

A role goes to an account, in two steps. Whoever signed up with an email last
holds it until it is proved, and may not be its owner. Given an email alone,
either way changes nothing and answers the account holding it: its id, the day
it joined, whether it holds a session now and its present role. Given that id
too, it changes the role. Whether the account is the person meant is asked of
them, outside the application: the day they joined, or the id, which `GET
/api/auth/get-session` answers them once signed in. An account whose address is
not confirmed is given no role by either way, on neither call, since a stranger
may have made it: its owner confirms it, or signs up again, which takes that
account's place ([a project's auth](../topics/project-auth.md)). Whether an
account ever signed in is not known: a session's row goes when it is signed
out. An id that is not the email's account, or an email nobody holds, is
refused and nothing is written. Both ways are Auth's `setRoleOf`, the one
function that changes a role; no role waits for an email nobody holds yet. The
first admin signs up, confirms the address and is given `admin` from the shell
in the same two steps, or is made by `auth.provision user <email> admin`, which
makes the account itself, its password the operator's to hand over. A sign-up
waiting with that email, a stranger's perhaps, makes way for it; it is refused
where any other account holds the email.

Auth's service `users` lists the users a page at a time, newest joined
first: its read `usersPage` in `Auth/users.ts` selects each user's `id`,
`role` and `createdAt` (answered `joined`) and nothing else, never a name,
email, image, key or session, ordered by `"createdAt"` then `id`, both
descending, after the user its `before` names (the `next` of the page before,
a user's id, as every generated read's cursor is), at most `limit`, 1 to 50,
20 when none is given. It asks Auth's `mayListUsers`, `rule(hasRole(ADMIN))`,
before it reads, and refuses everyone else in one set of words,
`LIST_USERS_REFUSED`, whichever surface runs it: an agent's tool offering it
runs for the person the agent acts for, so the agent reads no more than they
may. `pnpm command auth.users --as <admin id> '{"limit":50}'` runs it; the
observatory's Users screen reads it so ([view](view.md)). A cursor naming no
user is refused, not found, the page after it not being known. The table
holds no index on `("createdAt", id)`: each page sorts the users.

`auth.provision` offers Auth's service `provision`, which asks no rule: whatever
runs it may make any user and give any role, so a surface offering it offers
that. The map draws the command offering `Auth.provision`, the service admitting
`anyone`, reading `account`, `apiKey`, `session` and `user` and writing
`account` and `user` through Auth's repository functions `unprovedOf`, `addUser`
and `setRoleOf` and its gateway `credential`; `diff` shows each when it changes.
A surface the engineer adds offering it (`add surface Auth.<name> --binding trpc
--offers provision --kind mutation`, or an MCP tool) is drawn with the access
its binding states and the service's `anyone`; to offer it under a rule, write a
service that asks one and calls it. The command's own test,
`commands/provision.test.ts`, fails when a file of `backend/src` other than a
test imports the command, save Auth's commands registry, or imports that
registry, save the command runner's.

`pnpm command auth.provision user <email> [<role>]` makes a user through the
service: its gateway `credential` takes from the sign-in library its password
lengths, an id for each row (its `generateId`) and its configured hasher's hash
of the password; `addUser` stages the `user` row and its `credential` account,
`accountId` the user's id, the rows better-auth's own sign-up writes, committed
together or not at all, in place of a sign-up waiting with the email
(`unprovedOf`) and refused `conflict` when any other user holds it; no session.
Its address counts as proved ([a project's auth](../topics/project-auth.md)), so
it signs in at once, where a sign-up's waits for its link. A user made so
bypasses the library's create hooks: its `databaseHooks`, a plugin's hooks and
`user.validateUserInfo` never run, so a project that adds one runs that work in
`provision` itself. `Auth.provision.test.ts` holds the rows and the hash's form
equal to those of a user the library's sign-up makes, so an upgrade that changes
either fails. The password is read from standard input only: typed at the
prompt, which is shown once nothing typed is, or piped in; an argument or a
variable is never read. `pnpm command auth.provision role <email> <role>` shows
the account holding the email, and the same with its id after the role, `role
<email> <role> <id>`, gives it the role, the service run with no password,
through `setRoleOf` alone, on the store the runner hands every command
(`io.store`): it never builds the sign-in library. The email is lowercased and
checked before anything is reached. A role must be one of `roles.ts`'s `ROLES`.
A role is changed only by Auth's `setRoleOf`, given an id, by statements staged
and committed together at the service's commit: the user's row read by id and
email, refused `not found`, `the account named does not hold <email>`, when
there is none; where a role is given and not taken away, its address confirmed,
refused `conflict` when it is not; and the update, refused `conflict` when it
would take `admin` from the last user holding it, every admin locked in the
order of their ids before the others are counted, so two such writes to two
users at once leave one admin and refuse the other, and two to one user both
land.

Exit 0, on standard output, `auth.provision: ` then `made <email>, id <id>,
holding the role <role>` or `holding no role`; or, given no id, two lines,
`<email> is held by the account <id>, joined <YYYY-MM-DD>, signed in now` (or
`not signed in now`)`, holding no role` (or `holding the role <role>`), and `no
role is given yet; if that account is the person meant: pnpm command
auth.provision role <email> <role> <id>`; or, given the id, `<email>, id <id>,
now holds the role <role>`. Exit 1, on standard error: `a user already holds
<email>; to give them a role: pnpm command auth.provision role <email> <role>`;
`no user holds <email>; make one: pnpm command auth.provision user <email>
<role>`; `the account named does not hold <email>; run it with the email and no
id, to see which account holds it`; `the address <email> is not confirmed, so
the account may be a stranger's; its owner confirms it by the link the sign-up
was sent and its password, or signs up with it again on the site, which takes
that account's place; then give the role`; `<email> is the last user holding
the role <admin>; give it to another user first`; another refusal its commit
meets, `<reason>; <next>`; or, for anything thrown, one line: the last line of
the error's message and of each of its causes, then its code. Exit 2: the
usage, `user <email> [<role>] makes a user, its password read from standard
input; role <email> <role> shows the account holding the email, and role
<email> <role> <id> gives that account the role`; `the second argument is not
an email; ` then the usage; `the third argument is not a role of roles.ts's (`
the roles joined by `, ` `); ` then the usage; `no password was read from
standard input; type it at the prompt, or pipe it in`; `the password must be
<min> to <max> characters`. Nothing it prints holds the password, its hash or a
secret, nor an argument it refuses. A password typed as an argument is refused,
but it has already reached the shell's history and pnpm's echo of the command
line: change it.

It runs where the server's environment is, a deployed project's in the
operator's shell ([a project's deployment](../topics/project-deploy.md)):
outside development the runner needs `DATABASE_URL`, as every command does, and
the `user` form the sign-in library's two, `BETTER_AUTH_SECRET` and
`BETTER_AUTH_URL`, each refused in one line naming it when unset; the library
is built, and its database client connected, only when a command first asks for
it, by `signInLibrary()` or by `credentials()`, which `credential` calls: the
`user` form asks both, as does any command running `provision` with a password.
The `role` form and `auth.setRole` build none, so they need neither. The server
hands `credential` its own library's lengths, ids and hasher alone
(`credentials` in Auth's `library.ts`), registered at the top of its entry,
which the project's `biome.json` keeps out of Biome's React domain with all of
`backend/`; `signInLibrary()` there still throws. Before any command runs, the
runner names on standard error the database it opened, `command: using the
database <name> on <host>:<port>`, so a run against another `DATABASE_URL` than
meant (the shell's, else the root `.env`) is seen before a password is typed
([a project's commands](../topics/project-commands.md)).

Auth's `rule.ts`, which `psytogen new` writes, already holds who may issue and
hold keys (`mayIssueKey`, `mayHoldKeys`); `add provisioning` inserts
`maySetRole` and `SET_ROLE_REFUSED` at `// psytogen:rules` while absent, and
keeps those key rules.

Auth's service `setRole` takes `{ email, role, id? }`, `role` a role of
`ROLES` or `null`, which takes the user's role away; an input with no `role`
does not decode. Whatever surface offers it, it asks `maySetRole` in Auth's
`rule.ts`, `rule(hasRole(ADMIN))`, before anything else, and refuses any other
caller `giving a user a role is for an admin`, next `ask an admin to give it`,
its kind `forbidden`; then a role `ROLES` does not list, `invalid`, `the role
given is not one of this project's (` the roles joined by `, ` `)`, next `give
one of them, or null to take the role away`, naming nothing it was given; then
it lowercases the email and runs `setRoleOf` with the caller's id. With no `id`
in the input that reads the account and answers `{ given: false, email, id,
role, joined, signedIn, next }`, `role` its present one, or refuses `not
found` an email nobody holds; with one it stages the change, answering its
three refusals in their words: `forbidden`, `the user giving the role no
longer holds the role admin`, next `ask an admin to give it`, when the caller
holds `admin` no longer as the change commits (an admin demoted while their
call ran); `not found`; and `conflict`. It then answers `{ given: true, email,
id, role }`, the email as the table holds it and the role it now holds. An
admin may give or take any user's role, their own among them while another
user holds `admin`; the last user holding `admin` keeps it.

The command `auth.setRole` offers it
([add surface](add-surface.md)'s `--binding command --offers` form):
`pnpm command auth.setRole '{"email":"<email>","role":"<role>"}' --as <admin
id>` shows the account, and the same with `"id":"<id>"` in its input gives the
role, `"role":null` taking it away; it runs as the user `--as` names, the role
read from the `user` table; exit 0 with the answer as one line of JSON, a
refusal `setRole: <reason>; next: <next>` on standard error with its kind's
code, 1 for `forbidden`, `not found` and `conflict`, 2 for `invalid` and for an
input that does not decode. On the command line the user is named, not signed
in: whoever has a shell and the database may name any admin, as they could
run `auth.provision`. `psytogen add surface Auth.<name> --binding trpc|http|mcp
--offers setRole` offers it as a procedure in Auth's `router.ts`, a route in
its `routes.ts` or an MCP tool, as on any module, the session its caller. An
agent type of any module is offered it as any service, `psytogen add surface
Auth.setRole --binding agent --flow <Module>.<agent type>` writing
`agentTool(authSetRole, roleOf, { approval: true })`, the agent type asking the
starter before each call (`{ approval: false }`, written by hand, runs at the
model's choice: `setRole` writes, so the compiler takes no line without one).
Either runs for the conversation's starter, their role read when it runs, so
`maySetRole` must admit the starter.

Its unit test, `setRole.test.ts`, runs it on a store with no database, where a
staged statement is neither run nor refused: it holds the refusals, and that
an admin is admitted, never that a row is written. `Auth.setRole.test.ts`
writes on Postgres: through a route behind `requireSession` and one with no
hook, and through the command with and without `--as`, nobody and a user who
is not an admin refused in the rule's words, nothing written, an admin's call
with no id answered the account, nothing written, and the one naming it
written; a role not in `ROLES`, an email nobody holds, another account's id
and the last admin refused, the rows unchanged; an admin taking their own role
while another holds `admin`; an admin demoted before their call commits
refused, whatever they ask, whether the demotion committed first or while the
call waited on it; and two admins removing each other at once, one change
landing and the other refused, one admin left.
