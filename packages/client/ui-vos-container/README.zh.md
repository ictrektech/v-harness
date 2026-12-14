---
description: "在输入法的 `@` 来源中提供 VOS 应用容器：浏览分配给租户的容器，并引用容器内的文件。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-vos-container

[English](README.md) | 中文

## 概述

VOS 容器插件把租户的应用容器加入输入法的 `@` 引用面板。读者选择一个容器——平台分配的各应用目录，例如 v-office 或 V-Lens——并引用其中的文件；模型读取的是下钻后的 `@…/` 引用。插件只渲染平台投影的内容；访问控制保留在平台的授权面板中。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

Web 外壳在对话组合处挂载本插件，没有任何配置字段。容器列表来自网关注入的平台卷投影读取接口。

<a id="understand-the-implementation"></a>
## 理解实现

`index.ts` 注册语言命名空间和 `@` 来源条目；面板列出容器，并支持进入某个容器的文件列表后返回。文件夹 token 故意不含空格——引用触发在空白处结束，带空格的名称会破坏 `@…/` 草稿。

<a id="model-experience"></a>
## 模型体验

### VOS 容器文件引用

#### What the model sees

模型把被引用的文件视为 `@` 引用；插件不添加工具调用，也不添加额外提示词文本。

#### Token effect

被引用的文件只在附加时进入提示词；面板文案从不进入。

#### KV Cache effect

不添加工具声明或固定提示词前缀，因此缓存前缀保持不变。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- **没有内容预览。** 面板只列出名称；查看文件内容仍需在其所属应用中打开。
- **没有搜索。** 浏览是层级式的；文件较多的容器目前没有筛选。
- **只读。** 面板不写入任何内容；容器挂载由平台拥有。

<a id="dev-note"></a>
### 开发备注

- 容器由平台投影；插件从不猜测可用性，只原样渲染返回的列表。
- 文案走 `ui-vos-container` 命名空间，以 `zh` 作为键集合的事实来源。
