---
area: "*where in the tree*; the arc's name and code when it is in one"
type: Feature / Bug / Fix / Tech debt / Design
priority: High / Medium / Low
status:
responsible: "*the person answerable for the brief*"
working:
outcome:
from: "*where it came from: the ruling it rests on, a desk item, a finding*"
identities:
notes: "*One line on what it makes true; BLOCKED BY if anything.*"
---

# A sentence stating the thing that will be true

> # ⚖️ OWNER — YYYY-MM-DD
> **Owner:** *"The owner's words, verbatim."*
>
> BLOCKED BY: **nothing** — *or the brief that gates this one.* · From: *where this brief came
> from — a desk item, the owner's words, a finding, an arc charter (with its arc code).*
> ATTEMPTS: 1 — *how many tries this brief gets before it stops for a person; one unless the owner says more.*

<!-- At close, the REVIEWER writes the close block ABOVE this line, renames the file done--, runs
`psytogen board` and makes one commit, per THE-BRIEF.md:
> # ✅ CLOSED — YYYY-MM-DD · delivered by <agent>, reviewed by <reviewer>
> **Delivered.** …
> **Gates (reviewer-run, YYYY-MM-DD).** <gate>: <files / tests, what moved and why> · …
> **Deviations accepted.** …
> **Not run.** …
> **Desk — found, not fixed.** ⑴ … ⑵ …
-->

## Why

*One paragraph, plain. What is wrong, who it hurts, and what the person sees. If the owner said it,
quote them.*

## What is wrong, as facts about the tree (verified YYYY-MM-DD)

| Where | Today | Goes |
|---|---|---|
| [`file.ts:NN`](../../path/to/file.ts#LNN) | *what the code does now* | *what it will do* |

*Every row verified by opening the file on the stated date. A row that was inferred says so.*

## The fix

1. *Step, naming the file and the shape it leaves.*
2. *…*
3. ⛔ *What is explicitly NOT changed — a schema, a contract, an oracle — and how that is proven
   (e.g. "`git status --short` on these files prints nothing").*

## Acceptance

1. *A check answerable yes/no by running something.*
2. *…*

## Gates and falsifiers

- *Each project gate (as named in `CLAUDE.md`), with its baseline counts taken live before the change,
  and the instruction to quote what moved and why.*
- *A live proof where the brief asks for one — and the instruction to say "not run" if it cannot be.*
- **Falsifier:** *the result that would prove this brief's premise wrong. If nothing could trip it, the
  run measures nothing.*
- ⛔ No `git add` / `commit` / `stash` / `checkout`; outside the footprint only by the widening rule.

## Footprint

| File | Change |
|---|---|
| `path/to/file.ts` | *what changes* |

*Outside this table only by the widening rule of THE-BRIEF.md: obviously correct, low effort and high
value is done and named in the handoff; anything less sure is a finding, not a fix.*

## ⛔ Out of scope

- *What this brief deliberately does not do, and where that work lives instead.*
