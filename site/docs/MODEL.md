# The model

**What this application is, in numbered statements.** The top of the chain: the roadmap, the arcs
and the briefs trace back to a statement here. Each statement is a claim that could turn out to be
wrong, written so a person can hold it in their head. The numbers are stable, because everything
below cites them. The statements are the owner's alone to amend; an agent may propose a change with
evidence attached, never make one.

**What this document is not.** The statements say what the application is meant to be. They are
orientation, not authority: not rules, gates or permissions. No brief is blocked by a statement; only
a brief's own gates block it. An agent that believes a statement forbids its work reports that as a
question for the owner and carries on with the brief as written.

---

## The statements

**1. The site tells a stranger what Psytogen is.** What it gives, how it is used and how a project is
started, on pages anybody may read.
- 1a. Nobody signs in.
- 1b. What is not built is said to be not built.

**2. A claim on a page can be checked.** A sample is what a command printed or wrote, or a piece of the site's
own code, or the page says it was written by hand.

**3. The site is itself a project Psytogen wrote.** `psytogen-recipe.txt` lists the commands, and
`pnpm psytogen drift` each file changed since.
- 3a. It has one module of its own, `Waitlist`, and one flow, `Waitlist.join`. The other modules are those
  the commands wrote.

**4. What the site's database keeps of a visitor is an email address given to the waitlist.**
- 4a. It is in one row of one table. The fact recorded says that the form was sent, and when, and not the
  address.
- 4b. Whoever types it at `/privacy` takes it off.
- 4c. No answer says whether an address was on the list.

---

## What this document does not say

The words and the look of a page: they are in `clients/web/src/`. What a visitor is told of their address
is the text under `/privacy`.

---

## Open questions

None is open.
