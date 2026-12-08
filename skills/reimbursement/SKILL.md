---
name: reimbursement
description: "把发票、行程单、审批表整理成公司《费用报销单》：按模板填表、校验金额/科目/专票/页数，生成 xlsx，并给出 V-Office 在线编辑链接。用户说“我要报销”、发来发票/PDF，或要查看、修改、重新生成报销单时触发。"
---

# 费用报销单

一条流程：**收材料 → 提取字段 → 确认 → 填表 → V-Office 编辑 → 下载**。

识别只有两种来源，由用户设置里的开关决定，会话里不问：

- 默认关闭（`cloud`）：当前会话模型自己看图/PDF 出字段，不调用 V-Lens。
- 用户打开开关（`local`）：调用 V-Lens，用本地 OCR 算力，只做识别。

开关在「设置 → 模型 → 发票识别（OCR）」：默认关闭，默认 `auto`；只有用户打开才调用 V-Lens。也可用 `config` 查看。配置存在 `$DSH_HOME/reimbursement.json`，只影响识别，不影响会话模型。识别失败、重试、换云端、问用户，都是本 skill 的事，V-Lens 不负责。

所有命令使用同一个入口：

```bash
python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py <命令> [参数...]
```

每个命令输出一个 JSON 对象；失败退出码非 0。

## 命令

| 命令 | 用途 |
|---|---|
| `config [--recognition local\|cloud] [--model <id\|auto>] [--department 部门] [--category 类别]` | 查看或修改识别开关、OCR 模型、默认报销部门/类别（空字符串清除） |
| `init --applicant 张三 [--department 部门] [--category 管理]` | 开一笔报销 |
| `add <文件> --fields-file <字段.json>` | 云端识别结果入库 |
| `add <文件>` | 本地模式：调用 V-Lens 识别并入库 |
| `add <文件> --kind attachment` | 只收附件，不生成明细行 |
| `update --row N --field subject=办公费` | 改某一行 |
| `update --header pages=3` | 改表头（department/category/applicant/filler/fill_date/pages/loan） |
| `update --remove-row N` | 删行 |
| `list` / `show [--app <id>]` | 查历史/看一笔 |
| `fill [--app <id>]` | 校验并生成 xlsx 到 `out/` |

不传 `--app` 时自动用最近一笔申请。

## 流程

1. 用户说“我要报销”或直接发第一张票：`init --applicant <当前用户>`。部门/类别按
   **用户话里说的 > config 默认 > 上一笔的值** 的顺序取，取到就不提；
   两边都取不到时 `init` 回执 `pending` 会带上，**不要反问**，继续收票。
2. 每收到一张票，**当轮就 `add`**（IM 原图在 `.dsh-im/inbound/`，会过期）。
   - `local`：`add <文件>`，CLI 调 V-Lens；一次没取到发票号/开票日期/价税合计时 CLI 自动重读一次，仍缺就报错、不入库。
   - `cloud`：先 `read_image` 看图片，PDF 用 `office_render` 渲染后看；把字段写入 JSON，再 `add <文件> --fields-file <json>`。多张票在同一轮里并行读图、逐张 `add`。
   - 回执只报关键信息：“第 3 张：中国电信，¥108.93，普通发票。”
3. 用户说“发完了”后，把**所有待定项合并成一条确认消息**，一次说清：
   - pending 的报销部门/类别（标来源：“按 config 默认 / 按你上一笔”，用户纠正即改）；
   - 每行科目（模板 `K5:K24` 是唯一允许列表，不确定的给候选）；
   - 页数（缺省用 pdfinfo 自动算）与原借款。
   一条消息一个决策点，用户一条回复全部解决；之后用 `update` 逐项落账。不要收票过程中逐项反问。
4. `fill`：有错误就逐条告诉用户；成功把 xlsx 交给用户。
5. 交付：`present` 文件；再上传 V-Office 取在线编辑链接：
   ```bash
   node /opt/v-harness/skills/voffice/scripts/voffice.mjs upload <xlsx>
   node /opt/v-harness/skills/voffice/scripts/voffice.mjs open <文件名>
   ```
   把返回的 `url` 原样给用户；说明审批/签字区留空、A4 横向打印。
6. 用户改数据时用 `update` 后重新 `fill`，不要手改已生成的 xlsx。

## 云端字段 JSON

```json
{
  "invoice_number": "26442000000123456789",
  "invoice_code": "",
  "invoice_type": "专用发票",
  "issue_date": "2026-12-01",
  "buyer_name": "公司全称",
  "buyer_tax_id": "91440300XXXXXXXXXX",
  "seller_name": "中国电信",
  "seller_tax_id": "91440300YYYYYYYYYY",
  "item_name": "*信息技术服务*宽带充值",
  "amount": "102.76",
  "tax_rate": "6%",
  "tax_amount": "6.17",
  "total_with_tax": "108.93",
  "is_red": false,
  "page_count": 1
}
```

- `invoice_type` 只能是 `专用发票`、`普通发票`、`红字发票`；判断不了就留空问用户。
- `total_with_tax` 是价税合计，填 `I` 列；`tax_amount` 只有专用发票才填 `J` 列。
- 看不清的字段留空，不编造。

## 模板约束

- 一张单最多 20 行、只能一个类别；超过拆单。
- 日期文本 `YYYY.M.D`；金额数值；页数中文大写；`C25` 原借款；`J34` 填单人；`L34` 填单日期。
- 审批/签字区永远留空；不改公式、合并、数据验证、打印区。

## 交互

- 一条消息一个决策，带下一步钩子。
- 用“第 N 张 / 第 N 行”定位。
- 低置信度只问缺的那一项。
- 本地识别失败就如实说哪张失败、缺什么；不要伪造字段，也不要自动换云端。

## 错误

- `v-lens-unavailable`：本地识别端点不可用，告诉用户检查 V-Lens 或改用云端开关。
- `v-lens-unrecognized`：重读一次仍缺发票号/开票日期/价税合计，**不要入库、不要用今天兜底**；说清是哪张票、缺哪几项，让用户决定重拍或改云端识别。
- `cloud-fields-required`：云端模式下没给字段 JSON，先读图再传。
- `invalid-subject`：科目不在模板列表，给候选让用户选。
- `too-many-rows`：超过 20 行，先拆单。
- `unexpected-tax` / `missing-tax`：专票/普票税额列填错。
- `template-invalid`：模板结构变了，停止生成并报告。
