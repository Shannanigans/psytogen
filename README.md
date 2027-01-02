# Psytogen

When agents write the code, what runs short is an engineer's understanding of what was built. Psytogen
is one opinionated stack for building agentic systems in TypeScript, on Fastify, tRPC, React, Effect and
Postgres, and what choosing one stack makes possible: every project is built the same way, so its routes,
tables, long jobs, agents and pages are read from the code and drawn on one map.

**What it gives.** Harnesses for agents, observatories for engineers.

- **A diff of what a change means.** `psytogen diff` compares the map at two commits: who may now reach
  what, which table is now written, which agent's tool no longer asks a person first.
- **A check.** `psytogen check` fails when the code and what a project declares of it no longer agree.
- **Commands that write the ordinary parts.** `psytogen add` writes a module, an entity, a route, a page,
  an agent or a deployment, with its tests, into the project, as the project's own code.
- **Long jobs that survive a restart.** A *flow* is a job written as named steps and waits. Each run
  records what it did in Postgres, so it goes on where it stopped, and a run can be traced, replayed or
  carried to a newer version. An agent is a flow that asks a model.

## The words the samples use

- **Entity**: one thing the system keeps track of, such as an order.
- **Fact**: a record of something that happened to an entity, never rewritten, though a person's text can
  be erased from it; an entity's facts are its history.
- **Service**: one piece of a module's logic, written once, which any surface can offer.
- **Surface**: a way in to a service, such as an HTTP route, a tRPC procedure, a command or an agent's tool.
- **Flow**: a function whose steps are recorded, so that it carries on after a crash or a long wait.
- **Journal**: the record of everything a flow has done, kept as facts.
- **Repository**: the functions of one entity's data; each reads it, or prepares a write the service commits.
- **Gateway**: a module's function that reaches a system outside the project.
- **Sighting**: one place in the code where something the map draws was found, such as a surface, a service or a flow.

## One change, read two ways

This change lets an agent refund an order by itself. It is two lines in two files:

```diff
-	agentTool(orderRefund, roleOf, { approval: true }),
+	agentTool(orderRefund, roleOf, { approval: false }),

-export const mayRefund = rule(hasRole(ADMIN));
+export const mayRefund = rule(signedIn);
```

`pnpm psytogen diff main agents-may-refund --format text` says what it does:

```text
~ modules.Order.flows["Order.triage"].approval["Order.refund"]: true -> false
~ modules.Order.flows["Order.triage"].approvers["Order.refund"]: "role:admin" -> "the person it acts for"
~ modules.Order.services.refund.admits: "role:admin" -> "signed-in"
differences: 3 · added 0 · removed 0 · changed 3
sightings: added 0 · removed 0 · deviations 0 → 0
```

The agent asked an admin before it refunded and now asks nobody, and what was an admin's to do is now
open to anybody signed in.

## The map, around one part

Before a coding agent changes a part, it can ask for that part's neighbours in place of reading files.
`pnpm psytogen map --format text --around service:Order.refund`, on the same project before the change:

```text
service:Order.refund
  module: Order
  description: Refunds an order, once.
  input: Schema.Struct({ id: Schema.String })
  admits: role:admin
  reads: Order
  writes: Order
  services: none
  gateways: none
  file: backend/src/modules/Order/services/refund.ts
surface:Agent.agent.send offers service:Agent.send
surface:Order.order.triageStart offers service:Order.triageStart
surface:Order.order.triageSend offers service:Order.triageSend
surface:Order.order.triageRun offers service:Order.triageRun
surface:Order.order.refund offers service:Order.refund
agent-tool:Order.Order.refund offers service:Order.refund
flow:Order.Order.triage offers its agent agent-tool:Order.Order.refund
service:Order.triageRun starts flow:Order.Order.triage
service:Order.triageStart starts flow:Order.Order.triage
service:Agent.send sends a message to flow:Order.Order.triage
service:Order.triageSend sends a message to flow:Order.Order.triage
entity:Order.Order stored in table:Journal.facts
repository:Order.append writes entity:Order.Order
repository:Order.load reads entity:Order.Order
service:Order.refund reads repository:Order.load
service:Order.refund writes repository:Order.append
```

The files to read and the tests that hold them follow. Without `--around` it is the whole project, and
`pnpm psytogen view` serves it as a page on your machine. Both outputs above were printed in a project
written by commands like those below, but for the refund, which was written by hand.

## Start a project

You need Node 24, pnpm 11 and Docker, which runs the project's own Postgres:

```sh
pnpm dlx @psytogen/cli@0.14.0 new my-dispatch-app --client web --kind spa --base /
cd my-dispatch-app
cp .env.example .env
docker compose up -d --wait
```

