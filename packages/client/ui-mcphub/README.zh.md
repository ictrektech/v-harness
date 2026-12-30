---
description: "在 Web 外壳中显示 MCPHub 服务列表：读者可以调用哪些服务、每个服务暴露哪些工具，以及逐个服务的启动、停止和重载控制。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-mcphub

[English](README.md) | 中文

## 概述

MCPHub 服务页面作为顶层 Web 应用挂载在 `/#/app/com.ictrek.mcphub/mcphub`。已登录的读者能看到网关向本租户暴露的每个 MCP 服务、每个服务背后的工具及其启用或禁用预览，以及已记录的 Agent 挂载选择。逐服务控制支持启动、停止和重载服务，并在行旁回传 MCPHub 自身的结论。页面只读取网关已经解析好的内容，从不直接访问 MCPHub。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

Web 外壳的插槽映射在 MCPHub 应用 id 的主插槽下挂载 `McphubPage`；使用方传入运行时、语言以及注入的 `McphubFace` 调用（`load`、`loadTools`、`loadSelection`、`saveSelection`、`act`）。没有其它包导入本包。页面把当前主视图会话 id 作为 `x-dsh-session-id` 传给每个网关请求，桌面端据此定位该会话所选 VOS 主机上的 MCPHub。

<a id="understand-the-implementation"></a>
## 理解实现

`McphubPage.tsx` 渲染标题、路由标记、刷新按钮和管理链接；管理链接在桌面应用内隐藏，因为桌面端没有平台外壳。主体按快照状态分支（缺失、未授权、失败、空列表、已列出），每个服务渲染一行，显示可见性与状态标签。`McphubPanelIcon.tsx` 提供侧栏图标。全部文案走 `mcphub` 语言命名空间；状态与可见性标签按 key 回退。

<a id="model-experience"></a>
## 模型体验

None, as this package only renders the MCPHub service list the gateway already read, adding no model input.

#### KV Cache effect

None; the service list travels between the gateway and the browser and never enters a request.

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- **对 MCPHub 只读。** 创建、分享和编辑服务仍留在 MCPHub；页面只展示网关已经为读者授权的内容。
- **没有实时状态流。** 列表按需刷新；两次刷新之间切换状态的服务在下次读取前会显示旧行。

<a id="dev-note"></a>
### 开发备注

- 页面相对 MCPHub 只读：每个操作都通过注入的 `act` 调用完成，由网关转达 MCPHub 对当前用户的授权结论。
- `MCPHUB_APP_URL` 是管理链接打开的平台外壳地址；需与 VOS 应用注册表 id 保持一致。
