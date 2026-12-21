---
description: "IM /报销 flow tool: binds the current session and message ids to the reimbursement slot state machine."
kind: "package-reference"
---

# @deepseek-ai/dsh-skill-reimbursement

English | [中文](README.zh.md)

## Summary

The plugin registers `reimbursement_flow`, a model-facing tool that advances the bundled `/报销` slot state machine over the existing Python CLI. The tool supplies the current DSH session id as the chat key and the latest user message id for retry idempotency, so the model passes only structured slot updates. One conversation keeps a single current reimbursement flow; a new `/报销` entry restarts it. A template `.xlsx` the user uploads in the conversation is passed as `template` and takes precedence over the built-in form template for that conversation. It returns the engine's JSON result, including template-driven `allowed_categories` and `allowed_subjects`, without placing chat identifiers in the prompt.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

## Use this package

Listed in `gateway/agent-plugins/plugins.txt` and mounted by the `vh-agent-plugins` carrier:

```yaml
- id: skill-reimbursement
  name: '@deepseek-ai/dsh-skill-reimbursement'
```

Configuration (all optional):

| Field | Default | Meaning |
|---|---|---|
| `assetRoot` | `VH_SKILLS_DIR`, else `DSH_BUNDLED_SKILL_DIR`, else repository `skills/` | Directory containing `reimbursement/scripts/reimbursement.py`. |
| `python` | `python3` | Python interpreter command. |
| `timeoutMs` | `600000` | Per-call deadline in milliseconds. |

## Understand the implementation

`src/tool.ts` builds the existing `reimbursement.py flow` command, adding `--chat` from `agent.session.id`, `--message-id` from the latest user message (`source.rpcId`, falling back to the DSH message id), and optional `--template` for a conversation-uploaded template. It runs the command through `ctx.shell` in the session working directory with the session's sandbox policy and returns the parsed JSON object. `skills/reimbursement/scripts/flow.py` stores the current flow state under the chat key; starting a new `/报销` entry restarts it. Draft edits (`remove`, `replace`, `reocr`) update one invoice row together with its material and stored file, recalculate the total, and reset confirmation so `done` regenerates the order; a completed order reopens as a draft on edit or `reopen`, and regenerating creates a new versioned file. The conversation's uploaded template is stored separately and copied into the application when its manifest is created.

| File | Responsibility |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry, configuration validation, runtime resolution. |
| [`src/tool.ts`](src/tool.ts) | Tool schema, session and message binding, shell execution, JSON parsing. |
| [`skills/reimbursement/scripts/flow.py`](../../../skills/reimbursement/scripts/flow.py) | Slot state machine and template validation. |

## Model Experience

### Reimbursement flow tool

#### What the model sees

The model sees one tool, `reimbursement_flow`, with optional `template` plus slot arguments (`entry`, `cancel`, `done`, `reopen`, `header`, `file`, `fields`, `subject`, `choice`, `remove`, `replace`, `reocr`) and no chat or message identifier argument. Its result is the state-machine JSON, carrying the `app` identity; `needs_category` carries `allowed_categories` and `needs_choices` carries `allowed_subjects`. Draft edit results carry an updated numbered list with the recalculated total.

#### Token effect

The tool schema has a fixed size; each call adds one JSON tool result with the small slot state and pending prompts, and no chat identifiers or template catalog are copied into the prompt.

#### KV Cache effect

Tool definitions are static, so the system prefix stays cacheable across turns; results append as ordinary tool messages without rewriting earlier context.

## Known Limitations and Deferred Work

- **Session-scoped chat key** — the current flow is saved under `session.id`; `/new` or switching to another DSH session uses a separate chat bucket.
- **User template layout** — a conversation-uploaded template must keep the built-in workbook's sheet, cell layout, and category/subject validation lists; arbitrary layouts are rejected with a template-invalid error and the built-in template remains the fallback when none is uploaded.
- **Message id is the DSH prompt id** — idempotency uses the DSH user message `rpcId` or message id; platform redelivery is handled separately by dsh-im's seen-message store.
- **Python runtime required** — the tool invokes `reimbursement.py` through `python3` and the bundled `skills/` directory; a profile without that runtime or directory fails at plugin load.

### Dev Note

`gateway/agent-plugins/plugins.txt` and the carrier bundle mount the row; `gateway/agent-plugins/set-im-artifact-dedupe.mjs` separately deduplicates IM file delivery for the same turn.