It is now on `http://localhost:5173`: a server, its database, sign-in and one React client. `--kind ssr`
renders the client's pages on the server, and with no `--client` there is none.

Then make it grow. The commands run on your machine, so install its packages there first:

```sh
pnpm install
pnpm psytogen add module Order
pnpm psytogen add entity Order
pnpm psytogen add flow Order.fulfil
pnpm check
pnpm psytogen view
```

Now see what a change means before you commit it. Commit what you have first:

```sh
git init
git add -A
git commit -m "A new project"
```

As written, anyone may create an order. In `backend/src/modules/Order/rule.ts`, let only somebody signed in,
and take `anyone` out of the file's imports:

```diff
-export const mayCreate = rule(anyone);
+export const mayCreate = rule(signedIn);
```

`pnpm psytogen diff HEAD :worktree --format text` prints:

```text
~ modules.Order.services.fulfilStart.admits: "anyone" -> "signed-in"
~ modules.Order.services.make.admits: "anyone" -> "signed-in"
differences: 2 · added 0 · removed 0 · changed 2
sightings: added 0 · removed 0 · deviations 0 → 0
```

One rule was changed, and two services follow it: `make`, which creates an order, and `fulfilStart`,
which starts its flow. To read one part and its neighbours, give `map --around` the part's full name, as
the map prints it: `pnpm psytogen map --format text --around entity:Order.Order`.

Where a command wrote a migration, `docker compose up -d --wait --force-recreate` applies it and starts
the server again.
`pnpm psytogen --help` lists every command, and `pnpm psytogen <command> --help` says how each is used.
The project's own `README.md` has its gates and its deployment, and its `CLAUDE.md` briefs a coding agent.

The project names Psytogen's packages at one exact version, and installs them from npm. To take a later
release, `pnpm psytogen project-upgrade --help` prints each step.

### Without npm

A project can hold the packages itself, so that it installs with no registry asked for them. Pack them from
this repository, then write the project beside the checkout, not inside it:

```sh
git clone https://github.com/Shannanigans/psytogen.git
cd psytogen
pnpm install
pnpm release 0.14.0
cd ..
node psytogen/packages/cli/dist/main.js new my-dispatch-app --client web --kind spa --base / \
  --psytogen psytogen/releases/0.14.0
```

They are then in its `vendor/psytogen/`, to be committed, and it needs the checkout no more. Next, start it
as above, from `cd my-dispatch-app`; every command there is the same.

## What is new and untried

Psytogen is young, and this is the first version made public. Its tests hold what is described here, but
these have not been tried outside them, or at all:

- **Deploying** has been walked on Railway alone, from macOS, by a script. No other host has been tried,
  nor the deploy commands from Linux.
- **xAI's models** have never been asked anything: the adapter has run against a stand-in alone.
- **More than one server.** Run one: limits are counted in one server's memory.
- **A restore onto a new database server**, and a collector of metrics and traces other than one on the
  same machine.
- **A version may change what the one before it wrote.** Each release says how to cross to it.

What a deployed project still leaves untried is listed at the end of the guide that `psytogen add deploy`
writes, `deploy/README.md`.

## Terms

Psytogen is under the [Functional Source License 1.1, with Apache 2.0 as its future licence](LICENSE)
(`FSL-1.1-ALv2`). In short, and the licence is what holds: you may use, change and share it for any purpose
but a commercial product or service that competes with it, and each version comes under Apache 2.0 two years after it
is made available.

The files Psytogen writes into your project are not under that licence's limit: [GENERATED-FILES.md](GENERATED-FILES.md)
has their terms.

The observatory's page, which `psytogen view` serves and `--format html` writes, has others' code built into
it: the page's script opens with the name, version and licence of each of those packages.

[SECURITY.md](SECURITY.md) says how to report a fault in security, and [CONTRIBUTING.md](CONTRIBUTING.md)
what help is taken.

## What is here

| | |
|---|---|
| [packages/](packages) | the seven packages; each one's `README.md` says what it is |
| [packages/cli/reference/](packages/cli/reference/README.md) | every command and topic, in full |
| [CLAUDE.md](CLAUDE.md) | the briefing for an agent, or a person, who changes Psytogen: its scripts, gates and rules |
| [site/](site/README.md) | Psytogen's website, a project these commands wrote |

To run a project of yours on this working copy while changing Psytogen, point the seven `overrides:` of its
`pnpm-workspace.yaml` at `link:<this checkout>/packages/<name>` and run `pnpm install`. Never commit that.
