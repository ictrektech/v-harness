---
kind: upgrade-guide
description: "VOS 版移除内置 MROffice 技能及对应的租户套接字路由。"
---

# VOS 版移除 MROffice 技能

[English](guide.md) | 中文

## 变更

v-harness VOS 版 `0.2.3-alpha.2.vos.09` 移除内置 `/mroffice` 技能及其 CLI，同时移除租户 `voffice.sock` 上的 `POST /mroffice/mcp` 和 `DELETE /mroffice/mcp` 路由。访问这些套接字路由会收到 HTTP 403，`error` 为 `route-not-allowed`。

## 迁移

1. 从脚本中删除对 `/opt/v-harness/skills/mroffice/scripts/mroffice.mjs` 及上述套接字路由的调用。
2. 打开 **设置 → 产品技能 → VOS 服务**，确认列表中没有 MROffice。已有的 Agent 会话集成可继续参阅 **设置 → API 文档**。
