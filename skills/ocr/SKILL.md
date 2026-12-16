---
name: ocr
description: "用本地 V-Lens 识别图片或 PDF 里的文字、表格和版面（OCR），返回纯文本、表格、归一化坐标块与置信度。用户要提取截图、扫描件、照片或 PDF 的文字/表格/版面，或需要把文档转成可检索文本时触发；发票报销流程走 reimbursement skill。"
---

# 本地 OCR（V-Lens）

本地 OCR 走 V-Lens 识别，不消耗视觉模型 token，适合整页文字、表格、扫描件和 PDF。所有命令都用同一个入口（绝对路径固定，不要 cd）：

```bash
node /opt/v-harness/skills/ocr/scripts/ocr.mjs <命令> [参数...]
```

每个命令输出一个 JSON 对象；失败时退出码非 0，错误在 stderr。

## 命令

| 命令 | 用途 |
|---|---|
| `extract <文件> [--outputs text,layout,tables] [--model auto\|<模型ID>]` | 识别一张图片或一个 PDF |
| `models` | 列出当前可用的本地 OCR 模型 |

- 使用前需要本地算力已开启（设置 → 模型 → 本地 OCR → 使用本地算力）；未开启时命令会直接报错。
- 支持格式：`pdf`、`png`、`jpg`、`jpeg`，单文件不超过 10MB。
- `--outputs` 默认 `text`（只要纯文本，最省 token）；需要坐标块加 `layout`，需要表格加 `tables`。
- `--model` 默认 `auto`；不确定就不要传，或先 `models` 看可选 ID（例如 `manual/paddleocr-vl`、`manual/deepseek-ocr:3b`）。

## 返回结构

`extract` 返回 `DocumentResult`：

- `text`：整份文档的纯文本（默认输出里最常用）。
- `pages[]`：每页的 `blocks[]`，每个块含 `type`（`title`/`text`/`table`/`figure`）、`text` 和 `lines[]`；每行含 `text`、`confidence` 和归一化 `bbox`（`[x0,y0,x1,y1]`，0..1）。
- `tables[]`：识别到的表格，含行列数、单元格 `text` 与可选 `html`。
- `meta`：`page_count`、`engine`、`elapsed_ms`、`outputs`、`warnings`。

## 使用原则

- 先判断要不要 OCR：清晰的单张图片先用你自己的读图能力；需要完整文字、表格结构、坐标或扫描件/PDF 时才走本 skill。
- 默认只要 `text`；用户明确要表格或版面分析时再加 `--outputs text,tables` 或 `text,tables,layout`。
- 返回可能很长：不要把整段 JSON 原样贴给用户，按用户问题抽取需要的字段、表格或段落再作答。
- 失败如实转述，不要静默换模型重试：
  - `401` → 登录状态失效，让用户刷新 v-harness 页面后重试；
  - `400` / `422` → 文件或参数问题，按报错说明调整；
  - `413` → 文件超过 10MB；
  - `415` → 文件类型不支持，先转成支持的格式。
- 发票识别与报销单生成不要用本 skill，走 `reimbursement` skill。
