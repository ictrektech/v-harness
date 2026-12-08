---
kind: upgrade-guide
description: "VOS removes the bundled MROffice skill and its tenant socket route."
---

# MROffice skill removal on VOS

English | [中文](guide.zh.md)

## Change

v-harness VOS build `0.2.3-alpha.2.vos.09` removes the bundled `/mroffice` skill, its CLI, and the `POST /mroffice/mcp` and `DELETE /mroffice/mcp` handlers on the tenant's `voffice.sock`. Requests to those socket paths return HTTP 403 with `error: route-not-allowed`.

## Migration

1. Remove calls to `/opt/v-harness/skills/mroffice/scripts/mroffice.mjs` and the removed socket routes from your scripts.
2. Open **Settings → Product skills → VOS services** and confirm MROffice is absent. Existing Agent session integrations can keep using **Settings → API documentation**.
