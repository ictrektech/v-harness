---
description: "列出通过 vh-service 在当前环境启动的 Web 服务，并在每行旁提供打开以及启动、重启、停止和删除控制。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-services

[English](README.md) | 中文

## 概述

服务面板显示本租户在当前环境通过 `vh-service run` 注册的所有 Web 服务，包括运行或停止状态以及打开地址。每行提供打开以及启动、重启、停止和删除菜单，读取或操作失败会显示在控件旁而不是以 toast 呈现。面板是 Web 外壳服务分组下的顶层标签页，不进入对话记录。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

Web 外壳在服务标签页下挂载 `ServicesBody`；使用方传入运行时、语言以及注入的读取和操作调用。必须先选中会话——面板读取当前会话所在环境的服务。读取与操作请求在 `x-dsh-session-id` 中携带当前主视图会话 id，打开链接以 `sessionId` 路由参数携带它，因此 v-harness Desktop 桥会定位到该会话所选 VOS 主机。

<a id="understand-the-implementation"></a>
## 理解实现

`index.ts` 注册语言命名空间和标签页组合；`ServicesBody.tsx` 渲染列表、逐行打开链接与更多菜单，以及正在启动、重启、停止或删除的服务状态。状态名称与失败文案走 `uiServices` 命名空间。

<a id="model-experience"></a>
## 模型体验

### 服务管理面板

#### What the model sees

无；面板管理人类通过 `vh-service run` 启动的服务。Agent 通过自身的网关工具读取服务，而不是通过本 UI。

#### Token effect

无；服务状态只在网关与浏览器之间传递，从不进入请求。

#### KV Cache effect

不添加工具声明或固定提示词前缀，因此缓存前缀保持不变。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- **没有创建表单。** 注册服务在终端中通过 `vh-service run` 完成；面板只管理现有注册。
- **没有日志查看器。** 行操作会停止或重启进程；读取其输出仍需终端。
- **停止没有确认。** 停止操作立即执行；删除服务前会先确认。

<a id="dev-note"></a>
### 开发备注

- 服务注册表与进程句柄由网关拥有；面板为每个操作转达网关的结论。
- 文案走 `uiServices` 命名空间，以 `zh` 作为键集合的事实来源。
