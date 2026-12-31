# Settings

```text
Settings:
  psytogen.ts may export settings, the defaults for its service:
    export const settings = { include?: string[]; external?: string[];
      reader?: "none" | "fastify-trpc";
      packages?: Record<string, string>;
      exceptions?: { table: string; op; file: string; why: string }[];
      optOuts?: { file: string; why: string }[] };
  a flag overrides one field; a repeatable flag replaces the whole list.
  packages maps a workspace package's name to its directory, so an import of
  it by name is checked; they are found from each package.json at the root and
  one and two levels below it, and the settings' packages override them.
  Any other key is refused in one line, exit 2. exceptions lists each excused
  write, its table, op and file, with why (see tables). optOuts lists each file,
  relative to the project root, where code
  outside its form is allowed, with why (see readers); a name that is no file
  the project holds (a directory, a pattern, an absolute path or one with ..)
  is refused in one line, exit 2.
```

Defaults for `--include`, `--external`, `--reader` and workspace `packages` live
in a `settings` export in the service's `psytogen.ts`;
a flag overrides its field;
`diff` takes the three flags too, applied to both sides, each side's own
`settings` filling what is not given.
