---
description: "把内置产品工具渲染为按名称索引的 `tool.call.toolview` 卡片，卡片内容由调用的持久化参数与展示元数据派生。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-tool-cards

[English](README.md) | 中文

## 概述

每个内置产品工具都有一张专属的记录卡片，而不是通用工具行。卡片完全根据调用的持久化参数与 `presentationMeta` 派生视图，因此回放不需要实时状态也能复现；无法收窄元数据的卡片会回退为通用行。第一个认领的工具是 `image_studio_generate`，其卡片显示生成结果、对应的工作区文件与种子。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

客户端组合在对话处挂载本插件；它为每个认领的工具名注册一个按名称索引的 `tool.call.toolview`。没有配置字段。

<a id="understand-the-implementation"></a>
## 理解实现

`index.ts` 认领 `TOOL_KEYS` 中的工具名，并注入每张卡片需要的工作区文件读取器；`Cards.tsx` 把持久化调用收窄为卡片视图，元数据不匹配时回退为通用行。文案走 `toolCards` 命名空间。

<a id="model-experience"></a>
## 模型体验

### 产品工具卡片

#### What the model sees

无；卡片渲染调用已经记录的 `presentationMeta`。面向模型的工具定义随各自所属包存在。

#### Token effect

无；卡片只读取持久化的对话记录数据。

#### KV Cache effect

不添加工具声明或固定提示词前缀，因此缓存前缀保持不变。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- **只认领一个工具。** 只有 `image_studio_generate` 拥有卡片；其它内置产品工具在编写对应卡片前仍渲染通用行。
- **元数据只做收窄，不做拉取。** 卡片只显示调用持久化的内容；实时状态（渲染中、进度比例）尚无界面呈现。
- **没有自己的深色主题素材。** 卡片复用共享 token；产品专属插图集需要与 ui-theme 协调。

<a id="dev-note"></a>
### 开发备注

- 新增卡片需把工具名加入 `TOOL_KEYS` 并在 `Cards.tsx` 增加分支；按名称索引的插槽只为该名称替换通用行。
- 文案走 `toolCards` 命名空间，以 `zh` 作为键集合的事实来源。
