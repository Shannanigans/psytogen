# A project's policies

What a project puts to its people, after `psytogen add policies`; its briefing
keeps a short bullet and points here.

- Policies: `backend/src/modules/Policies/policies.ts` states each as
  `policy({ name, asks, versions })` of `@psytogen/runtime`, the one form the
  map reads ([readers](readers.md)), its texts markdown files beside it.
  `asks` is `nothing`, a notice nobody answers; `acceptance`, terms to accept;
  or `consent`, which a person may decline or withdraw. The one written,
  `terms`, is an example: replace its text and its day before anyone signs up.
  Whoever accepted the example is not asked again for a text put in its place,
  since an acceptance is held to the version's number: publish yours then as
  version 2 with `askAgain: true`.
- A new version is a file and an entry: write `policies/<name>/<n>.md`, add
  the version last, with the day it holds from, 00:00 UTC, and deploy before
  that day. Never edit the text of a version already in force: its `hash`
  names the words a person was shown, and `diff` prints the edit. A new
  policy is another `export const` of the same file; nothing else lists it.
  Each version's day is later than the day of the one before: two on one day
  stop the server as it starts, naming the policy, and `psytogen check` says
  nothing of it ([readers](readers.md#policies)).
  In a project with [GDPR support](project-gdpr.md) a policy in force that
  asks `acceptance` stops every signed-in person until they accept it, and one
  that asks `consent` stops nobody: each is asked it once at sign-in, to agree
  or decline, and once more at each sign-in until they do either
  ([a person is asked](project-gdpr.md#a-person-is-asked)).
- `registry.ts` holds `registry`, the policies among that file's exports, any
  other export passed over, and `versionOf`, the version a day answers, which
  asks `inForce` and nothing else. Only `Policies/policies.ts` is served: a
  policy stated in another module is drawn on the map and read by nobody.
- `policies.read({ name, version? })`, a public tRPC query, answers the
  version in force today, or an earlier one by its number: `name`, `asks`,
  `version`, `from`, `text`, `hash`, and `versions`, those in force so far,
  newest first. Anyone may call it (`rule.ts`, `mayRead`), under the request
  cap. A name that is not there, a version that is not there and one to come
  are refused `not found` in the same words, so a text is not told before its
  day.
- A page: `psytogen add page <name> --path </p> --policy <policy>`, with
  `--render server` for an `ssr` client. It is open to anyone and shows the
  version in force, its number and its day; `?version=<n>` shows an earlier
  one, and links to each. In a project with GDPR support its line in the
  client's `src/policy-pages.ts` gives the page that asks for terms its link
  ([a person is asked](project-gdpr.md#a-person-is-asked)). Its client's
  `src/PolicyDocument.tsx` shows the text by `react-markdown` with
  `remark-gfm`, pinned in that client's `package.json` by such a page alone.
  HTML written in the file is shown as
  text and an address that would run a script is emptied: add no plugin that
  renders HTML. An image of another origin is not loaded: the server's
  content-security policy refuses it. An `ssr` page may be kept by a shared
  cache for five minutes, no longer, so a new version is on it at most five
  minutes after its day begins at 00:00 UTC.
