---
description: "Offer the VOS application containers as a composer `@` source: browse the tenant's assigned containers and reference files inside one."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-vos-container

English | [中文](README.zh.md)

## Summary

The VOS-container plugin adds the tenant's application containers to the composer's `@` reference panel. A reader picks a container — the per-app directories the platform assigns, such as v-office or V-Lens — and references a file inside it; the descended `@…/` reference is what the model reads. The plugin renders only what the platform projects; access control stays in the platform's authorization panel.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The Web shell mounts this plugin on the conversation composition; no configuration fields exist. The container list comes from the gateway-injected read of the platform's volume projection.

<a id="understand-the-implementation"></a>
## Understand the implementation

`index.ts` registers the locale namespace and the `@` source entry; the panel lists containers with a back navigation into one container's files. The folder token deliberately carries no space — the reference trigger ends at whitespace, so a spaced name would break the `@…/` draft.

## Model Experience

### VOS container file reference

#### What the model sees

The model sees the referenced file as the `@` reference; the plugin adds no tool calls and no extra prompt text.

#### Token effect

The referenced file enters the prompt only when attached; panel copy never does.

#### KV Cache effect

No tool declarations or fixed prompt prefix are added, so the cached prefix is unchanged.

## Known Limitations and Deferred Work

- **No content preview.** The panel lists names only; seeing a file's content still requires opening it in its owning app.
- **No search.** Browsing is hierarchical; a container with many files has no filter yet.
- **Read-only.** Nothing writes through the panel; the container mounts stay platform-owned.

<a id="dev-note"></a>
### Dev Note

- The platform projects the containers; the plugin never guesses availability and renders the returned list as is.
- Copy routes through the `ui-vos-container` namespace with `zh` as the key-set source of truth.
