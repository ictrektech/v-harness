---
name: reimbursement
description: "把发票、行程单整理成公司《费用报销单》并交付。用户提到报销、发票、行程单、报销单时触发。"
---

# 费用报销单

四步，每步一条命令。入口（在 `~/workspace` 根目录执行）：
`python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py <命令>`

除下面四步外，不要发明任何额外调用。

## 第一步：看开关

**只要用户提到报销（哪怕直接甩过来一张票），第一条命令必须是 `status`，没有例外。** 不看开关就 `add`/读图，就是违规。

```bash
status
```

`recognition=local` → 第二步走 V-Lens；`cloud` → 第二步走模型读图。
开关和模型归用户，agent 禁止用 `config --recognition` 自行切换。

## 第二步：识图

- **local**：`add <文件>`。CLI 一条命令到底：铁路票自动解内嵌 XML 出全字段；普通发票走 V-Lens（最多两次调用）；缺关键字段报错不入库。
- **cloud**：所有 PDF 各跑一次 `text <文件>`，所有图片并行 `read_image`。
  text 输出里能读到「发票号码」「价税合计」→ 直接从文本解析；
  读不到 → `extract <文件>` 解内嵌 XML；连内嵌 XML 都没有才 `skill(office)` + `office_render`。
  字段齐了，下一轮把所有 `add --fields '<json>'` 一次发完。
  字段 JSON 只允许这些键（照抄键名，不要自创）：

  ```json
  {
    "invoice_number": "26522000001165215646",
    "invoice_type": "专用发票",          // 专用发票 | 普通发票 | 红字发票；铁路电子客票按普通发票
    "issue_date": "2026-11-05",
    "seller_name": "威宁县智城酒店管理有限公司",
    "item_name": "*生产生活服务*住宿费",
    "total_with_tax": "207.52",          // 价税合计
    "tax_amount": "2.05",                // 税额，普票填 "0.00"
    "amount": "205.47",                  // 不含税金额
    "is_red": false
  }
  ```
- 非发票（行程单等）：`add <文件> --kind attachment`，不识别。
- 命令可以用 `&&` 串成一条执行：`init ... && add ... && add ...`，少一轮是一轮。
- 每张票发一句回执：“第 N 张：商家，¥金额，票型。”

## 第三步：填表

**追问规则：全程只允许追问一次，时机在用户说“发完了”之后。**

- 收票阶段：每张票一句回执，**禁止反问**。识别缺关键字段 → CLI 拒收并说明缺什么，如实转述“第 N 张缺 X、Y，等你决定重拍或补”，不入库、不追问；部门/类别取不到就标 pending，继续收票。
- 用户说“发完了”→ 把所有待定项合并成**一条**确认消息，一次问清：
  - 报销部门、类别（标注来源：“按 config 默认 / 按你上一笔”）；
  - 每行科目（用 `subjects` 拿清单，不确定的给候选）；
  - 页数（缺省用 pdfinfo 自动算）与原借款。
  用户一条回复全部解决，逐项 `update` 落账，不二次追问。
- `fill [--app <id>]` 生成 xlsx；有错误逐条报告。

## 第四步：展示

1. `present <xlsx>` 把文件交付给用户。**交付的是 out/ 里最新一份**；重新 fill 生成后，先把旧版本清掉只留最终文件，再把最新文件交付，禁止把带 _v2/_v3 后缀或旧排序的文件递给用户。
2. `node /opt/v-harness/skills/voffice/scripts/voffice.mjs upload <xlsx>`
3. `node /opt/v-harness/skills/voffice/scripts/voffice.mjs open <云端文件名>`
4. 把返回的 `url` 原样发给用户；说明审批/签字区留空、A4 横向打印。

## 红线

- 同一失败最多重试一次，第二次停下报告，禁止换第三条路。
- 要重开一笔：`discard --app <旧id>` 作废旧单（移入 `.archive`，不删除），再重新 `init`/`add`。报 `duplicate-in-other-app` 就是这个处理。
- 不用 `ls`/`cat`/`grep` 翻状态，`status` 一条看全；查重交给 CLI，不要人工比对。
- 部门/类别默认取：用户说的 > config 默认 > 上一笔；取不到在第三步一起问。
