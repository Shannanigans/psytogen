# `psytogen add policies`

## Usage

```text
  psytogen add policies [root]      add the policies a project puts to its
                                   people, which anyone may read

add policies:
  root                  as add module; default "."
  Writes the module Policies: policies.ts, one example policy, its text
  policies/terms/1.md, registry.ts, rule.ts, the service read, offered as
  the public tRPC query policies.read, and their tests. A second run writes
  nothing. Refused, writing nothing: no server, a Policies module this command
  did not write, an anchor missing. Takes no option
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

`add policies [root]` gives a project the policies it puts to its people: its
terms, a notice, a consent. It needs a server and no sign-in. It ships no
legal text: `policies/terms/1.md` says that it is an example, and the last
line the command prints says to replace it, to set the day it holds from in
`policies.ts`, and how to show it on a page.

What the module holds, how a version is added and what `read` answers:
[a project's policies](../topics/project-policies.md). A page of a client
showing one: [`add page --policy`](add-page.md).
