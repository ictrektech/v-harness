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

所有命令使用同一个入口（**必须在 `~/workspace` 根目录执行**；申请目录是 `~/workspace/reimbursements/`，换目录执行会看不到已有申请，CLI 会报当前目录提示——看到 `no-app` 先查目录，不要重新 init）：

```bash
python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py <命令> [参数...]
```

每个命令输出一个 JSON 对象；失败退出码非 0。

## 命令

| 命令 | 用途 |
|---|---|
| `config [--recognition local\|cloud] [--model <id\|auto>] [--department 部门] [--category 类别]` | 查看或修改识别开关、OCR 模型、默认报销部门/类别（空字符串清除）。`auto` = 用 V-Lens 部署端默认模型（V_SCHEDULER_OCR_MODEL），CLI 原样透传；只有要固定某个模型才传 id。**识别开关和模型归用户管，agent 禁止自行切换** |
| `init --applicant 张三 [--department 部门] [--category 管理]` | 开一笔报销 |
| `add <文件> --fields-file <字段.json>` | 云端识别结果入库 |
| `add <文件> --fields '<字段.json>'` | 字段内联入库；**local 模式下传了 `--fields` 就不走 OCR**——铁路票从内嵌 XML 解出字段、或人工补字段后用这条入库 |
| `add <文件>` | 本地模式：调用 V-Lens 识别并入库（最多两次调用：首次 + 缺关键字段时重读一次） |
| `add <文件> --kind attachment` | 只收附件存档：**不做识别、不要求任何字段**（行程单这类非发票走它，不会被识别失败拦住） |
| `update --row N --field subject=办公费` | 改某一行 |
| `update --header pages=3` | 改表头（department/category/applicant/filler/fill_date/pages/loan） |
| `update --remove-row N` | 删行 |
| `list` / `show [--app <id>]` | 查历史/看一笔 |
| `subjects` | 打印模板允许的报销科目清单 |
| `fill [--app <id>]` | 校验并生成 xlsx 到 `out/` |

不传 `--app` 时自动用最近一笔申请。

## 流程

1. 用户说“我要报销”或直接发第一张票：`init --applicant <当前用户>`。部门/类别按
   **用户话里说的 > config 默认 > 上一笔的值** 的顺序取，取到就不提；
   两边都取不到时 `init` 回执 `pending` 会带上，**不要反问**，继续收票。
2. 每收到一张票，**当轮就 `add`**（IM 原图在 `.dsh-im/inbound/`，会过期）。
   - `local`：`add <文件>`，CLI 调 V-Lens；一次没取到发票号/开票日期/价税合计时 CLI 自动重读一次，仍缺就报错、不入库。
   - `cloud`：**按下面四步走，不评估、不替代、不跳步**：
     1. 同一轮里：所有 PDF 各跑一次 `text <文件>`，所有图片并行 `read_image`。
     2. PDF 的 `text` 输出里能读到「发票号码」「价税合计」这类字样 → **直接从文本解析字段，不渲染、不读图、不 OCR**。
     3. 输出为空或读不到这些字样（12306 等字体未嵌入的票）→ 先解包内嵌官方 XML（`rai_issuer_*.xml`）；没有 XML 再 `skill(office)` + `office_render` 渲染后读图。到此为止，没有第四条路。
     4. 字段齐了，下一轮把所有 `add --fields '<json>'` 内联一次发完，免写临时文件。
   - 读图前先判断票据类型（见下节“电子发票读图”）。
   - 回执只报关键信息：“第 3 张：中国电信，¥108.93，普通发票。”每张票必须发一句进度回执，禁止静默连续调用。
3. 用户说“发完了”后，把**所有待定项合并成一条确认消息**，一次说清：
   - pending 的报销部门/类别（标来源：“按 config 默认 / 按你上一笔”，用户纠正即改）；
   - 每行科目（用 `subjects` 命令拿清单，不确定的给候选）；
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



## 电子发票读图

- 带文本层的 PDF（大部分增值税发票）：`text` 命令直接读，零渲染、零 OCR。
- **`text` 输出读不到「发票号码」「价税合计」= 字体没嵌入**（12306 铁路电子客票等）：不要转 OCR。这类票 attach 了官方 XML（`rai_issuer_*.xml`），解包一次就能拿到发票号、日期、站点、车次、票价、税额——比 OCR 准且成本最低。
- 图片票直接 `read_image`。
- 高铁票/行程单不是发票：V-Lens 对它们只出日期等零星字段，金额等字段让模型读图或问用户补。
- `office_render` 只在 text 无文本层且没有内嵌 XML 时使用，使用前先 `skill(office)`。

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

## 执行纪律

- 探查一次取全：结构、字段、科目清单（`subjects`）一次读完再动手；禁止把一个探查拆成多轮单点调用，同一命令对同一文件不重复执行。
- 同一失败最多重试一次；第二次仍失败必须停下向用户报告，禁止换第三条工具路径硬绕。
- 收票过程每张票发一句进度回执，禁止静默连续调用。
- 工具调不到/渲染为空这类环境异常，先报告再想替代方案，不要默默换工具。

## 错误

- `v-lens-unavailable`：本地识别端点不可用，告诉用户检查 V-Lens 或改用云端开关。**开关归用户：agent 禁止自行 `config --recognition` 切换**。
- `v-lens-unrecognized`：CLI 已自动重读一次（共两次调用）仍缺发票号/开票日期/价税合计，**不要入库、不要用今天兜底**；说清是哪张票、缺哪几项，让用户决定重拍或改云端识别。
- `cloud-fields-required`：云端模式下没给字段 JSON，先读图/取字段，用 `--fields '<json>'` 或 `--fields-file` 传入。
- `duplicate-in-other-app`：同一文件已收进另一笔申请；核对是否重复报销，确要重收再处理那笔。
- `no-app` / `app-not-found`：多半是执行目录不对——CLI 会带当前目录提示；回 `~/workspace` 根目录重跑，不要重新 init。
- `invalid-subject`：科目不在模板列表，给候选让用户选。
- `too-many-rows`：超过 20 行，先拆单。
- `unexpected-tax` / `missing-tax`：专票/普票税额列填错。
- `invoice-number-invalid`：发票号码位数不对（应为 8 位纸质票号或 20 位数电票号），让用户核对票面或重拍。
- `amount-mismatch`：不含税 + 税额 ≠ 价税合计，让用户核对票面字段。
- `template-invalid`：模板结构变了，停止生成并报告。
