---
description: "在输入法的 `@` 引用面板中提供 V-Office 来源：浏览租户 V-Office 中的所有文档，并把文档附加为草稿引用。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-voffice

[English](README.md) | 中文

## 概述

V-Office 插件把租户的 V-Office 文档加入输入法的 `@` 引用面板。读者一次性浏览全部文档——Word 文档、电子表格、演示文稿与 PDF——并把其中一个附加到草稿；模型读取的是下钻后的 `@…/` 引用。该来源是只读的：创建和编辑文档仍在 V-Office 中进行。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

Web 外壳在对话组合处挂载本插件，没有任何配置字段。文档列表来自网关注入的 V-Office 读取接口。每次列表请求在 `x-dsh-session-id` 中携带调用会话 id，每个打开的编辑链接以 `sessionId` 携带它，因此 v-harness Desktop 桥会定位到该会话所选 VOS 主机。

<a id="understand-the-implementation"></a>
## 理解实现

`index.ts` 注册语言命名空间和 `@` 来源条目；面板按类型标签列出文档，并把下钻后的文件夹引用写入草稿。文件夹 token 故意不含空格——引用触发在空白处结束，带空格的名称会破坏 `@…/` 草稿。

<a id="model-experience"></a>
## 模型体验

### V-Office 文档引用

#### What the model sees

模型把附加的文档视为面板写入的 `@` 引用；插件不添加工具调用，也不添加额外提示词文本。

#### Token effect

被引用的文档只在附加时进入提示词；面板文案从不进入。

#### KV Cache effect

不添加工具声明或固定提示词前缀，因此缓存前缀保持不变。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- **只读。** 面板不能创建、重命名或删除；这些操作在 V-Office 中完成。
- **平铺列表。** 面板显示所有文档，没有文件夹或搜索；一屏之外的数量目前没有筛选。
- **没有预览。** 附加只引用文档；输入法不渲染其内容。

<a id="dev-note"></a>
### 开发备注

- 网关把列表限定在当前租户；插件原样渲染读取接口返回的内容。
- 文案走 `ui-voffice` 命名空间，以 `zh` 作为键集合的事实来源。
