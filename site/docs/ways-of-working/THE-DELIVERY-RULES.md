# THE DELIVERY RULES

The standing rules that guard a delivery against what most often undoes one: a fix that brings a new
fault, a decision remembered differently, a state kept in two places, a number nobody measured.

## 1 · THE OWNER'S WORDS

A ruling is the owner's decision, in the owner's words. It is quoted verbatim and dated in the brief
or charter that acts on it, marked ⚖️. **There is no ledger and no ID.** A decision that changes what
the project is, or what is built next, changes the [model](../MODEL.md) or the [roadmap](../ROADMAP.md)
directly; the brief or charter that acted on it is the history. Briefs cite the owner's words, a
model statement by number, or a roadmap phase by name — never a bare line number or a paraphrase
dressed as a rule. An agent's reading of a decision is marked as a reading and never outranks the
words.

## 2 · THE WITNESS NORM

**A desk item is not landed until its invariant stands in the test suite as a named witness.**
Receipts prove the moment; witnesses protect the future. Every landing's closing checklist includes:
witness added, enumerated by name in the ledger row, its trip demonstrated (the test seen to fail
before the fix, or made to fail under a deliberate break and reverted).

## 3 · TWO TRACKS

- **FULL TRACK** — anything that changes behaviour, a contract, a schema, or a governing document: the
  full cycle, unchanged (brief → independent double-check → build → review → close).
- **BOUNDED TRACK** — repairs that change no behaviour (documents, instruments, test scaffolds,
  receipt hygiene, comment staleness): straight to build + review under the standing disciplines, no
  bespoke brief-check cycle. The dispatching lead names the track in the dispatch; a bounded task
  that turns out to touch behaviour **halts and comes back.**

## 4 · THE BOARD IS THE TRACKER

A brief's status is read on the [briefs board](../briefs/README.md), whose rows `psytogen board` writes
from each brief's prefix and front matter, and an arc's state is its row under the board's *Arcs in
flight*, which leaves it when the arc is done or dropped. Never in a brief's body, a roadmap row, or
a commit message; an arc's ledger keeps the dated log of its moves. A document that says "done" about
itself is wrong by construction — the board may disagree, and then two sources of truth exist.

## 5 · THE BASELINE IS TAKEN LIVE

Before any change, the gates are run and their counts recorded. A baseline quoted from a charter, a
previous brief, or memory is not a baseline. When the baseline moves during an arc (a brief adds a
suite, deletes a test by license), every later row is quoted against the right one, and the move is
recorded in the ledger.

## 6 · DEFECTS GET RULES, NOT PATCHES

When something breaks, fix the chain that caused it, not the break. A defect that could recur gets a
standing rule — in `CLAUDE.md`, in a template's discipline list, or in this document — and the rule
names the incident that produced it, so a later reader can judge whether it still applies.
