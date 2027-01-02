# A project's upgrade

How a project Psytogen wrote takes a later release: its recipe replayed with
that release's command line, the project's own changes carried onto what it
writes. 0.14.0 is the first version made public, so nothing crosses to it. Each
later release says, in this topic, what it changes and what a project does about
it, beside the steps below, which hold for every release. No command runs them
all.

## A flow changed while its instances run

An instance is started at the `version` its flow's call states, and that
version alone runs it. A change to the body that a waiting instance would not
replay raises `version`. What is open is then drained or migrated. A deploy
whose flow differs from the last one's, its version the same, with instances
open at it, is stopped by its plan until the version is raised or that change is
named safe ([plan](../commands/plan.md), *A flow changed, its version the
same*).
With the new version in the code, `pnpm psytogen migrate <Module>.<flow>`
writes nothing and prints a line for each open instance of another version.

**To drain** is to let each instance finish on the version it started at. Deploy
the new version beside a server still running the old one, on one database: each
runs the instances of its own version and writes nothing on the other's, and new
instances start at the new version once the old server takes no request. A
server says it leaves a version, once, when an instance of it first falls due
there, a signal or a timeout having come; of those that only wait it says
nothing, so what is left is read from `pnpm psytogen versions`, which counts
each flow's open instances at each version and names those that failed at an
older one ([versions](../commands/versions.md)): stop the old server once the
old version has `none open` or is not named. An older instance no server runs
waits, its signals on its inbox and nothing lost, until its version runs again
or it is migrated. One not worth either, waiting or held, is ended for good by
`pnpm psytogen end <flow id> --reason <text>`, with nobody waking it first.

**To migrate** is to carry an instance to the new version from the step it
stands at:

1. Change the body and raise `version`, `"1"` to `"2"`, in
   `backend/src/modules/<Module>/flows/<flow>.ts`. A step that keeps its name
   keeps its answer and does not run again; one that must run again is given
   another name.
2. `pnpm psytogen add migration <Module>.<flow> --from 1`
   ([add migration](../commands/add-migration.md)).
3. Write the history its test reads, of an instance started at version 1,
   without which the test is skipped:
   `pnpm psytogen history <flow id> --out
   backend/src/modules/<Module>/flows/<flow>.from-1.history.json`.
4. Write the function, `flows/<flow>.from-1.ts`. As written, `migration()`, it
   carries every answer and the input. Where `Input` gained or changed a field,
   the compiler does not say so, the old one being in no code: steps 5 and 7 do,
   `the input it would start with is not one version "2" of <flow> takes`.
   `transform` makes the new one, and the compiler holds it to `Input`:

   ```ts
   import { migration } from "@psytogen/flow";
   import type { Input } from "./fulfil.ts";

   export const from1 = migration({
   	transform: (old) => {
   		const { id } = old.input as { readonly id: string };
   		return { ...old, input: { id, rush: false } satisfies Input };
   	},
   });
   ```

   To leave out a step that recorded a wrong answer, and all after it, so that
   they run again, add `snapshot: (old) => old.snapshot({ before: "<step>" })`
   in it. That cut, as `--before <step>`, is made in every instance that
   holds the step: one long past it too, a paid order's price with it, and one
   that has not reached it is refused by a line of its own, the run going on and
   exiting 1. Where instances stand on both sides, `snapshot` decides from each
   one's journal, `old.facts`:

   ```ts
   snapshot: (old) => {
   	const holds = (name: string) =>
   		old.facts.some(
   			({ kind, payload }) =>
   				payload.step === name ||
   				(kind === "wait_ended" && payload.name === name),
   		);
   	return holds("price") && !holds("payment")
   		? old.snapshot({ before: "price" })
   		: old.snapshot();
   },
   ```

   or, where they are few, each is migrated by its id, those to be cut with
   `--before <step>` and the rest without.

   To rename a step and keep its answer, give each fact it wrote the new name;
   with the version raised and no such function, the step runs again:

   ```ts
   transform: (old) => ({
   	input: old.input as Input,
   	open: old.open,
   	passed: old.passed.map((each) => ({
   		...each,
   		payload:
   			each.payload.step === "price"
   				? { ...each.payload, step: "quote" }
   				: each.payload,
   	})),
   }),
   ```

   A step given a `key` is named by `keyed("<name>", <key>)`, of
   `@psytogen/flow/separators`, as the engine writes it. A timer's name is
   `payload.name`, there and in `open`.
5. `pnpm typecheck` and `pnpm test:unit`: the test shows the migration dry from
   each fact the recorded instance stood at.
6. Deploy the new version, `pnpm psytogen plan` clear on its database
   ([plan](../commands/plan.md)). An older server leaves a migrated instance to
   it.
7. `pnpm psytogen migrate <Module>.<flow>` prints, a line an instance, what it
   carries, the input a `transform` gave it and what it asks first, and writes
   nothing. Read each line, and decide here which cross: with `--apply` this
   command crosses every open instance of an older version. To leave some to
   drain, do not apply it to the flow: migrate each of the others by its id,
   `pnpm psytogen migrate <flow id> --apply`, and keep a server of the old
   version running for those left.
