# `psytogen board`

## Usage

```text
  psytogen board [root]            the rows of the board's Status board,
                                   written from each open brief's file name
                                   and front matter

board:
  root                  the directory holding docs/briefs/; default "."
  one row per file of docs/briefs/ named <prefix>--<slug>.md whose prefix's
  state is open, in the states' order, then by file name; done-- and dropped--
  have none. Every other line of the board is left as it is. Prints
  "<root>/docs/briefs/README.md: written, rows: <n>", "unchanged" for
  "written" when no byte would change. The options do not apply to board
  exit 0 written, or every byte already so; 2 refused, the board untouched
```

## Reference

`board [root]` reads `docs/briefs/` under the root and rewrites the rows of the
table under `## Status board` in its `README.md`, the board, and nothing else
in the file: the board's other tables, *Arcs in flight* and *Last close* among
them, stay as they are written. The file is written only when a byte changes,
so a second run changes nothing.

A brief's file is `<prefix>--<slug>.md`, and its prefix is its state. The
states are the command's own, and the board as generated lists them under
*Filename prefixes*, each with what it means, the status words a brief under
it may give and the prefixes it may move to. A state with no move is final and
has no row; the open ones are `needs-a-person--`, `failed--`, `wip--`,
`next--`, `todo--`, `todo-blocked--`, `draft--` and `later--`, in that order,
and the final ones `done--` and `dropped--`. The moves are not checked: one
tree shows no history.

A brief's row's cells, in the table's columns, are:

- **Brief**: ``[`<slug>`](<prefix>--<slug>.md)``;
- every other column: the brief's front-matter field of the column's name in
  lower case (`area`, `type`, `priority`, `status`, `responsible`, `working`,
  `outcome`, `from`, `identities` and `notes` on the board as generated), as
  written, `—` when the brief gives none;
- **Status**, when the brief gives no `status`: its state's first status word
  (`wip--` 🔵 In progress).

The front matter is the lines between a first line `---` and the next `---`,
above the title. Each is `<key>: <value>`, the key a column's name in lower
case, given once, and the value one line, as written or as a double-quoted JSON
string (`"…"`, a quote inside written `\"`); a blank value is none. A brief
with no front matter has a row of `—` but for its Brief and Status cells.
Every brief's front matter is read, a final one's too, though it has no row.

Each of these is a line on stderr, `psytogen: board: <file>[:<line>]: <why>`,
every one printed, exit 2, the board untouched:

- a front matter no `---` closes;
- a line that is not `key: value`;
- a key that names no column, or one given twice;
- a quoted value that does not parse;
- a value that holds a line break, or a `|` not written `\|`, either of which
  would split the row;
- a `status` whose first word is the mark of another state's word and of none
  of its own (`✋` under `todo--`, `✅` under `wip--`, `🔵` under `done--`):
  the prefix is the state, and the line names the prefixes to rename the file
  under and the words to open the status with; a status that adds words to
  one of its state's (`🔵 In progress — day 2` under `wip--`) shows;
- a `status` whose first word is no state's (`Needs a person`, with no mark):
  the line names the words to open it with;
- a file whose name holds a lower-case letter and does not open with a state's
  prefix and `--` (`wip-x.md`, `WIP--x.md`), or opens with two
  (`wip--todo--x.md`), or whose slug another file holds under another prefix:
  the line names the states, the two names to choose between, or the other
  file; a name in capitals alone (`README.md`, `CLOSED-2026-11.md`) is not a
  brief's and is passed over;
- a board with no table under `## Status board` whose first column is `Brief`;
- a board, a directory or a brief that cannot be read, or a board that cannot
  be written: the system's own line, the root as given.

See also: [exit codes](../topics/exit-codes.md).
