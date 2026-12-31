# @psytogen/mapper

It reads a Psytogen project's code and declarations into one map of its routes, services, tables, flows, agents
and pages, checks one against the other, and compares the maps of two commits. A project's own declarations
are written with it.

It is a part of Psytogen, installed with a project that Psytogen writes, and is not meant to be used alone.

[Psytogen](https://psytogen.com) is one opinionated stack for building agentic systems in TypeScript. To start
a project, with Node 24, pnpm 11 and Docker:

```sh
pnpm dlx @psytogen/cli@0.14.0 new my-dispatch-app --client web --kind spa --base /
```

What it gives, and what is still untried, is in [the repository](https://github.com/Shannanigans/psytogen).

Its licence is the Functional Source License 1.1, with Apache 2.0 as its future licence (`FSL-1.1-ALv2`): the
file `LICENSE` in this package. The files Psytogen writes into your project have terms of their own, in
`GENERATED-FILES.md` beside it.
