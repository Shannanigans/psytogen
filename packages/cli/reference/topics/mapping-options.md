# Options of check, map and diff

```text
  root                  the repository root; default "." (the current
                        directory); for check and map with no --service, a root
                        inside the service whose psytogen.ts service.path it
                        ends with is taken as that service, and its project root
                        is found

Options, check, map and diff:
  --service <dir>       the service's directory relative to the root, holding
                        psytogen.ts; default: the service the root is inside, as
                        above, else the root when it holds psytogen.ts, else the
                        one directory directly under it that does
  --include <glob>      a tree glob relative to the root; repeatable;
                        default the settings' include, else **/*.ts and **/*.tsx
  --external <dir>      a directory of external (generated) code relative to the
                        root; repeatable; default the settings' external, else
                        none
  --reader <name>       none | fastify-trpc; default the settings' reader,
                        else none; a service whose package.json lists
                        fastify or @psytogen/flow among its dependencies, with
                        no reader given and none in its settings, is refused
  --out <file>          write the output to this file; print nothing to stdout
  --help, -h            print the usage; with --all, the whole reference
```

The three commands, and every other that maps the project (`view`, `versions`,
`resume`, `migrate`, `eval`), import the project's `psytogen.ts` and the
declaration files the convention names, and so run its code: do not run one on
an untrusted branch outside a sandbox.
