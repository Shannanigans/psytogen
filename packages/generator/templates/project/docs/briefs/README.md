# Briefs — the board

A **brief** is a self-contained, assignable unit of work: the problem, why it matters, the chosen fix,
the gates that must hold, and the files it may touch. Each lives in its own file in this directory.
**This README is where a brief's status is read**, and its *Status board* is written from the
briefs: each row from one brief's file name and front matter, by `psytogen board`, so the two cannot
drift apart.

Everything an agent needs to work a brief is in the brief's body; this board carries only its state
and the facts the lead dispatches by (area, type, priority).

What a brief *is* — its parts, the pre-registration rule, receipts, halting — is in
[THE-BRIEF.md](../ways-of-working/THE-BRIEF.md). The skeleton to copy is
[BRIEF-TEMPLATE.md](BRIEF-TEMPLATE.md).

Related briefs can be grouped under an **[arc](../arcs/README.md)** — a charter (authority · theme ·
brief table + dependencies · the loop · discipline) plus a companion ledger. Arcs live in
`../arcs/<prefix>--<slug>/`, the prefix saying where the arc stands.

## Filename prefixes

The filename is `<prefix>--<slug>.md`. **The slug is permanent**; only the prefix changes. Each
state a brief can be in is one prefix, and the prefix is the state: a brief's `status`, when given,
opens with one of its state's words, and the brief moves only to the prefixes its row names; `done--`
and `dropped--` are final. `psytogen board` knows these states, and refuses a file under any other
prefix or whose `status` opens with another state's word or with none.

| prefix | means | status | moves to |
|---|---|---|---|
| `needs-a-person--` | an attempt is under way and waits on a person: an answer, an approval, a sign-in | ✋ Needs a person | `failed--`, `wip--`, `dropped--` |
| `failed--` | an attempt ended without delivering; its outcome says what its gates showed | ❌ Failed | `wip--`, `next--`, `todo--`, `todo-blocked--`, `draft--`, `later--`, `dropped--` |
| `wip--` | an agent is on it | 🔵 In progress | `needs-a-person--`, `failed--`, `todo--`, `todo-blocked--`, `later--`, `done--`, `dropped--` |
| `next--` | the one to pick up next | 🟡 Accepted | `wip--`, `todo--`, `todo-blocked--`, `draft--`, `later--`, `dropped--` |
| `todo--` | drafted and accepted; not started | 🟡 Accepted | `wip--`, `next--`, `todo-blocked--`, `draft--`, `later--`, `dropped--` |
| `todo-blocked--` | accepted; waits on a named prerequisite | 🟡 Accepted | `wip--`, `next--`, `todo--`, `draft--`, `later--`, `dropped--` |
| `draft--` | written; not yet accepted | 📝 Draft | `wip--`, `next--`, `todo--`, `todo-blocked--`, `later--`, `dropped--` |
| `later--` | deferred by the owner; not blocked, just not now | ⏳ Later | `wip--`, `next--`, `todo--`, `todo-blocked--`, `draft--`, `dropped--` |
| `done--` | delivered and reviewed | ✅ Done (uncommitted) · ✅ Done (committed `sha`) · ✅ Done, reviewed | — |
| `dropped--` | withdrawn — the close block says on whose word or which finding | 🗑️ Dropped | — |

## Status vocabulary (the Status column)

Each word is the state of the prefixes that give it under *Filename prefixes*; a word of `done--` adds
what follows it here.

| | |
|---|---|
| 📝 **Draft** | `draft--` |
| 🟡 **Accepted** | `next--`, `todo--` and `todo-blocked--` |
| 🔵 **In progress** | `wip--` |
| ✋ **Needs a person** | `needs-a-person--` |
| ✅ **Done (uncommitted)** | `done--`, its gates quoted in the close block; not yet committed |
| ✅ **Done (committed `sha`)** | `done--`, committed |
| ✅ **Done, reviewed** | `done--`, independently reviewed |
| ❌ **Failed** | `failed--` |
| ⏳ **Later** | `later--` |
| 🗑️ **Dropped** | `dropped--` |

## Core states

Every source's words for a brief's state map to one of six core states. A file source's words are
its filename prefixes and its status vocabulary; another source (a tracker, an agent protocol) adds
its own table below with the same columns.

| Core state | Means |
|---|---|
| **ready** | accepted or waiting to be; no one is working it |
| **working** | an attempt is under way |
| **needs a person** | an attempt is under way and waits on a person |
| **done** | delivered |
| **failed** | an attempt ended without delivering |
| **dropped** | withdrawn, with the reason |

## Mapping a source's words

Each word maps to a core state; a core state with a qualifier (`<state>, qualifier <word>: <why>`);
a location (`location: <where>`); or `unmappable: <reason>`, written down rather than guessed. A file
word's *why* names the row that words its meaning, so each state is worded once.

