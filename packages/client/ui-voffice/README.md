---
description: "Offer the V-Office `@` source in the composer: browse every document in the tenant's V-Office and attach one as a draft reference."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-voffice

English | [中文](README.zh.md)

## Summary

The V-Office plugin adds the tenant's V-Office documents to the composer's `@` reference panel. A reader browses all documents at once — Word documents, spreadsheets, presentations, and PDFs — and attaches one to the draft; the descended `@…/` reference is what the model reads. The source stays read-only: creating and editing documents happens in V-Office itself.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The Web shell mounts this plugin on the conversation composition; no configuration fields exist. The document list comes from the gateway-injected V-Office read. Each listing carries the calling Session id in `x-dsh-session-id` and each opened editor link carries it as `sessionId`, so the v-harness Desktop bridge targets the Session's selected VOS host.

<a id="understand-the-implementation"></a>
## Understand the implementation

`index.ts` registers the locale namespace and the `@` source entry; the panel lists documents with their kind label and writes the descended folder reference into the draft. The folder token deliberately carries no space — the reference trigger ends at whitespace, so a spaced name would break the `@…/` draft.

## Model Experience

### V-Office document reference

#### What the model sees

The model sees the attached document as the `@` reference the panel wrote; the plugin adds no tool calls and no extra prompt text.

#### Token effect

The referenced document enters the prompt only when attached; the panel's copy never does.

#### KV Cache effect

No tool declarations or fixed prompt prefix are added, so the cached prefix is unchanged.

## Known Limitations and Deferred Work

- **Read-only.** No create, rename, or delete from the panel; those live in V-Office.
- **Flat listing.** The panel shows every document without folders or search; volume beyond a screenful has no filter yet.
- **No preview.** Attaching references the document; the composer does not render its content.

<a id="dev-note"></a>
### Dev Note

- The gateway scopes the listing to the tenant; the plugin renders what the read returns.
- Copy routes through the `ui-voffice` namespace with `zh` as the key-set source of truth.
