# ARC TEMPLATE — LINEAR (a fixed brief sequence, executed whole)

**What this is.** The mandatory skeleton for a **linear arc charter** — the form for work that is a
known set of briefs in a known order (most build work). **A charter that omits any section below is
defective by construction** — fill the charter checklist at the bottom and keep it in the charter.
Sibling: [`THE-FORGE-ARC.md`](THE-FORGE-ARC.md) (discovery arcs). **Pick by the work:** known
machinery, known order ⇒ linear; an open design question needing a verdict before any build ⇒ forge.

Copy this file to `docs/arcs/todo--<slug>/CHARTER.md` (the prefix moves with the arc: [THE-BRIEF.md](THE-BRIEF.md),
*Naming and status*), create `LEDGER.md` beside it, and fill both in.

---

## §1 · AUTHORITY
The owner's chartering words, quoted and dated. The arc's position in the queue: what gates it in (a prerequisite brief
that must be settled first), and what it unblocks once closed.

## §2 · WHAT THIS ARC IS
Type (LINEAR: N briefs in sequence, each a bounded, independently-reviewed step). The **standing
discipline banner:** the project's gates (as named in `CLAUDE.md`) green cumulatively at every close ·
**byte-for-byte guards** on every surface the arc does *not* license itself to touch · the project's
correctness oracle (its test suite, and any governing document) is **read, never edited** · **one
FRESHLY SPAWNED agent per brief (see §6 DISPATCH — this is not "one agent for the arc"); one agent on
the live tree at a time** (parallel work only in isolated worktrees).

