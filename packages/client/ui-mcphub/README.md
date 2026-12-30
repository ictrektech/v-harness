---
description: "Show the MCPHub service list in the Web shell: which services the reader may call, which tools each exposes, and the per-service start, stop, and reload controls."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-mcphub

English | [中文](README.zh.md)

## Summary

The MCPHub service page mounts as a top-level Web app at `/#/app/com.ictrek.mcphub/mcphub`. A signed-in reader sees every MCP service the gateway exposes to their tenant, the tools behind each service with enabled or disabled previews, and the recorded Agent mounting choice. The per-service controls start, stop, and reload a service and relay MCPHub's own verdict back beside the row. The page reads only what the gateway already resolved; it never talks to MCPHub directly.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The Web shell slot-map mounts `McphubPage` under the main slot for the MCPHub app id; consumers pass the runtime, locale, and injected `McphubFace` calls (`load`, `loadTools`, `loadSelection`, `saveSelection`, `act`). No other package imports this one. The page sends the current main-view Session id as `x-dsh-session-id` on every gateway request, so the Desktop bridge reaches MCPHub on that Session's selected VOS host.

<a id="understand-the-implementation"></a>
## Understand the implementation

`McphubPage.tsx` renders the heading, routing badge, refresh, and the manage link; the manage link stays hidden inside the Desktop application, where the platform shell is absent. The body branches over the snapshot states (absent, unauthorized, failure, empty, listed) and renders one row per service with its visibility and status labels. `McphubPanelIcon.tsx` supplies the sidebar glyph. All copy routes through the `mcphub` locale namespace; statuses and visibility labels fall back per key.

## Model Experience

None, as this package only renders the MCPHub service list the gateway already read, adding no model input.

#### KV Cache effect

None; the service list travels between the gateway and the browser and never enters a request.

## Known Limitations and Deferred Work

- **Read-only over MCPHub.** Creating, sharing, and editing services stay in MCPHub; the page surfaces only what the gateway already authorized for the reader.
- **No live status stream.** The list refreshes on demand; a service flipping state between refreshes shows stale rows until the next read.

<a id="dev-note"></a>
### Dev Note

- The page is read-only over MCPHub: every action goes through the injected `act` call, and the gateway relays MCPHub's authorization verdict for the current user.
- `MCPHUB_APP_URL` is the platform-shell address the manage link opens; keep it in sync with the VOS app registry id.
