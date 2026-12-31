# `psytogen add service`

## Usage

```text
  psytogen add service <Module>.<name> [--access role:<name>] [--stream] [root]
                                   add a service to a module, which any surface
                                   offers in one line

add service:
  <Module>.<name>       the module, as add module took it, and the service's
                        name: a lower-case letter, then letters and digits, at
                        most 32; no word JavaScript reserves, nor service or
                        refuse
  --access role:<name>  the role its caller must hold: its run asks the
                        module's rule for it before anything else, refusing
                        any other caller, so every surface that offers it, an
                        MCP tool and an agent's tool among them, answers only
                        such a person. signed-in and anyone are a surface's
                        gate (add surface --access), refused here; a role
                        needs auth
  --stream              its answer a stream, for a subscription to offer
  root                  as add module; default "."
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

```text
  The service's file, backend/src/modules/<Module>/services/<name>.ts: one
  service({ name, description, input, run }) of @psytogen/flow bound to the
  name, a placeholder answering the id it is given ({ id }, its input
  { id: string }), sent once as a stream with --stream. With a role, its
  name at // psytogen:roles and listed in ROLES at // psytogen:role-list in
  backend/src/providers/procedures/roles.ts and
  its rule, holds<Role>, at // psytogen:rules in the module's rule.ts, each
  while absent, and the service's test beside it, holding its refusal of
  any other caller. A service already there is skipped, never changed.
  Refused and printed as add module.
```

`add service <Module>.<name> [--access role:<name>] [--stream] [root]` adds one
service to a module: one piece of the module's logic, written once and offered
by any surface in one line (`add surface <Module>.<surface> --binding
trpc|http|mcp|agent --offers <name>`, `--kind` on `trpc`). Its file is
`backend/src/modules/<Module>/services/<name>.ts`, exporting one
`service({ name, description, input, run })` of `@psytogen/flow` bound to the
service's name; nothing declares it, the map reads it from its code
([the service layer](../topics/the-service-layer.md)).

What it writes is a placeholder the module's logic replaces: it answers the id
it is given, `{ id }`, its input `Schema.Struct({ id: Schema.String })`, the
one schema every surface offering it decodes by; with `--stream`, a stream that
sends `{ id }` once, for a subscription (`add surface … --kind subscription
--offers <name>`). Its run is `Effect.gen(function* () { … })`, every
service's one form ([the service layer](../topics/the-service-layer.md)), here
yielding no step yet, which the project's `biome.json`, as `new` writes it,
allows in a service's file under `backend/src/modules/*/services/` alone, its
tests not (Biome's `useYield` off there). Its run reaches the module's records
through the repository functions it imports (`../repository.ts`, which `add
module` writes), asks the module's read rule (`../rule.ts`) for the caller
before it reads one, and refuses with `refuse(reason, next, kind?)`, which each
surface answers in its own form by its kind: a refusal naming none, or
`forbidden`, a typed call `FORBIDDEN`, a route 403, a command exit 1; `not
found`, `conflict`, `invalid` and `unavailable` as [the service
layer](../topics/the-service-layer.md) says; an MCP tool an error and an
agent's tool unavailable whatever the kind; each with the refusal's reason and
what to do next.

With `--access role:<name>` its run asks the module's rule for the role before
anything else, `if (!holds<Role>(yield* Caller)) return yield* refuse(…)`,
refusing any caller it does not admit in the words beside the rule,
`HOLDS_<ROLE>_REFUSED`, `this service is for a person holding the role
<name>`, next `ask an admin for the role`: a role is asked in a service's rule
alone, so every surface that offers it answers no wider, an MCP tool (whose
access is its endpoint's) and an agent's tool (which runs for the person who
started the conversation) among them ([access](../topics/access.md), *A rule, in
its words*). The role is the procedure provider's name for it, `roleConstant`
(`ADMIN` for `admin`, `BILLING_MANAGER` for `billingManager`), written at
`roles.ts`'s `// psytogen:roles` and listed in `ROLES` at
`// psytogen:role-list` while absent; the rule, `export const
holds<Role> = rule(hasRole(<ROLE>));` with `HOLDS_<ROLE>_REFUSED`, is
inserted at the module's `rule.ts`'s `// psytogen:rules` while absent, the
role's name joined to its import at `// psytogen:role-imports` (where the file
imports no role, one import at `// psytogen:imports`) and `hasRole` and `rule`
to its `@psytogen/flow` import at `// psytogen:rule-imports`, each while absent.
`signed-in` and `anyone` are refused: they are a surface's gate. A role needs
auth: in a project with no sign-in (`--no-auth` or `--no-server`), refused,
`--access role:<r> needs auth: this project has no sign-in (no
backend/src/modules/Auth/hooks.ts), so a service names no role`. A role is
refused in a module with no `rule.ts` (`Journal`), naming the file, nothing
written. A role's words, `HOLDS_<ROLE>_REFUSED`, are no other rule's:
every other rule is `may<Act>` with `<ACT>_REFUSED`, so a rule a later
command writes (`mayMessage` with `MESSAGE_REFUSED` for the role `message`)
never meets them. A role whose name in `roles.ts` would be the list of roles
or a rule's words (`roles`, `refused`, `createRefused`) is refused, as every
command taking a role refuses it.

With a role, the service's test is written beside it,
`services/<name>.test.ts`: the service run as nobody, a signed-in person
holding no role and one holding the role answers whoever the rule admits and
refuses any other in `HOLDS_<ROLE>_REFUSED`'s words. With none, no test file is
written for a service: each surface that offers it writes its own, the
procedure's and the route's asking its builder or hook. A
service of the name already there is skipped, never changed; `written 0 ·
skipped 1`. The name is refused when it is a word JavaScript reserves or a name
the service's file binds besides it (`service`, `refuse`). Refused and printed
as `add module`.