**COMMIT POLICY (verbatim, this way of working's default):** **the lead makes one commit at each brief's
close**, without asking; no other agent makes a git write. Per-file staging (never `git add -A`), never
on a failing state, message per repo convention.

## §3 · THE THEME
One paragraph: why these briefs are **one arc** — the single question they jointly answer; what is true
when the arc closes that was not true before. State plainly which briefs (if any) are pre-registered to
build **nothing** (an audit/census/verification brief) — a brief that only measures the current state is
the arc working, not the arc stalling.

## §4 · INPUTS
Every artifact the arc consumes, each with its **tier label:**
- **design input** — an approved mockup, decision, or owner ruling (quoted, dated).
- **prerequisite artifact** — a delivered brief or module the arc extends.
- **law-level authority** — a governing document or a standing owner ruling. Never edited by the arc.
- **correctness oracle** — the test suite, a measured baseline. Read, never edited.

⛔ An input that does not exist yet is a **gate-in condition, front-loaded** — resolve it before the arc
starts, never as a mid-arc stop.

## §5 · THE BRIEF TABLE + DEPENDENCIES
One row per brief: **code** (B1, B2, … — collision-checked against every other arc's codes) · **what
it builds** · **the bar** (its gates' shape — the checks that certify it) · **BLOCKED BY** (the
dependency column — *"nothing"* is a legal and load-bearing entry; execution order may exploit
independence, subject to the one-agent rule).

**Citation discipline:** every design element in a brief names its front-door authority — a ruling (quoted, dated),
a governing document, or a measured fact. **Magic numbers:** a threshold or constant with no stated
source is a smell — name where it comes from, or drop it.

**⛔ THE AUDIT GATE (wherever a brief produces a census/inventory/sweep):** its output is an
**inventory, never a requirements list.** Findings land as **desk rows** in the ledger. Any finding
proposed as a *build* requirement routes through an owner ruling (or a forge arc) first — a build that
cites an inventory without that ruling is a back-door requirement and is rejected.

## §6 · THE ARC LOOP (never omitted)
### ⛔ DISPATCH — one agent per brief. A FRESH agent per brief.

⚠️ **This is the rule most easily read backwards, and an arc run on the backwards reading loses what its
checks are for.** Two things that sound contradictory are both true:

- **The owner's start word dispatches the ARC.** ⛔ Nobody asks *"shall I start the next brief?"* — the
  authorization is one-time and front-loaded.
- **Each brief is handed to its OWN agent, freshly spawned.** ⛔ One agent does not carry the arc.

▶ **The no-pause rule is about not asking the OWNER. It is not a licence for one context to run every
brief.** An arc of N briefs is N dispatches by the lead, back to back, with no owner
confirmation between them.

**Why it is not a preference.** A brief's double-check, execution and review are a full working pass —
anchors resolved by opening files, suites run, a live proof where the brief asks for one. An agent
carrying its predecessors' context arrives at the later briefs with less room for exactly the part that
matters most, and the failure mode is not a crash: it is a brief done to a lower standard than the one
before it, in the same arc, with the ledger claiming otherwise. ⭐ **A fresh context per brief is also
what makes the double-check independent** — an agent cannot check its own prior brief with fresh eyes.

**What an agent assigned a brief does:** one role in that brief, whole — the checker checks it, the builder
builds and verifies it; the lead reviews and closes — and then **stops and reports.** ⛔ It does not start the next brief. It does
not ask whether it should. Stopping at the boundary is the job, not an interruption of it.

⛔ **AND THE LEAD DOES NOT RETURN TO THE OWNER BETWEEN BRIEFS.** When an agent closes its
brief, the lead verifies the close and **immediately dispatches the next brief's
agent** — no report to the owner, no *"want me to continue?"*, no pause. ▶ **An arc runs from its
start word to its exit gate.** An owner who wants briefs one at a time assigns them one at a time; the
arc is the automation. The lead surfaces to the owner **only** on a break
condition, or when the arc is done.

⛔ **The one exception is a brief too small to be worth a dispatch** — and that judgement belongs to the
lead before the arc starts, recorded in §5 as a merged row, ⛔ never taken mid-arc by an agent
deciding it has room for one more.

The cycle, per brief:

1. **DRAFT** — the brief states its licensed footprint (the exact files it may touch), its gates, and
   its acceptance before any edit.
2. **DOUBLE-CHECK (independent, by execution)** — a checker who did **not** write the brief verifies it
   **against the code, by running things** where feasible (runs the gates, resolves every cited
   file/line anchor, reads conventions from the source rather than inferring them) and **hardens the
   brief in place** so the implementing agent cannot go astray and works efficiently. Corrections are
   itemized under a `⚠️ CORRECTED` heading. ⛔ No implementation before the check closes.
3. **EXECUTE** — one agent, the brief whole: pre-flight (no foreign edits in its footprint · pre-change
   gate baseline taken live) → licensed edits → all gates green → record results **after** verifying them.
4. **REVIEW (immediate, pre-authorized for arc briefs — arc-scoped)** — independent re-verification of
   the delivery (gate verdicts re-checked; cheap spot re-runs), then the close steps.
5. **CLOSE** — the close block on the brief · the ledger yield row + any desk items · **update the
   living checklist** (board Notes + ledger) · **the lead's one commit** (§2).
6. **NEXT — only when the continue conditions all hold:** the next brief's dependencies are met · no
   finding is awaiting an owner ruling · no unresolved defect. Then immediately.

**Break conditions (exhaustive):** a governing-document or invariant violation · a gate or falsifier
tripping with no fix inside the license (→ desk) · a continue condition failing with nothing unblocked
to take instead · a genuine blocker no document resolves. Everything else — confirmations, "shall I
proceed" — is a process defect, not a stop. The final brief's close produces the **check-in package**
and the arc ends.

## §6b · THE LIVING CHECKLIST (the charter is its own tracker)
One block per brief **in the ledger** (mirrored to the [briefs board](../briefs/README.md) Notes):
its checklist boxes at charter time; its **OUTCOME line** appended at close (what was
certified/measured · what carried forward to later briefs · what moved to the desk). A checklist stale
against the ledger is a defect.

## §7 · DISCIPLINE (the fixed list)
- **Governing documents conformed to** — name every one the arc runs under (a spec section, a decision
  record, a standing ruling, quoted). ⬜ *Add project-specific standing disciplines here as they are
  ruled — e.g. a palette rule, a naming rule, a no-`any` rule.*
- **Byte-for-byte guards** — any surface the arc does not license itself to change renders exactly as
  before (diff/screenshot); prove it.
- **Invariants held** — no change to a schema, a contract, or a correctness oracle unless the brief is
  *explicitly* that kind of brief.
- **Deviations & desk items are never silent** — every one is surfaced in the ledger.
- **Gates green cumulatively** at every close — the project's gates as named in `CLAUDE.md`; quote
  the **file and test counts**, not the word "green".
- **Plain language for the owner** in summaries; charter/arc language stays in these artifacts.
- **COMMIT (verbatim):** *one commit at each brief's close, the lead's; per-file staging; never
  `git add -A`; never on a failing state.*

## §8 · EXIT GATE
What "all green" unblocks; the **check-in package's** contents (the arc's tables final · per-brief
OUTCOME lines · the byte-for-byte evidence for untouched surfaces · the desk batch). Any follow-on arcs
the exit implies (e.g. a forge arc for a deferred open question) are named here. A review of the whole
arc is **on the owner's request**.

## §9 · THE COMPANION LEDGER
Created **with** the charter (`LEDGER.md` beside it): yield table (one row per brief) · the arc's spine
table if any (e.g. a census) · a **desk** section (findings that are not builds) · coverage/drop
ledgers (no silent caps — every deferral recorded).

---

## THE CHARTER CHECKLIST (filled before the charter's own double-check)
☐ Authority quoted + dated ☐ Gate-in conditions front-loaded, none mid-arc ☐ Brief codes
collision-checked ☐ Every brief row cites its front-door authority ☐ Sources named for every
constant/threshold ☐ Audit gate present on every census-producing brief ☐ THE ARC LOOP section present
with break conditions ☐ BLOCKED-BY filled for every brief ("nothing" is legal) ☐ Double-check at the
execution standard (run, don't skim) ☐ Delivery-review step present (arc-scoped) ☐ Living checklist
present (one block per brief) ☐ Continue conditions verbatim (dependencies · no pending ruling · no
unresolved defect) ☐ **COMMIT rule set to the default of §2 — the lead's, at each close** ☐ Governing documents +
byte-for-byte discipline stated ☐ Ledger created — **the file, not a mention** ☐ Board row links the
charter ☐ ROADMAP row matches the charter both ways ☐ The charter itself double-checked before the
start word, dated.
