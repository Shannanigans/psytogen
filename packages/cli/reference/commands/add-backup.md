# `psytogen add backup`

## Usage

```text
  psytogen add backup [root]        add copies of a project's database, taken
                                   on a schedule and restored from a shell

add backup:
  root                  as add module; default "."
  Writes the module Backup: its port, the adapter store, which keeps a sealed
  copy in the project's own file store, the flow that takes one a day and one
  a week, and the commands backup.take, backup.list and backup.restore.
  Refused, writing nothing: no server, no file store (psytogen add files
  first), a module Backup it did not write, an anchor missing
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

`add backup` is run by a project that keeps files
([add files](add-files.md)), since a copy is kept where they are. It adds no
package. The setting `BACKUP_KEY` is yours to make, and the server does not
start in production without it. After `add deploy --target railway`, run that
again: it prints the setting's line for Railway's file.

What a copy holds, what it protects against and what it does not, the
schedule, a restore step by step, and another way of taking copies:
[a project's backups](../topics/project-backup.md).
