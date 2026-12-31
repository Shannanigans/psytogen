# Arcs — grouping briefs into chartered programmes

An **arc** groups a set of related [briefs](../briefs/README.md) under one charter with a companion
ledger, so a multi-brief change has a single authority, a stated theme, an explicit dependency order,
and a living record. Briefs stay the unit of *work*; an arc is the unit of *intent*.

The two skeletons live in [ways-of-working](../ways-of-working/README.md) — one copy, so they cannot
drift:

- **[THE-LINEAR-ARC.md](../ways-of-working/THE-LINEAR-ARC.md)** — a **fixed brief sequence executed
  whole**. Use when the machinery is KNOWN and the order is KNOWN (most build work).
- **[THE-FORGE-ARC.md](../ways-of-working/THE-FORGE-ARC.md)** — a **recursive discovery loop** that
  drives a live document to dispatch-grade and builds nothing. Use when there is an open design
  question needing a measured or reasoned verdict before anything is built.

**Pick by the work:** known machinery, known order ⇒ **linear**; open question needing a verdict
before a build ⇒ **forge**.

## Every arc

| Arc | Form | Home | Subject |
|---|---|---|---|

*Row format, when the first one lands:* `[Name](<prefix>--<slug>/CHARTER.md)` · LINEAR / FORGE · `arcs/` ·
chartered date + the owner's words · brief codes and order · one paragraph on what it makes true. A row holds no
state: an arc's state is its row under *Arcs in flight* on the [briefs board](../briefs/README.md), which leaves
it when the arc is done or dropped; the arc's ledger keeps the dated log of its moves.

## Authoring an arc

1. `docs/arcs/<prefix>--<slug>/CHARTER.md` — copy the LINEAR (or FORGE) template and fill in every section. The
   directory's prefix moves as [THE-BRIEF.md](../ways-of-working/THE-BRIEF.md)'s *Naming and status* says, `wip--`
   on the start word.
   **A charter that drops a section is defective by construction.** Fill the checklist at the bottom
   and keep it in the charter.
2. `docs/arcs/<prefix>--<slug>/LEDGER.md` — the companion ledger, created **with** the charter: a yield table
   (one row per brief or loop, all OPEN at creation) · a living checklist block per brief · a **desk**
   section for findings that are not builds · a drop ledger. No silent caps.
3. Write each brief the arc owns as a normal file in `docs/briefs/`.
4. Link the arc from the [briefs board](../briefs/README.md) and from the [roadmap](../ROADMAP.md),
   and point each brief row the arc owns back at the charter with its code.
5. **The charter itself is double-checked before the start word** — by an agent who did not write it,
   by execution where feasible. Record the check's date and verdict in the charter header.
6. The owner's **start word** dispatches the whole arc. From then on the loop in §6 (linear) or §7
   (forge) runs to the exit gate without returning to the owner, except on a break condition.

## What the form rests on

Authority quoted and dated · a theme · tier-labelled inputs with gate-in conditions front-loaded · a
brief table with a BLOCKED-BY column · the arc loop (draft → independent double-check by execution →
execute → review → close → next on continue conditions) · the living checklist · the fixed discipline
list · the exit gate · the companion ledger created with the charter.

The gates are the ones named in `CLAUDE.md`; the test suite and the governing documents are read and
never edited; an inventory is never a requirements list.

⬜ *The project's own standing disciplines go into §7 of the linear template as they are ruled.*

**Commits are the lead's, one at each brief's close.** The rule is baked into both templates so no other
agent takes it up by copying a skeleton.
