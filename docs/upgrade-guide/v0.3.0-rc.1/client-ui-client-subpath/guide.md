---
kind: upgrade-guide
description: "The client-ui primitives, slots, and dockkit package roots become Host-side stubs; components, hooks, and types move to the /client subpath."
---

# Client UI package roots become stubs; imports move to `/client`

English | [中文](guide.zh.md)

## Change

`@deepseek-ai/dsh-client-ui-primitives`, `@deepseek-ai/dsh-client-ui-slots`, and `@deepseek-ai/dsh-client-ui-dockkit` each expose two entries now:

- the package root is a Host-side stub exporting only an empty `apply()`, the plugin body of the cordis `immediately` Client row; a Loader row naming the root keeps working;
- `/client` carries everything a browser imports: components, hooks, types, and the `LocaleNamespaceMap` and `SlotMap` declaration-merging modules.

Imports of components, hooks, or types from the package root no longer compile (and at runtime resolve to the stub). Augmentations written against `@deepseek-ai/dsh-client-ui-slots` no longer reach the interfaces: the merged interfaces live behind `/client`, so an augmentation naming the root silently matches nothing. The stylesheet imports of `client/index.ts` are the reason for the split: only a browser bundle can load them, and the Host Loader must never evaluate that module.

This affects client plugin authors, test harnesses, and any package that imports these three packages' symbols or augments their maps. Host `cordis.yml` rows are unchanged.

## Migration

1. In every client module, point symbol imports at the subpath:

   ```ts ignore-check
   // before
   import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
   // after
   import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
   ```

2. Point `declare module` augmentations at the subpath too:

   ```ts
   declare module '@deepseek-ai/dsh-client-ui-slots/client' { /* ... */ }
   ```

3. Keep `cordis.yml` rows naming the package root as they are: the root is the Host face of the Client row.

4. Confirm with `pnpm run typecheck`, which fails on a root import of a moved symbol (`Module has no exported member`), and run the client tests, whose jsdom lane rejects a Host stub render.
