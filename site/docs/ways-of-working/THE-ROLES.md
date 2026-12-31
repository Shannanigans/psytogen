# THE ROLES

**Who owns what.** A role is tied to the unit of work it owns, not to a standing organisation. There
are two working levels under the owner, and a third only when a plan needs it.

| role | owns | does | never |
|---|---|---|---|
| **owner** | the direction | rules; starts plans, arcs and briefs; answers what is theirs | — |
| **manager** | a [plan](THE-PLAN.md) | speaks with the owner; orders the phases; charters each arc; reports at each close; closes the plan | builds, reviews code, or edits the tree's code |
| **lead** | an arc | dispatches each brief; reviews what comes back; fixes the small issues; closes the brief: the close block, the rename, `psytogen board` and one commit | carries one brief's context into the next brief's check or build |
| **agent** | one [brief](THE-BRIEF.md), as its checker or its builder | **checker:** verifies the brief by execution before it is built · **builder:** works the brief whole, then stops | starts the next brief; makes a git write; changes its gates |

**An agent is always fresh.** It starts with no memory of the lead's conversation or of another brief,
which is what makes a check independent and a build as careful as the one before it.

---

## One session may hold two roles

⭐ **By default the manager and the lead are the same session.** A single arc has a lead and no
manager. A plan run one arc at a time has one session that is its manager and each arc's lead.

They become separate sessions only when the plan runs arcs side by side, or when one session's context
can no longer hold the plan and an arc together. Then the manager starts a lead for each arc and reads
its ledger and close blocks, not a summary of them.

A level is added because the work divides, never to look like an organisation. Every level costs
tokens and loses detail at each handoff.

---

## The rules the roles keep

- **One writer.** One lead at a time changes the code of a tree. Arcs that run side by side are ones
  that write no code (forge arcs, research), or each has a tree of its own.
- **Whoever coordinates does not build.** A manager that starts editing code has stopped managing. The
  lead's fixes at review are the one exception, and they are small by rule.
- **Somebody looks at the whole.** A check and a review each ask whether the change leaves the
  project consistent: two places, two names or two forms for one kind of thing. A small refactor that
  makes it consistent is one of the small issues the lead fixes, by the
  [widening](THE-BRIEF.md#widening) rule, not a finding for a list.
- **State is in files.** The brief, the ledger, the board and the receipts carry the work. Anything
  held only in a conversation is lost at the next handoff.
- **One handoff up, and it includes the bad news.** An agent's last message says what was done, what
  was not, what deviated and what it found outside its brief. Nobody above has to ask.
- **The owner is reached by exception.** For a decision that is theirs, a missed bar, or the end of
  the work, with a report at each close that waits for no answer.

---

## Setting the roles up

A project's `ROLES.md`, beside its agent briefing, gives each role the model it runs on and the rules
that apply to that role alone. Rules for everyone stay in the briefing. A rule lives in one of the two,
never both.

---

## How it fails

- A manager that does the lead's work, or a lead that builds a brief itself.
- A check made by the session that wrote or built the thing checked.
- Two sessions writing code in one tree.
- A level added that only passes messages along.
- A handoff that reports success and leaves the findings out.
