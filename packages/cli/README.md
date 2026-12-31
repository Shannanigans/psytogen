# @psytogen/cli

The `psytogen` command. It writes a project, a server on Fastify and tRPC with its Postgres and its React
clients, and grows it a part at a time, as the project's own code. It reads that code back as one map, checks
it against what the project declares, and says what a change means.

The project it writes holds it as a development dependency, so there it is `pnpm psytogen <command>`;
`pnpm psytogen --help` lists every command.

[Psytogen](https://psytogen.com) is one opinionated stack for building agentic systems in TypeScript. To start
a project, with Node 24, pnpm 11 and Docker:

```sh
pnpm dlx @psytogen/cli@0.14.0 new my-dispatch-app --client web --kind spa --base /
```

What it gives, and what is still untried, is in [the repository](https://github.com/Shannanigans/psytogen).

Its licence is the Functional Source License 1.1, with Apache 2.0 as its future licence (`FSL-1.1-ALv2`): the
file `LICENSE` in this package. The files Psytogen writes into your project have terms of their own, in
`GENERATED-FILES.md` beside it.
