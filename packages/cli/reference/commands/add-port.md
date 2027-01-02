# `psytogen add port`

## Usage

```text
  psytogen add port <Module>.<name> [root]
                                   add a port to a module, its first adapter
                                   and the gateway binding it

add port:
  <Module>.<name>       the module, as add module took it, and the port's
                        name: a lower-case letter, then letters and digits, at
                        most 32; no word JavaScript reserves, nor port, bind,
                        gateway, bound or development
  root                  as add module; default "."
  Writes, under backend/src/modules/<Module>/: ports/<name>.ts, the port;
  adapters/<name>/development/index.ts and its contract test;
  gateways/<name>.ts, the binding and the gateway <name>. Inserts
  <MODULE>_<NAME> at env.ts's
  // psytogen:config and names it in .env.example and, after add deploy
  --target railway, in .railway/railway.ts. A file already there is
  skipped, never changed. Refused and printed as add module. Takes no option
  exit 0 written, or every file already there; 2 refused, one line on stderr
```

## Reference

`add port <Module>.<name> [root]` adds a port: one seam a module reaches a
system outside the project through, answered by any of several adapters, each
held to the port's contract. Nothing declares it; the map reads it from its
code (`@psytogen/flow`'s `port`, `adapter` and `bind`, the reader's unit
`port-calls`, [readers](../topics/readers.md)). For `Order.payments`:

- `ports/payments.ts`: the interface `Payments`, a placeholder member
  `send(id)`, the contract, a function taking the interface, and
  `export const paymentsPort = port("payments", contract)`.
- `adapters/payments/development/index.ts`:
  `export const development = adapter(paymentsPort, "development", () => …)`,
  the only kind of file that imports an outside system's package; and
  `index.test.ts` beside it, running it through
  `paymentsPort.contract(development.make())`.
- `gateways/payments.ts`: `const bound = bind(paymentsPort, { development },
  ORDER_PAYMENTS)` and `export const payments = gateway(bound.send, { sends:
  true, reaches: "the payments port's adapters" })`, which a service imports
  and yields as any gateway; the map draws it in that system's group.
- `ORDER_PAYMENTS` at `backend/src/providers/env/env.ts`: the adapter's name,
  read at each call; unset, `development` under `NODE_ENV=development`, and a
  call dies anywhere else. That, or a name no adapter holds, dies in one line
  naming the port and its adapters, never the value; each adapter is made
  once, when first chosen, and one whose making throws is made again. In a
  project deployed on Railway it is named in `.railway/railway.ts` too
  ([add deploy](add-deploy.md)), its value yours to set there.

The map draws the port in its module (`ports`): its interface's file and
members, its contract, each adapter with the packages its file imports and
the files that run it through the contract, and its binding's variable and
gateways, each `<Module>.<name>` as a service's are. An adapter no test runs
through the contract is the deviation
`adapter-uncontracted` (`ports-contracted`). A port, adapter or binding in
another form is one line of unread text naming the form to use; a port is
never declared, and a declaration file's export of `{ kind: "port" }` is
refused, one line naming the kinds.

See also: [add adapter](add-adapter.md), [add gateway](add-gateway.md),
[the add commands](../topics/the-add-commands.md),
[exit codes](../topics/exit-codes.md).
