---
description: "在输入法的 `@` 引用面板中提供知识库来源：浏览租户的知识库与文档、检索片段，并把选定范围带回提示词。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-knowledge

[English](README.md) | 中文

## 概述

知识库插件为输入法的 `@` 引用面板以及答案周边的证据界面增加知识库来源。读者可以浏览分配给当前账号的知识库、打开知识库查看文档、按关键词检索片段，并把选定的范围写回草稿。回合尾部、答案来源卡片与证据面板复用同一套投影，因此模型引用过的内容在答案生成后仍可查看。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

Web 外壳在对话组合处挂载本插件，没有任何配置字段。面板通过网关注入的知识库 API 读取租户的知识库。每次请求在 `x-dsh-session-id` 中携带调用会话 id；知识库缓存按会话区分并在收到 `dsh-vos-host-changed` 时清空，因此切换 VOS 主机的会话会看到该主机的知识库。

<a id="understand-the-implementation"></a>
## 理解实现

`index.ts` 注册语言命名空间、渲染 `@` 标签的 `conversation.user.text.node` 插槽以及回合尾部参与方；`locales.ts` 拥有 `knowledge` 命名空间。面板、检索与证据视图与标签放在一起，并通过同一套投影读取，因此范围选择在编辑草稿后仍能保留。

<a id="model-experience"></a>
## 模型体验

### 选定的知识范围

#### What the model sees

模型在用户文本中看到以 `@` 引用形式出现的选定范围，并用来源卡片渲染的引用作答；插件本身不添加任何工具调用。

#### Token effect

片段正文只在读者附加范围时进入提示词；标签和面板文案从不进入请求。

#### KV Cache effect

不添加工具声明或固定提示词前缀，因此缓存前缀保持不变。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- **检索基于关键词。** 面板原样发送查询；语义或混合检索由后端负责，UI 目前尚未提供排序控制。
- **没有上传入口。** 文档在这里是只读的；添加上传发生在 VOS 知识库应用中，而不是输入法。
- **范围不跨刷新保留。** 刷新后保留的草稿会保留文本，但选中的知识库会重置。

<a id="dev-note"></a>
### 开发备注

- 租户隔离由网关负责；插件只渲染读取接口返回的列表，绝不能在客户端过滤。
- 文案统一走 `knowledge` 命名空间，键定义在 `locales.ts` 中，以 `zh` 作为键集合的事实来源。
