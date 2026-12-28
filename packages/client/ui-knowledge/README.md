---
description: "Offer the knowledge-base `@` source in the composer: browse the tenant's libraries and documents, search passages, and carry the scope back to the prompt."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-knowledge

English | [中文](README.zh.md)

## Summary

The knowledge plugin adds a knowledge-base source to the composer's `@` reference panel and the evidence surfaces around an answer. A reader browses the libraries assigned to the account, opens one to see its documents, searches passages by keyword, and sends the selected scope back into the draft. The turn tail, answer source cards, and the evidence panel reuse the same projection, so what the model cited stays inspectable after the answer lands.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The Web shell mounts this plugin on the conversation composition; no configuration fields exist. The panel reads the tenant's libraries through the gateway-injected knowledge API. Each request carries the calling Session id in `x-dsh-session-id`; the library cache is keyed by Session and cleared on `dsh-vos-host-changed`, so a Session switching VOS hosts sees that host's libraries.

<a id="understand-the-implementation"></a>
## Understand the implementation

`index.ts` registers the locale namespace, the `conversation.user.text.node` slot that renders the `@` chip, and the turn-tail participant; `locales.ts` owns the `knowledge` namespace. The panel, search, and evidence views live beside the chip and read through one projection so scope selection survives a draft edit.

## Model Experience

### Selected knowledge scope

#### What the model sees

The model sees the selected scope as `@` references in the user text and answers with citations the source cards render; the plugin itself adds no tool calls.

#### Token effect

Passage text enters the prompt only when the reader attaches a scope; chips and panel copy never enter a request.

#### KV Cache effect

No tool declarations or fixed prompt prefix are added, so the cached prefix is unchanged.

## Known Limitations and Deferred Work

- **Search is keyword-based.** The panel sends the query verbatim; semantic or hybrid retrieval is the backend's job and the UI does not yet expose ranking controls.
- **No upload path.** Documents are read-only here; adding one happens in the VOS knowledge app, not the composer.
- **Scope does not persist across reloads.** A draft that survives a reload keeps its text but the picked libraries reset.

<a id="dev-note"></a>
### Dev Note

- The gateway owns tenant scoping; the plugin renders whatever list the read returns and must never filter it client-side.
- Copy routes through the `knowledge` namespace; keys live in `locales.ts` with `zh` as the key-set source of truth.
