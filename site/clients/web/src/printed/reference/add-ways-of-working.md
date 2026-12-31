# `psytogen add ways-of-working`

## Usage

```text
  psytogen add ways-of-working [root]
                                   write docs/, the way of working: its
                                   documents, the board, the brief template,
                                   the arcs registry, a roadmap and a model to
                                   fill in

add ways-of-working:
  root                  the project's root, an existing directory; default ".".
                        No service is needed
  writes docs/: ways-of-working/ (its documents), briefs/README.md (the board:
  the states of a brief, and a row for each open one) and
  briefs/BRIEF-TEMPLATE.md, arcs/README.md, specs/README.md, ROADMAP.md and
  MODEL.md, creating what is absent and never overwriting; never writes the
  briefing. Prints "written N · skipped M", each skipped path, then, when none
  of CLAUDE.md, AGENTS.md, GEMINI.md and .github/copilot-instructions.md holds
  a "## Read in this order" line, 'add by hand to <briefing> (no "## Read in
  this order" section):', the briefing the one of them that exists, else
  CLAUDE.md, and the section as psytogen new writes it, two spaces in. Takes no
  option
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

`add ways-of-working [root]` writes `docs/` into any existing directory, no
service needed: the way-of-working documents, the board (the states a brief
moves through, what each file name and status word means, and a row for each
open brief: who answers for it, who works it, what came of it and where it came
from), the brief template, the arcs registry, the specs folder's README, and a
roadmap and a model to fill in; it never writes the briefing, and prints the
read-order section to add by hand when none of `CLAUDE.md`, `AGENTS.md`,
`GEMINI.md` and `.github/copilot-instructions.md` holds a `## Read in this
order` line.

See also: [the add commands](../topics/the-add-commands.md),
[exit codes](../topics/exit-codes.md).
