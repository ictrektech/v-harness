---
description: "IM /报销 流程工具：把当前会话与消息 id 绑定到报销槽位状态机。"
kind: "package-reference"
---

# @deepseek-ai/dsh-skill-reimbursement

[English](README.md) | 中文

## 概述

本插件注册面向模型的 `reimbursement_flow` 工具，通过现有 Python CLI 推进内置 `/报销` 槽位状态机。工具自动把当前 DSH session id 作为聊天键，把最近一条用户消息 id 作为重试幂等键，模型只传结构化槽位更新。每笔报销草稿保存独立状态，因此一个对话可以同时处理多笔申请；多笔并存时模型通过可选的 `app` 或 `draft` 指定目标。用户在对话里上传的 `.xlsx` 模板通过 `template` 传入，并在该对话中优先于内置模板。工具返回状态机 JSON，其中的 `allowed_categories` 和 `allowed_subjects` 来自模板校验列表，不把聊天标识放进提示词。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

## 使用本包

列在 `gateway/agent-plugins/plugins.txt` 中，由 `vh-agent-plugins` 载体挂载：

```yaml
- id: skill-reimbursement
  name: '@deepseek-ai/dsh-skill-reimbursement'
```

配置（全部可选）：

| 字段 | 默认值 | 含义 |
|---|---|---|
| `assetRoot` | `VH_SKILLS_DIR`，其次 `DSH_BUNDLED_SKILL_DIR`，最后仓库 `skills/` | 包含 `reimbursement/scripts/reimbursement.py` 的目录。 |
| `python` | `python3` | Python 解释器命令。 |
| `timeoutMs` | `600000` | 单次调用时限（毫秒）。 |

## 理解实现

`src/tool.ts` 组装现有 `reimbursement.py flow` 命令，并用 `agent.session.id` 补 `--chat`、用最近一条用户消息补 `--message-id`（优先 `source.rpcId`，否则回退到 DSH 消息 id），以及用可选的 `--app` 指定目标 `app` 或 `draft`、用可选的 `--template` 传入对话上传的模板。它通过 `ctx.shell` 在会话工作目录下、携带会话沙箱策略执行命令，返回解析后的 JSON 对象。`skills/reimbursement/scripts/flow.py` 在同一聊天键下为每笔草稿分别保存状态，因此新的 `/报销` 入口不会覆盖已有草稿；对话上传的模板单独保存，并在每笔申请建单时复制到该申请目录。

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口、配置校验、运行时解析。 |
| [`src/tool.ts`](src/tool.ts) | 工具 schema、会话与消息绑定、shell 执行、JSON 解析。 |
| [`skills/reimbursement/scripts/flow.py`](../../../skills/reimbursement/scripts/flow.py) | 槽位状态机与模板校验。 |

<a id="model-experience"></a>
## 模型体验

### 报销流程工具

#### 模型可见内容

模型只看到一个工具 `reimbursement_flow`，参数是可选目标 `app` 与可选模板 `template` 加槽位（`entry`、`cancel`、`done`、`header`、`file`、`fields`、`subject`、`choice`），没有聊天或消息标识参数。工具返回状态机 JSON，并携带 `app` 与 `draft` 身份；`needs_category` 带 `allowed_categories`，`needs_choices` 带 `allowed_subjects`，多笔草稿并存时返回 `needs_app`/`open_apps` 候选摘要。

#### Token 影响

工具 schema 大小固定；每次调用只增加一条包含少量槽位状态与待补问题的 JSON 工具结果，不会把聊天标识或模板科目表复制进提示词。

#### KV Cache 影响

工具定义是静态的，因此系统前缀跨回合保持可缓存；结果作为普通工具消息追加，不重写先前上下文。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- **聊天键按会话隔离**：流程按 `session.id` 分组；一个会话里可以并存多笔草稿，执行 `/new` 或切换到另一个 DSH 会话会使用新的聊天分组，旧草稿仍保存在磁盘上。
- **用户模板版式**：对话上传的模板必须保持内置工作簿的工作表、单元格布局和类别/科目数据验证列表；任意版式会以 `template-invalid` 报错，未上传模板时仍使用内置模板。
- **消息 id 是 DSH 提示 id**：幂等使用 DSH 用户消息的 `rpcId` 或消息 id；平台重投由 dsh-im 的已见消息表单独处理。
- **依赖 Python 运行时**：工具通过 `python3` 和随包 `skills/` 目录调用 `reimbursement.py`；缺少运行时或目录时插件在加载阶段失败。

<a id="dev-note"></a>
### 开发备注

`gateway/agent-plugins/plugins.txt` 与载体 bundle 挂载该行；`gateway/agent-plugins/set-im-artifact-dedupe.mjs` 另行处理同一 turn 内 IM 文件交付去重。
