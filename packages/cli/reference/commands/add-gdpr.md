# `psytogen add gdpr`

## Usage

```text
  psytogen add gdpr [root]          add GDPR support to a project with
                                   sign-in: who accepted which policy

add gdpr:
  root                  as add module; default "."
  Writes the module Acceptance: its entity, one stream a person; the
  services accept, withdraw and owed, each a tRPC procedure of a signed-in
  person; the read model acceptances, its two tables, their migration and
  its list, an admin's; an admin's erasure.erasePerson, which erases a person
  whole; a person's own request to be erased, its table and the flow
  Erasure.walk, which erases each when it is due, and the flow worker where
  the project has none; erasure.exported, which hands a person their data, and
  exportPerson, an admin's; each client's page accept, which asks a person
  for the terms they owe, and my-data, where they save their data, change a
  consent and ask to be erased, linked from its home page; their tests; and
  the briefing's bullet. Runs add policies first where the project has no
  Policies module. A second run writes nothing. Refused, writing nothing: no
  server, no sign-in (psytogen new --no-auth), an Acceptance or Erasure module
  not its own, one of its tables another model's, an anchor missing. Takes no
  option
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

`add gdpr [root]` is run by a project whose people's data the GDPR covers. A
project that never runs it holds none of this, and `psytogen check` says
nothing of it: the map shows the module `Acceptance` where it was run, and
`diff` prints the module added.

It writes the record of who accepted which policy, and of a consent withdrawn
or declined, and the one check that holds a person to it: who owes an
acceptance is refused what needs a sign-in, code `POLICIES_OWED`, and is a
stranger elsewhere. For each client it writes the page `accept`, at
`<base>/accept`, where they are asked ([a person is
asked](../topics/project-gdpr.md#a-person-is-asked)), and the page `myData`,
at `<base>/my-data`, where a person has what is theirs ([a person's own
page](../topics/project-gdpr.md#a-persons-own-page)); run `add client` later
and that client has both too, the same files and lines. A client holding a
page of its own of either name or path refuses the command, nothing written.
The home page's link to `myData` goes in at that page's anchors; where they
are gone the page is left as it is, and the link is printed to add by hand. In
a project with no client, showing them what they owe is the project's, by
`acceptance.owed`. The example terms `add policies` writes are in force and
ask acceptance, so from this command on every signed-in person, an admin too,
is refused so until they accept.

It also writes the module `Erasure`, whose service `erasePerson` erases a
person whole, whose `exported` hands a person their data and whose
`exportPerson` hands it to an admin, all three by one list, `holdings.ts`; the
two functions each `add table` table the project has is erased and read by; and
the request a signed-in person files for their own erasure, which the flow
`Erasure.walk` carries out once a waiting period is over. The period is
`waiting` in `backend/src/modules/Erasure/deps.ts`, 14 days as written, and
the walk looks every hour, `every` there. Once a day the walk also keeps the
periods stated in `retentions.ts`, how long a kind of data stays once its
person has gone quiet, of which it writes none
([its periods](../topics/project-gdpr.md#data-kept-no-longer-than-stated)),
and takes what an erasure left in a flow that is over since.
What no erasure reaches is said in [the store](../topics/the-store.md).

What the module holds, its rules and what each service answers:
[a project's GDPR support](../topics/project-gdpr.md). The policies
themselves: [a project's policies](../topics/project-policies.md). The read
model is written by [`add read-model`](add-read-model.md), so its row, its
list and its rebuild are as every other's; run `db:generate` and `db:deploy`
after the command, as the lines it prints say.