| Source | Word | Maps to |
|---|---|---|
| file | `needs-a-person--` | needs a person |
| file | `failed--` | failed |
| file | `wip--` | working |
| file | `next--` | ready, qualifier next: its row under *Filename prefixes* |
| file | `todo--` | ready |
| file | `todo-blocked--` | ready, qualifier blocked: its row under *Filename prefixes* |
| file | `draft--` | ready, qualifier draft: its row under *Filename prefixes* |
| file | `later--` | ready, qualifier deferred: its row under *Filename prefixes* |
| file | `done--` | done |
| file | `dropped--` | dropped |
| file | 📝 **Draft** | ready, qualifier draft: `draft--`'s row under *Filename prefixes* |
| file | 🟡 **Accepted** | ready |
| file | 🔵 **In progress** | working |
| file | ✋ **Needs a person** | needs a person |
| file | ✅ **Done (uncommitted)** | done, qualifier uncommitted: its row under *Status vocabulary* |
| file | ✅ **Done (committed `sha`)** | done, qualifier committed: its row under *Status vocabulary* |
| file | ✅ **Done, reviewed** | done, qualifier reviewed: its row under *Status vocabulary* |
| file | ❌ **Failed** | failed |
| file | ⏳ **Later** | ready, qualifier deferred: `later--`'s row under *Filename prefixes* |
| file | 🗑️ **Dropped** | dropped |

## Moves

Every move of a row, every review and every commit records who made it and when: a Status cell
reads `<word> — YYYY-MM-DD, <who>`. In the file source the log of moves is the brief's close block
and its arc's ledger, and the moves a brief may make are its prefix's row under *Filename prefixes*.

## Glyphs used in briefs and on this board

| | |
|---|---|
| ⚖️ | the owner's words — always quoted verbatim and dated; no ledger, no ID |
| ⛔ | a prohibition or a hard boundary — do not cross |
| ⭐ | the load-bearing point — the thing the brief turns on |
| ⚠️ | a trap, a correction, or something that has already cost time |
| ▶ | an observation — something seen live, with a date |
| ⬥ | an open decision for the owner |
| 🗑️ / 🗄️ | dropped / archived |

## Plans in flight

A [plan](../ways-of-working/THE-PLAN.md) is several arcs in phases, run to one stated end. Its row
names its file under `../plans/`, the phase it is in, and who manages it; a phase's own state is its
arc's row below. A plan's row leaves when its file becomes `done--` or `dropped--`.

| Plan | Phases | State |
|---|---|---|

## Arcs in flight

| Arc | Form | Briefs | State |
|---|---|---|---|

The full index, with what each arc makes true, is in [the arcs README](../arcs/README.md).

## Last close

The row below names the brief closed most recently whose reviewer ran the gates, with each gate's
counts as that reviewer ran them. It is one row, replaced at each such close by the reviewer who
writes the close block; a close that ran no gate (a documents-only brief) leaves it.

| Brief | Closed | Gates as the reviewer ran them |
|---|---|---|

## Closed

The board holds what is open. A brief is closed by its close block, its file renamed `done--` or
`dropped--`, `psytogen board` run, and one commit: its row leaves the *Status board* then, and its
file's name and close block are its record. `CLOSED-<YYYY-MM>.md` and `CLOSED-ARCS.md` beside this
file, where they exist, keep the rows they hold and gain none. A slug not found on the board is a
brief closed already. The *Last close* row is replaced when the close ran the gates. An arc's row,
written by hand as *Last close* is, leaves *Arcs in flight* when its directory becomes `done--` or
`dropped--`; the arcs README keeps its own row.

## Status board

The rows are written by `psytogen board` and by nothing else: one for each brief whose prefix is not
final, in the order of the *Filename prefixes* table, each by file name. A brief states its row in
its front matter, above its title: `area`, `type`, `priority`, `status`, `responsible`, `working`,
`outcome`, `from`, `identities` and `notes`, each one line and optional, a missing one printed `—`;
with no `status`, the Status cell is the first status word that table gives the brief's prefix. A
row is changed in its brief, never here; a field is one line, never a history.

The columns after Status:

- **Responsible**: the person answerable for the brief. **Working**: who works it now, a person or
  an agent; `—` while no one does.
- **Outcome**: `—` until an attempt ends, then what its gates showed, written on the row by whoever
  worked it, never read from an agent's state.
- **From**: the brief this one came from, as a link, or the origin in words.
- **Identities**: the ids each source has given the brief, in order, one per attempt, each
  `source: id (how the attempt ended)`; `—` while there are none. The brief's own identity is its
  slug in the Brief column, and it is permanent.

| Brief | Area | Type | Priority | Status | Responsible | Working | Outcome | From | Identities | Notes |
|---|---|---|---|---|---|---|---|---|---|---|

*Row format:*

| Brief | Area | Type | Priority | Status | Responsible | Working | Outcome | From | Identities | Notes |
|---|---|---|---|---|---|---|---|---|---|---|
| [`a-thing-is-true`](todo--a-thing-is-true.md) | *where in the tree* · [Arc name](../arcs/slug/CHARTER.md) **B1** | Feature / Bug / Fix / Tech debt / Design | High / Medium / Low | 🟡 Accepted — YYYY-MM-DD, the owner | *the person* | — | — | ⚖️ owner, YYYY-MM-DD | — | *One line on what it makes true; BLOCKED BY if anything.* |
