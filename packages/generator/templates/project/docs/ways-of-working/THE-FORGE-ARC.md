# ARC TEMPLATE — FORGE (a discovery loop that drives a document to dispatch-grade)

**What this is.** The mandatory skeleton for a **forge arc charter** — the form for an **open design
question** that needs a reasoned/measured verdict *before* anything is built. **A charter that omits any
section below is defective by construction** — fill the checklist at the bottom and keep it in the
charter. Sibling: [`THE-LINEAR-ARC.md`](THE-LINEAR-ARC.md). **Pick by the work:** open question
needing necessity/integration discovery ⇒ forge; known machinery in a known order ⇒ linear.

**A forge arc DISCOVERS AND DRAFTS — it does not build.** ⛔ Zero edits to the codebase arc-wide;
prototypes are **read-only spikes** (throwaway branch / isolated worktree, never merged). The build
follows the **produced brief** on the owner's ruling.

Copy this file to `docs/arcs/todo--<slug>/CHARTER.md` (the prefix moves with the arc: [THE-BRIEF.md](THE-BRIEF.md),
*Naming and status*), create `LEDGER.md` beside it, and fill both in.

---

## §1 · AUTHORITY
The owner's chartering words, quoted and dated; the arc's position and what its check-in feeds.

## §2 · WHAT THIS ARC IS
Forge-type, recursive. Name **THE LIVE OBJECT** — the single document the loops drive to
dispatch-grade: usually **a brief**, sometimes **a spec section, a decision record, or a design
decision**. Give its reference/slug, where spike receipts live (`<arc>/loop-N/`), and — if the live
object is itself a governing document — its **amendment tier rules** (evidence-tier edits apply
directly; decisions that need the owner **queue to the desk**, batched at the check-in, never
self-applied). Name the governing chain in rank order it answers to. The record: the
[companion ledger](#§11--the-companion-ledger).

## §2b · INPUTS (enumerated, ALL READ-ONLY)
Every document, module, test, and record the loops may consume, each cited. **Legacy/other work is
mined by merit** — an old idea re-enters only through the **front door** (a citation + the loop's own
justification for it now), never by inheritance. A catch-all row names where "all prior history" lives
(the board, the ledger, the archive). ⛔ The arc edits **nothing** it consumes (the live object
excepted, under §2's rules).

## §3 · THE ANTI-GOAL
The named enemy, one paragraph — the failure mode this arc exists to avoid (a lazy bolt-on · a flag
masquerading as a feature · a change that quietly breaks an untouched surface · scope creep past the
question asked). Its **detector:** how the loops would catch it. And the **honesty clause:** if the
loops find a **genre-killer** — the fact that rejects the whole design — *that finding is the
deliverable*, surfaced whole, never patched over.

## §4 · THE PRIORS
Every assumption/decision the arc runs under, each **tier-labelled:** owner ruling (quoted, dated) ·
established behaviour (tested/observed in the code) · adopted-from-a-library · speculation/watch. The
loops **test** priors, never assume them. Library/framework behaviours: **adopt, don't re-derive**; a
prior test's result is an **expectation**, not proof for a new claim.

## §5 · THE QUESTIONS
Numbered, each answerable **by running something** where reachable — a spike, a test, a query, a
quick user check. Each carries:
- its **pre-registration** — ALL the ways it could come out, every arm a real finding (including the
  null "nothing needed");
- its **pinned answer-shape** — what will *count* as the answer, defined **before** any run (the
  moving-goalposts trap);
- its **instrument in the repo's real signals only** — tests, types, stored state, screenshots,
  timings — **no invented metric** dressed up as evidence;
- any **setup/fixtures** a spike needs that the system doesn't provide (labelled as scaffolding).

**The mandated first attempt wherever applicable — the ZERO-BUILD arm:** run the **existing** system,
add nothing. A null then **names exactly what is missing**, and only the named thing may be proposed.

## §5b · THE EVIDENCE CLASS (declared once, for the arc's live object)
The forge's standing demand is **evidence, never assertion** — what counts as evidence is set by
**what the live object is.** The charter declares its class and the loops are held to it:

| Live object | Evidence of record | The paper-verdict failure it forbids |
|---|---|---|
| **Machinery** (a mechanism, a brief for one) | executed spikes — read-only, receipts to `<arc>/loop-N/`; **never optimised** — polish belongs to the build brief | a design verdict reached without running anything |
| **A governing document** (a spec, a decision record) | per item: a **witness** — the check that would fail if the item were false or absent, named and, wherever it can be, **executed** against the code of record · traceability **computed** not asserted · every claim about existing code verified by reading or running it | items that cannot fail; coverage claimed from a reading |
| **A record/report** (audit, retrospective) | every claim checked at its source — code read, suite run, receipt opened — with the source cited per row | a finding lifted from another document without re-checking it |

Mixed live objects declare the class per section. The class is fixed at charter time; changing it
mid-arc is a defect.

## §6 · THE ADJUDICATION
The check-in's central deliverable: every question's answer lands as evidence for **one road** —
*existing-suffices* vs *named-addition*; and if an addition, **additive vs surgery** (a vocabulary or
UI extension is additive-in-kind; a schema, contract, or invariant change is surgery, one reviewed step
under the full suite). **Both roads priced, receipts attached, no thumb on the scale.** Anything that
touches a core invariant is flagged as a liability at the verdict. **THE PATH RULE (binding):**
equivalence never licenses indifference — when two designs are observationally equivalent, the
**mental model / product intent** is the prior that decides; every fork states its trade-offs
**before** a choice is made (the plainest case is a flag offered in place of a feature: plumbing that
merely toggles is not the thing). Narrowing beats keeping options open. **THE OWNER RULES THE ROAD;** the
live object is then finished for the ruled road.

## §7 · THE LOOP (never omitted)

**The algorithm — see [THE-ALGORITHM.md](THE-ALGORITHM.md).** A forge arc uses the tail that matches
its declared evidence class (§5b): **machinery** takes ACCELERATE then AUTOMATE-LAST; **a document**
takes EVIDENCE then MEASURE+AMEND. **The order is load-bearing either way: never gather evidence for
something you have not tried to delete.**

⛔ **DISPATCH — a fresh agent per loop.** The same rule the linear template states at §6: the owner's
start word dispatches the **arc**, so nobody asks *"shall I run the next loop?"* — ⛔ but each loop is
handed to its **own freshly spawned agent**. The no-pause rule is about not asking the OWNER; it is not
a licence for one context to run every loop. ⭐ It also keeps each loop's read of the document
independent of the one that wrote it.

Per loop, in order:

| | | |
|---|---|---|
| 1 | **QUESTION** | Interrogate every element against the priors and its origin. **Elements that came from the owner or from the lead's habit get the *hardest* look**, not a pass. |
| 2 | **DELETE** | An uncited element is a deletion candidate by construction. Deletions priced by tier: never delete a law-level fact; an owner ruling only by the owner's word; an observed behaviour only by refuting the evidence. |
| 3 | **SIMPLIFY** | Name every consolidation. The representation *is* the mechanism-discovery. |
| 4 | **EVIDENCE** *(machinery: ACCELERATE)* | In the class the charter declared (§5b). Receipts to `<arc>/loop-N/`. **Spikes are never optimised** — a spike proves the *shape*, not the product. |
| 5 | **MEASURE + AMEND** *(machinery: AUTOMATE, LAST)* | Revise the live object to rev N+1 with a changelog; add the evidence rows; grow the adjudication table. |

**Fixed per-loop deliverables:** the live-object revision · the question-evidence rows · spike receipts ·
the ledger yield row + trade-off record + desk items. **Null loops are recorded as nulls** — and **two
nulls before a check-in lead the check-in.** A verdict with no evidence of the declared class is a
paper verdict — banned past the initial enumeration; spike speed never buys a stronger claim.

**Cadence:** N loops (default 3) → **the check-in**; continue only on the owner's word
(diminishing-returns is the owner's call). The start word dispatches the whole N loops; the independent
double-check runs at the start word (front-load: spikes/fixtures built and run by the checker before the
loop agent starts; conventions read from code, not inferred). Spike commits, if any, stay on the
throwaway branch and are never merged. **A light check by the lead at every loop close** (pre-authorized;
full review at the check-in on the owner's request). **The living record:** the ledger yield row + the
charter's loop checklist updated at every close (stale-against-ledger = a defect). Continue conditions
per loop: no finding awaiting an owner ruling · no unresolved defect. Break conditions exactly as the
linear template's.

**Loop falsifiers (the fixed list):** an element entering without a citation · a claim without a
receipt · **an item admitted with no witness** (document class) · a spike presented as product · **any
edit to the live codebase** · a cited source that turns out inexact · a fork resolved without stating
its trade-offs · a tie resolved silently inside a mechanism · a receipt written before the thing was
actually run.

## §8 · GUARDS
The standing gates every spike still respects even though it builds nothing: the project's governing
documents · its invariants · the **cumulative suite** (the gates named in `CLAUDE.md`) · and
**byte-for-byte** on any surface a spike imports but must not appear to change. Anything that looks
like a stamped/magic quantity must be **derived with its derivation shown**, not asserted. Report suite
results as **file and test counts**, never as "green".

## §9 · WHAT'S OWED AT THE START WORD
The checker's front-loaded homework, enumerated: the **consolidation summary** (what the inputs already
establish, cited) · **spike sketches** with time-boxes · **adoption notes** (what the framework/library
already licenses, so nothing is re-invented) · **THE CODE-POINTER DECK** — the reuse list: existing
modules/helpers with their file homes, so loop agents **reuse, never reinvent**.

## §9b · THE CORRESPONDENCE HOOK
Every loop and the live object carry their **hook:** which acceptance criteria, governing-document
sections, rulings, or user goals this arc's answers feed. An arc whose product touches no hook says so
explicitly and why.

## §10 · DISPATCH NOTES + EXIT GATE
Cadence expectations · no edits to shipped surfaces unless chartered · the ledger updated at every loop
close · the **check-in package's** contents (the question-verdicts · the adjudication with both roads
priced · the live object at dispatch-grade · the desk batch). The produced brief becomes a normal
`todo--` brief (and, if multi-part, a linear arc) **on the owner's ruling.** Reviews on the owner's
request; commits as the linear template's §2.

## §11 · THE COMPANION LEDGER
Created **with** the charter: yield table (one row per loop) · the adjudication snapshot (all questions
OPEN at creation) · a **desk** section · coverage/drop ledgers (no silent caps).

---

## THE CHARTER CHECKLIST (filled before the charter's own double-check)
☐ Authority quoted + dated ☐ Live object named + its amendment-tier rules stated (if it's
a governing doc) ☐ Inputs enumerated, all read-only + the mined-by-merit rule ☐ Anti-goal +
genre-killer honesty clause ☐ Priors tier-labelled ☐ THE PATH RULE present ☐ Correspondence-hook
section present ☐ **§5b EVIDENCE CLASS declared** ☐ Hardest-look + spike-not-product +
paper-verdict-ban + null-lead rules in the loop ☐ Every question: pre-registration (all ways) + pinned
answer-shape + real-signal instrument + setup/fixtures ☐ Zero-build arm mandated where applicable ☐
Adjudication with the additive/surgery line + both-roads-priced ☐ THE LOOP section with cadence,
per-loop deliverables, falsifiers, break conditions ☐ Double-check at the execution standard ☐ Lead's
check per loop close (pre-authorized) ☐ Living record rule (charter checklist + ledger synced every
close) ☐ Continue conditions present ☐ **COMMIT rule set to the linear template's §2 — the lead's, at
each close; spikes never merged** ☐ Guards = governing documents + invariants + byte-for-byte ☐
Code-pointer deck owed at the start word ☐ Gate-in conditions front-loaded ☐ Ledger created — **the file, not a mention** ☐
Board row links the charter ☐ The charter itself double-checked before the start word, dated.
