# Railway

What only you can do there, and what to know of it. The path is [deploy/README.md](../../../../../../../deploy/README.md).

## Once

1. Install Railway's command line and sign in: `railway login`. Make a project and link this directory to it: `railway init`, giving it the name `.railway/railway.ts` states, or `railway link` for one you have. **Before any other line, type `railway status` here and see that it names this project and the environment you mean.** A directory with no link of its own may take the link of one above it, and each command below would then change that project. `RAILWAY_PROJECT_ID` and `RAILWAY_ENVIRONMENT_ID`, set in your terminal, name both without a link.
2. `pnpm command deploy.prepare` applies `.railway/railway.ts` and gives the server its domain. It shows what it will change and asks; `railway config plan` shows it alone. Run by a script or an agent, with no terminal to answer on, it is refused and changes nothing: read the plan, then run `railway config apply --yes` and, where the server has no domain, `railway domain --service server`. The project's name in the file must be the linked one's. If the domain is refused, *Failed to create service domain*, wait a minute and run it again: it makes nothing twice. Seen on a server made a few seconds before, and gone within a minute; Railway gave no reason. The server and its pages are built for that domain (`RAILWAY_PUBLIC_DOMAIN`): for one of your own, write its origin over it in the file, then prepare and deploy again.
3. Set your settings, each one the file names with `preserve()` that you need: in Railway's dashboard, the service `server`, its *Variables*. Seal each secret there, so that nobody reads it back. The others there too, or by `railway variable set NAME=value --service server --skip-deploys`. If the dashboard says that a change waits to be deployed, deploy it.

Applying the file deletes each variable of the server that it does not name: give one of your own a `preserve()` line first. An apply that deletes anything is refused until you run `railway config apply --confirm-destructive` yourself, and one that changes the server deploys it again by itself.

A bucket's region is stated in the file and cannot be changed later. A bucket whose name another environment of the Railway project holds is applied without being made and without a word: name it otherwise in a second environment.

`pnpm command deploy.live` uploads what this directory holds, committed or not, but for what `.gitignore` names. It prints the build, and ends once Railway marks the deployment active, which it does when `/health` answers, or failed.

## The shell

Railway reaches the server by SSH, with a key registered once on your Railway account: `pnpm command deploy.shell` asks for one the first time, or `railway ssh keys add` registers one (https://docs.railway.com/cli/ssh). The key is your account's, not this project's: keep it yours alone, and out of CI, which needs no shell.

Railway's documentation of `railway ssh` names no member it keeps out: take every member of the Railway project to be able to open it, with a key of their own. The project's events hold each session: its key, the address it came from and when, and not what was typed.

A server you stop from its own shell ends cleanly, and Railway starts again only one that fails. After a deploy that failed, `railway restart` answers that the deployment is not restartable: deploy again.

## What not to rely on

- **Railway's own backups.** They need a workspace on a plan that has them, and a schedule set without one is taken silently and copies nothing. Use `add backup`, or look for the backup itself in the dashboard.
- **`TRUST_PROXY` set to a list of proxies.** Railway writes `X-Forwarded-For` anew: first the visitor's address, then one of its own edge's, which changes from request to request. `true` counts the first. By a list, every visitor would share the edge's few.
- **No record of your visitors.** Railway logs every request: the address it came from, its path, the time, the answer and what the browser calls itself. What was typed into a form was not found in it. `railway logs --http` prints it; how long it is kept is Railway's to say. Tell your visitors of it where your site says what it keeps.
- **Telling callers inside Railway's private network apart.** Railway's edge replaces a forged address, and such a caller does not pass it. Run nothing you do not trust in the same Railway project.

## Not tried

The five commands `pnpm command deploy.<name>` were run against Railway, from macOS and by a script, on a project named by `RAILWAY_PROJECT_ID` and `RAILWAY_ENVIRONMENT_ID`. Not tried:

- These commands in a linked directory, as *Once* has it; on Linux; or typed by a person at their own terminal.
- A deploy killed while it works.
- `railway init`: the walks used a project that was there. Nor was a variable sealed in the dashboard, nor an SSH key registered by the shell's line.
