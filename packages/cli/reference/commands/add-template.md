# `psytogen add template`

## Usage

```text
  psytogen add template <Module>.<name> [root]
                                   add a template to a module: its text,
                                   its slots and a test

add template:
  <Module>.<name>       a module add module wrote, and the template's name:
                        a lower-case letter, then letters and digits, at
                        most 32; no word JavaScript reserves, nor template
  root                  as add module; default "."
  Writes templates/<name>/<name>.ts and its test under
  backend/src/modules/<Module>/. A file already there is skipped, never
  changed. Refused and printed as add module. Takes no option
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

`add template <Module>.<name> [root]` writes a template in a directory of its
own, `templates/<name>/`, the module's templates root:
`export const <name> = template({ name: "<name>", slots: Schema.Struct({ name:
Schema.String }), text: "Hello {{name}}.\n" })`, `template` from
`@psytogen/flow`, and `<name>.test.ts` rendering it. A slot is text and
`render` is given every slot: a slot typed otherwise, one left out, even one
typed optional, or an object, an array, `undefined` or `null` given to one,
does not compile. A service renders it between its yields,
`<name>.render({ … })`, each `{{<slot>}}` of the text filled with its slot's
string, nothing in the text evaluated; a hole whose slot holds no string, as a
value cast past the types may, throws `HoleUnfilled`, one line naming the
template and the slot, never the value, and nothing is rendered: a defect,
never a refusal, so a service's caller meets the server's error and a flow's
run fails. A gateway sends what it renders.

The unit template-calls, on `fastify-trpc`, reads each `template(…)` in place:
the template its directory is, with its slots, the files but tests importing
it (`importedBy`), and its directory's files and hash, which hold its text. Any
other form, a call outside its directory, a name other than its directory's,
slots not one `Schema.Struct({ … })` or a text that is no literal, is one line
of unread text naming the form to use. A hole of its text no slot names is
`template-hole-unslotted` at its file, under the check `templates-declared`. No
template is declared: a directory under a templates root that calls no
`template(…)` is read in place, its slots its files' holes, and is one line of
unread text at the directory naming the form, `…: no call`.

See also: [declarations](../topics/declarations.md),
[the add commands](../topics/the-add-commands.md),
[exit codes](../topics/exit-codes.md).
