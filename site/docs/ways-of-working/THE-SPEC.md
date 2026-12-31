# THE SPEC

**How a thing is meant to work, as of a date.** A spec describes a feature or a whole product: its data
schemas, its types, its flows, whatever a builder needs to see it whole. A [plan](THE-PLAN.md) is often
drawn from one.

---

## What a spec is, and is not

⭐ **A spec is never a description of the system as it stands.** Before the build it describes a system
that does not exist. After the build it describes what was intended on the day it was last edited. The
system as it stands is read from the code and from the documents the code is held to.

So a spec makes one claim about itself, and only one:

```
Last updated: YYYY-MM-DD
```

That line is the only required part. There is no status, no "current", no "superseded". A reader weighs
a spec by its date.

---

## Form

One file, `docs/specs/<slug>.md`, at the level it describes: a feature or the product. No prefix, since
a spec has no state to carry. Its sections are whatever the subject needs; none is required.

**It may be edited at any time**, by anyone the owner asks, and the date moves with the edit. Nothing
obliges anyone to keep it in step with the code, and nothing happens to it when a plan or an arc closes.

---

## How it is used

- A plan or a charter built from a spec **cites it with its date** (*"the billing spec as of
  2026-01-15, §3"*), so a later edit of the spec does not silently change what was asked for.
- A brief states its own facts and its own fix. ⛔ *"As the spec says"* is not a step: the brief quotes
  what it needs, because the spec may have moved.
- Where a spec and the code disagree, neither is wrong by that alone. If the difference matters, it is
  a question for the owner or a brief, not a defect of the spec.

---

## How it fails

- A spec read as the truth about the running system.
- A status word in a spec.
- A brief that points at a spec instead of stating its facts.
- A rule that every change must update a spec: the cost is paid on every brief and the spec is still
  out of date.
