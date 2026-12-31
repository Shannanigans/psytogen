# THE BRIEF

**One run.** The unit of work an agent is dispatched to do. A brief goes out, a run happens, findings
and receipts come back.

A brief is a self-contained, assignable unit: the problem, why it matters, the chosen fix, the gates
that must hold, and the files it may touch — **all written before any edit.** One file per brief in
[`docs/briefs/`](../briefs/README.md); the skeleton is
[`BRIEF-TEMPLATE.md`](../briefs/BRIEF-TEMPLATE.md).

---

## What a brief says

| part | |
|---|---|
| **the front matter** | above the title, the brief's row on the [board](../briefs/README.md): one `key: value` line for each field, each optional, one line and never a history (`area`, `type`, `priority`, `status` (a word of its prefix's state, with when and who), `responsible`, `working`, `outcome`, `from`, `identities`, `notes`) |
| **the title** | a sentence stating the thing that will be true — *"Edges can be removed"*, never *"Edge removal"* |
| **the header** | the ruling(s) it rests on, quoted and dated · what blocks it (*"nothing"* is legal) · where it came from |
| **why** | one paragraph, plain: what is wrong and who it hurts |
| **what is wrong, as facts** | a table — *where* (file and line) · *today* · *goes* — each row verified in the tree on a stated date |
| **the fix** | numbered steps, each naming the file it touches and the shape it leaves |
| **acceptance** | numbered checks, each one answerable yes or no by running something |
| **gates and falsifiers** | what must hold, and what would prove the premise wrong — **written before the run** |
| **the footprint** | every file the run is expected to touch, and what changes in each. Outside it only by [widening](#widening). |
| **out of scope** | what this run deliberately does not do, and where that work lives instead |

A brief inside an arc also carries its **arc code** (`B3`, `P7`) and its **BLOCKED BY** row from the
charter's brief table.

---

## The rule that makes a run worth anything

**Gates and falsifiers are pre-registered.** They are written into the brief before the run, and they
name what would fail. A gate added afterwards proves nothing; a gate that cannot fail proves less.

**A falsifier that never trips is not a pass.** If nothing could have tripped it, the run measured
nothing.

**Every design element names its front-door authority** — a ruling (quoted, dated), a measurement, a governing
document, or a fact verified in the tree. A threshold or constant with no stated source is a smell:
name where it comes from, or drop it.

---

## Receipts

**Every claimed number appears in the receipts, emitted by the run.** Not recomputed by hand, not
carried over from an earlier run, not inferred.

- **No aspirational receipts.** A receipt is what the run printed, not what it was meant to print.
- **Receipts regenerate after the last edit.** Otherwise the numbers are right and the file is not
  reproducible.
- **Receipts self-explain.** A reader who was not there can tell what was measured.
- **What was dropped is written down.** A run that narrowed its own coverage says so, in a drop
  ledger, or it reads as having covered everything.
- **Quote the counts, never "green".** *Files and tests*, and what moved and why. A suite that quietly
  stops collecting files prints green too.

---

## The close block

When a brief is delivered, the **reviewer** (not the implementing agent) closes it: a close block at
the top of the file, above the original header; the file renamed `done--`; `psytogen board` run, so its
row leaves the board; and the three in one commit. The close block says:

| | |
|---|---|
| **delivered** | what exists now that did not before, in the brief's own terms |
| **gates** | each gate, the counts it printed, the date, who ran it |
| **deviations accepted** | where the delivery differs from the brief, and why that was right |
| **not run** | any gate that could not run, and why — never silently omitted |
| **desk** | things found and *not* fixed, each one line, for the ledger or the board |

The close block is history, not state. A brief's state is its file name's prefix alone; its front
matter's `status`, when given, opens with one of that state's words; the board is written from both.

---

## Verification is never first discovery

A verification run confirms something already found. **If a verification is the first time a fact is
established, the fact has not been independently found at all** — and the brief must say so.

The same rule, for checking: **the checker did not write the brief.** An agent cannot check its own
work with fresh eyes. Where that cannot be arranged, the ledger says so, and the compensation is to
*run* every claim rather than reason about it.

---

## How it fails

- A gate written after the result was known.
- A gate that cannot fail.
- A number in the findings that is not in the receipts.
- A file touched outside the footprint that the handoff did not name as a widening.
- Coverage narrowed without a drop ledger.
- A halt condition met and worked around rather than raised.
- A design element with no citation.
- A status word in a brief's body, or a front-matter field that holds a history.

---

## Halting

**A brief that cannot be executed as written stops.** The agent reports what blocked it and waits.
It does not change its own gates or edit a document upstream of it.

---

## Widening

The footprint is where the work is expected to land, and going outside it takes judgement. Three
things are weighed, together:

| | |
|---|---|
| **confidence** | how sure it is that the change is correct |
| **effort** | how much it takes, and how much it puts at risk |
| **value** | what is better afterwards |

**Obviously correct, low effort, high value: it is done, without asking**, and the handoff names it
as a widening with the reason. That is one end. At the other, a change that is uncertain, large or of
little value is a finding in the report and is left alone. Between the two is discretion: the less
sure, the larger or the less valuable, the more it belongs to the lead or the owner and the less to
whoever happens to be holding the file.

**The question that most often calls for it:** does this change leave two places, two names or two
forms for one kind of thing? If it does, which is right, and is the move small enough to make now? A
thing found already in place is not thereby right: if nothing says why it is there, it is open to
question.

⛔ What widening never covers: a gate, a falsifier, an acceptance item, or what the owner asked for.

---

## Naming and status

The filename is `<prefix>--<slug>.md`. **The slug is permanent**; only the prefix changes. Each
state a brief can be in is one prefix, and the prefix is the state: the board's *Filename prefixes*
table names each, the status words a brief under it may give, and the prefixes it may move to.

The [board](../briefs/README.md) shows a brief's status and the notes, its rows written from the briefs
by `psytogen board`: its *Status vocabulary* says what each status word means, and its *Core states*
name the states every word and prefix maps to. A brief inside an arc keeps its slug, and its `area`
names the arc and its code.

An arc's directory and a plan's file carry the same prefix, `docs/arcs/<prefix>--<slug>/` and
`docs/plans/<prefix>--<slug>.md`, so the listing reads as the board does: `todo--` chartered or written, not
started · `wip--` started · `done--` closed, an arc at its exit gate or check-in and a plan when its end is shown
true · `later--` parked by the owner · `dropped--` withdrawn. The slug is permanent; the prefix moves, and every
link into the directory or the file moves with it. An arc's state is kept in one place: its row under the board's
*Arcs in flight*, which leaves it when the arc is done or dropped. The arc's ledger keeps the dated log of its
moves; the [arcs registry](../arcs/README.md) indexes every arc and says what each makes true.
