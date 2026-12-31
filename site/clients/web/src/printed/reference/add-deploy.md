# `psytogen add deploy`

## Usage

```text
  psytogen add deploy --target <provider> [root]
                                   add a project's image and the port a
                                   provider deploys it by

add deploy:
  --target <provider>   railway, whose adapter Psytogen supplies, or the name
                        of one whose adapter you write, as add adapter takes a
                        name. Not given, it is asked for on a terminal, Enter
                        taking railway; elsewhere the add is refused
  root                  as add module; default "."
  Writes Dockerfile, .dockerignore, deploy/ (the script run before a version
  goes live, the operator's shell, what sheds development's packages, and
  README.md, the path from the project to a live one); the module Deploy, its
  port deploy, the commands deploy.prepare, .missing, .live, .logs and .shell,
  and the provider's adapter, chosen by DEPLOY in env.ts; makes prisma and
  @psytogen/cli dependencies. For railway also .railway/railway.ts. A file
  there already is left alone, and a setting .railway/railway.ts does not name
  is printed to add by hand.
  Refused, writing nothing: no server, a name no adapter can have, a module
  Deploy of your own, an anchor missing
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

`add deploy` gives a project with a server what it is deployed by. No
provider is taken unasked: where nothing can be asked, standard input or
output being no terminal, it is refused, exit 2. The recipe's line holds the
target chosen.

What differs from one provider to another is an adapter of the port `deploy`,
in a directory of its own under `backend/src/modules/Deploy/adapters/deploy/`.
With `--target railway` it is whole. With any other name it is blank, so
`pnpm typecheck` names each member you have still to write, and the adapter's
test fails; everything else is the same as Railway's. The members, and how to
write them: [a project's deployment](../topics/project-deploy.md), *Another
provider*. [`add adapter Deploy.deploy.<name>`](add-adapter.md) writes a blank
one beside those there. `DEPLOY` keeps naming the first until you change its
default in `backend/src/providers/env/env.ts`, which the add says.

The path is kept in the project's `deploy/README.md`, in order: what to set,
the first deploy, the first admin, email, a backup rehearsed; then a later
version, a deploy that failed, a restore, what is lost when, and what none of
this does.

The settings `.railway/railway.ts` names are those of `.env.example`. After an
add that brings one, or a bucket, run it again: it writes nothing over, and
prints each line the file lacks: the setting's own, and what it names, such as
the bucket. By any provider, `pnpm command deploy.missing` answers which
settings a start needs and the host does not hold.
