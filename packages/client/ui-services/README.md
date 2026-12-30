---
description: "List the web services started in the environment through vh-service, with open plus start, restart, stop, and remove controls beside each row."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-services

English | [中文](README.zh.md)

## Summary

The services panel shows every web service the tenant registered through `vh-service run` in this environment, with its running or stopped state and the address to open it. Each row offers open and a menu for start, restart, stop, and remove, and reports read or action failures beside the controls instead of as a toast. The panel is a top-level tab in the Web shell's services group and stays out of the conversation transcript.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The Web shell mounts `ServicesBody` under the services tab; consumers pass the runtime, locale, and injected read and action calls. A session must be selected first — the panel reads the services of the current session's environment. The read and action requests carry the current main-view Session id in `x-dsh-session-id`, and open links carry it as the `sessionId` routing parameter, so the v-harness Desktop bridge targets the Session's selected VOS host.

<a id="understand-the-implementation"></a>
## Understand the implementation

`index.ts` registers the locale namespace and the tab composition; `ServicesBody.tsx` renders the roster, the per-row open link and overflow menu, and the in-flight state of a starting, restarting, stopping, or removing service. State names and failure copy route through the `uiServices` namespace.

## Model Experience

### Service management panel

#### What the model sees

None; the panel manages services the human started through `vh-service run`. The Agent reads services through its own gateway tools, not through this UI.

#### Token effect

None; service state travels between the gateway and the browser and never enters a request.

#### KV Cache effect

No tool declarations or fixed prompt prefix are added, so the cached prefix is unchanged.

## Known Limitations and Deferred Work

- **No create form.** Registering a service happens in the terminal via `vh-service run`; the panel only manages existing registrations.
- **No log viewer.** Row actions stop or restart the process; reading its output still requires the terminal.
- **Stop is not confirmed.** A stop acts immediately; removing a service asks for confirmation first.

<a id="dev-note"></a>
### Dev Note

- The gateway owns the service registry and process handles; the panel relays its verdict for every action.
- Copy routes through the `uiServices` namespace with `zh` as the key-set source of truth.