8. `pnpm psytogen migrate <Module>.<flow> --apply` writes it: each goes on as
   `<flow id>#2`. Run the command of step 7 again: it lists what is still at an
   older version, those refused and those left to drain, or says there is none.
   A failed instance is not open: the command's last line names those of older
   versions, and each is migrated by its id, going on at the step that failed it
   ([migrate](../commands/migrate.md)).

An agent type is migrated by the same steps from step 2: its version is its
loop's, raised by a release, and `--from` is the one the worker's line names.

## What you need

- The project's recipe, `psytogen-recipe.txt`: each line the release that
  ran a command, then the command ([the add commands](the-add-commands.md)).
- The release moved to: its version. Its command line is run by `pnpm dlx
  @psytogen/cli@<version>`, the version named. Without a network, or to a
  release that is on no registry, it is packed in a checkout of
  Psytogen at that release, `pnpm install`, then `pnpm release <version>
  <directory>`, and its command line installed from the
  tarballs: in an empty directory, a `package.json` depending on
  `"@psytogen/cli": "<version>"` and a `pnpm-workspace.yaml` naming each tarball
  under `overrides:`, `'@psytogen/cli': file:<directory>/psytogen-cli.tgz` and
  the six others; then `pnpm install`. Its `node_modules/.bin/psytogen` prints
  `psytogen <version>`; `new` refuses a release another build packed.

What is installed is verified as at the first install ([a project](project.md),
*Psytogen's packages*), and the command line runs beside no package of another
build.

## The method

1. **The old tree.** In the project, before its packages move,
   `pnpm psytogen drift --keep`: the project's own command line, the release
   the recipe names, replays the recipe in a directory of its own, `new`
   then each `add`, no shell, keeps it and names it `kept:`; each file it
   lists is the project's own change ([drift](../commands/drift.md)).

2. **The new tree.** The same by the release moved to, in the project: `pnpm dlx
   @psytogen/cli@<version> drift --keep`. A project holding `vendor/psytogen/`
   has that release's tarballs named, from the directory it was packed into:
   `<TOOL>/node_modules/.bin/psytogen drift --keep --psytogen <RELEASE>`, `TOOL`
   where that command line was installed; or, before this step, it goes over to
   npm: `<version>` written in each of the seven `overrides:` and
   `vendor/psytogen/` deleted. A line it refuses, one that release writes
   otherwise, is edited in the recipe and drift run again. It lists each file
   the new tree writes that the project changed or lacks; a file it does not
   list is the new tree's already.

3. **The project's own changes, carried.** The new tree is the base; the
   old tree says what the project changed. Carry content first (pages'
   text, documents), then styling, then logic, each checked before the
   next. File by file, every `node_modules` and `backend/generated/` left
   out:
   - one the project never edited, the same in the project as in the old
     tree, is the new tree's, or deleted where the new tree has none;
   - one only the project edited, the old and the new tree agreeing, is
     kept;
   - one both edited is merged: `git merge-file -p <the project's>
     <the old tree's> <the new tree's>` prints it, joining the changes that
     do not meet and marking those that do;
   - one the project deleted, which the old tree holds, stays deleted: the
     recipe holds the commands run, not what the project is;
   - one the old tree lacks is the project's own and kept, the lockfile
     among them; one only the new tree holds is added;
   - a migration is matched by its name after its stamp: the project's
     directory kept, and its SQL too once any database has it, since Prisma
     keeps the checksum of what it applied; one only the new tree holds is
     added.
     One whose SQL is taken from the new tree into the project's directory names
     that directory in its first block;
   - the recipe is the new tree's, each line naming the release moved to: the
     old tree of the next upgrade.

4. **The gates.** `pnpm install`, after `rm -rf node_modules` where the packages
   are tarballs, then `pnpm typecheck` first, since
   `psytogen check` reads the code and never compiles it, `pnpm lint`,
   `pnpm test:unit`, `pnpm psytogen check` and `pnpm test:integrated`.
   Before it is committed, `psytogen diff HEAD :worktree` shows each of
   Psytogen's packages moving under `psytogen` beside what the merge changed
   ([declarations](declarations.md)).

## Once it is deployed

What a fix reaches by depends on where it lies. One in Psytogen's packages, the
worker or an agent type's loop, comes with their version; one in a file the
project holds comes by the method above.

- An index, a column or a table the engine's store gains comes as a migration
  only the new tree holds, which `db:deploy` runs. A database without it is
  refused by the worker's check, naming it ([the store](the-store.md)).
- An agent type's loop whose steps changed has a higher version: what is open at
  the older one is migrated or ended, as any flow's (*A flow changed while its
  instances run*).
- Stop every server and worker of the older release before those of the new one
  start, unless the release says they may run together. Then `pnpm psytogen
  refold --apply` works out again each instance's row the older one kept
  otherwise, and the cost rows, which an older one does not keep
  ([refold](../commands/refold.md)).
- A kind of fact or a flow whose personal data is marked otherwise than before
  is due a `pnpm psytogen backfill`, once no server of the older code runs
  ([backfill](../commands/backfill.md)); a server names each as it starts.
- A migration that renames or removes what the older code uses is made in two
  deploys: add first, remove once no server runs that code ([a project's
  deployment](project-deploy.md), *Where the new version never starts*).
