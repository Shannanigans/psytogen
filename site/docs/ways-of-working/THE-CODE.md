# THE CODE

**The defaults for code written here.** A project starts with these. Its agent briefing may add to
them or overrule one, in words; where it says nothing, they hold.

---

## Almost no comments

**The default is no comment.** Code says what it does through its names, its types and its tests. Why
a change was made belongs in the commit message and the brief.

⭐ **A comment exists only where it is absolutely necessary:** the code does something a careful reader
would misread, or would "fix" into a bug, and no name, type, structure or test can say it instead. A
workaround for a fault in something outside the project, an order of operations that must not change,
a value that looks wrong and is right.

**The test.** Delete the comment. Would a careful reader of the code now make a mistake? If not, the
comment does not exist.

**An anchor is not a comment:** a comment line holding only the tool's name, a colon and a name
marks where an `add` command writes, and is left where it is.

### Why

- **A comment is paid for every time.** It costs tokens to write and again on every read, by every
  agent, for as long as the file lives.
- **Agents over-read comments.** A remark becomes a rule nobody made: an agent that reads *"this must
  stay first"* arranges its work around it, whether or not it was ever true.
- **A comment goes stale silently.** Nothing fails when the code moves and the comment does not.
- **History in comments points outside the code.** A brief's name, a decision's code, the owner's words
  or a date in the source sends the reader to a document they may not hold, and says nothing without it.

### What a comment never is

- A restatement of the code beneath it, or of a signature in a doc comment.
- History: what the code used to do, which brief or decision changed it, who asked, when.
- A citation of any working document: a brief, an arc, a plan, a spec, a decision record, a review.
- A note to a later agent, a `TODO`, a section banner.

A doc comment on something exported is held to the same test: it says only what the name and the type
cannot.

### Comments already there

Code edited under a comment takes the comment through the test: it is removed unless it passes, and
rewritten without its history if it does. ⛔ No sweep through files a change does not otherwise touch,
unless the owner asks for one.

### Tests

A pin is computed, or it guards a fact no other test states.
New adversarial inputs are rows in a cases file.

## A state is named once

⭐ **A state that code carries as several flags, nullable fields or a pattern of records is named
once:** its states and its transitions live in one type or one function that every user calls. A
second place that works out the same state for itself is a defect, and every review asks whether the
change adds one.
