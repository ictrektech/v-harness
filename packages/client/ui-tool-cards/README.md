---
description: "Render bundled product tools as keyed `tool.call.toolview` cards derived from the call's persisted arguments and presentation metadata."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-tool-cards

English | [中文](README.zh.md)

## Summary

Each bundled product tool gets a dedicated transcript card instead of the generic tool row. A card derives its view purely from the call's persisted arguments and `presentationMeta`, so replay reproduces it without live state; a card that cannot narrow its metadata renders the generic row. The first claimed tool is `image_studio_generate`, whose card shows the generated result with its workspace file and seed.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The client composition mounts this plugin on the conversation; it registers one keyed `tool.call.toolview` per claimed tool name. No configuration fields exist.

<a id="understand-the-implementation"></a>
## Understand the implementation

`index.ts` claims the tool names in `TOOL_KEYS` and injects the workspace file reader each card needs; `Cards.tsx` narrows the persisted call into a card view and falls back to the generic row when the metadata does not match. Copy routes through the `toolCards` namespace.

## Model Experience

### Product tool cards

#### What the model sees

None; cards render the `presentationMeta` the call already recorded. The model-facing tool definitions live with their owning packages.

#### Token effect

None; cards read persisted transcript data only.

#### KV Cache effect

No tool declarations or fixed prompt prefix are added, so the cached prefix is unchanged.

## Known Limitations and Deferred Work

- **One claimed tool.** Only `image_studio_generate` has a card; every other bundled product tool still renders the generic row until a card is written for it.
- **Metadata narrows, never fetches.** A card shows only what the call persisted; live status (an in-flight render, a progress fraction) has no surface yet.
- **No dark-theme artwork of its own.** Cards reuse shared tokens; a product-specific illustration set would need ui-theme coordination.

<a id="dev-note"></a>
### Dev Note

- A new card adds its name to `TOOL_KEYS` and a branch in `Cards.tsx`; the keyed slot replaces the generic row for that name only.
- Copy routes through the `toolCards` namespace with `zh` as the key-set source of truth.
