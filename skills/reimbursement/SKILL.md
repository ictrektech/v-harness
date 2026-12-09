---
name: reimbursement
description: "把发票、行程单整理成公司《费用报销单》并交付。用户提到报销、发票、行程单、报销单时触发。"
---

# 费用报销单

六步，入口：
`python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py <命令>`

**在当前可写的工作目录执行。** 单据和历史都建在 `./reimbursements/`，换目录执行就看不到之前的单，会重复建单。

除这六步外，不要发明额外调用。

## 第一步：判断开关

**只要用户提到报销（哪怕直接甩过来一张票），第一条命令必须是 `status`，没有例外。**

```bash
status
```

`recognition=local` → 第二步走 V-Lens；`cloud` → 第二步走模型读图。
开关和模型归用户，agent 禁止用 `config --recognition` 自行切换。
`status` 里 `missing` 列表就是这笔单最终缺的东西（`department`、`category`、`row-1-subject` 这种），第四步按它问。
`writable.config=false` 表示配置目录只读：不要跑 `config --department`，部门和类别直接用 `init --department/--category` 传。

## 第二步：提取发票

**先建单。** `status` 的 `apps` 为空时，先 `init --applicant <报销人>`；已有申请就直接往最新的那笔里加票。

- `init` 输出的 `app` 就是本单编号。**add、update、fill 每条命令都必须带 `--app <编号>`**，不带会报 `app-required`，不会自动挑旧单。
- 加票前核对票面姓名（火车票/机票/行程单）是否等于本单报销人；不一致就另开一笔，别把别人的票加进这单。
- `status` 里可能列出以前的报销单。它们只用于查重和作废：**不许 `show`，不许从里面取姓名、部门、类别、科目**。
- 报销人只能来自本次票面姓名或用户回答；用户没说、票面也没有，就停下来问，**禁止拿旧单里的名字 `init`**。

- **local**：`add <文件> --app <id>`。CLI 一条命令到底：铁路票自动解内嵌 XML；普通发票走 V-Lens；缺关键字段报错不入库。
- **cloud**：PDF 各跑一次 `text <文件>`，图片并行 `read_image`。
  能读到「发票号码」「价税合计」→ 直接解析；读不到 → `extract <文件>` 解内嵌 XML；都没有才 `skill(office)` + `office_render`。
  字段齐了，下一轮把所有 `add <文件> --app <id> --fields '<json>'` 一次发完。字段 JSON 只允许这些键：

  ```json
  {
    "invoice_number": "26522000001165215646",
    "invoice_type": "专用发票",
    "issue_date": "2026-11-05",
    "seller_name": "威宁县智城酒店管理有限公司",
    "item_name": "*生产生活服务*住宿费",
    "total_with_tax": "207.52",
    "tax_amount": "2.05",
    "amount": "205.47",
    "is_red": false
  }
  ```

- 非发票：`add <文件> --app <id> --kind attachment`。
- 命令可以 `&&` 串起来，少一轮是一轮。
- 每张票发一句回执：“第 N 张：商家，¥金额，票型。”

这一阶段**不问任何信息**。

## 第三步：读手册

读 `assets/报销制度（试用版）.pdf`，用《常见报销事项指引》判**类别**和**每行科目**。

科目按手册的判定走，例如采购物料入库存记 `原材料`、不入库存记 `材料费`，委托研发记 `设计试验费` 或 `委托研发费用`，业务招待记 `业务招待费`，办公用品记 `办公费`，差旅记 `差旅费`，打车记 `交通费`。

规则：

- **类别看部门和这笔钱办什么事，不要从科目反推。** 手册里差旅费、交通费、业务招待费都可能落在管理/研发/销售，办公费、固定资产也随用途变。
- 类别落到模板原词：研发、生产制造、销售、管理。
- 科目以 `subjects` 的清单为准，手册只负责判断，不许自创。
- 手册里的科目名模板里没有（比如“专家差旅费”），不要自己造、也不要硬套，查 `subjects` 后问用户选哪一项。
- 手册没覆盖的按商家、商品名判；判不出进第四步。

## 第四步：问缺失

按 `status` 的 `missing`，把**取不到、又必须填**的信息合并成**一条**消息问用户，一次问清：

- 报销部门：先取 config 默认（`status` 里 `writable.config=false` 就跳过）→ 从报销人推断，取到就不问。
- 类别：只取 config 默认，没有就问；不沿用上一笔。
- 报销人：票面姓名（火车票/机票）→ 当前用户，都取不到就问。
- **旧单只在 `status` 里出现，不许 `show`，不许从里面取姓名、部门、类别、科目。**
- 判不准的科目：给 2–3 个候选让用户挑，不替他选。
- 不属于任何项目就不填 `project`，问一句有没有，没有留空。

不问日期、金额、税额、摘要、页数、借款（自动算或默认 0），不重复问用户已经说过的。

## 第五步：填表

`--row` 一次只改一行，逐行执行：

```bash
update --app <id> --header department=研发部 --header category=管理
update --app <id> --row 1 --field subject=差旅费
update --app <id> --row 2 --field subject=交通费
fill --app <id>
```

- `--field` 必须配合 `--row`；一次只能改一行，一条命令写两个 `--row` 会报错。
- 类别和科目必须用模板里的原词。
- `fill` 报 `missing-subject` / `missing-department`：直接问“第 N 行还没填科目”或“还差报销部门”。
- `fill` 报 `invalid-subject`：值不在科目清单里，用 `subjects` 查后问用户选哪个。
- `fill` 报 `invalid-category`：类别只能是 研发、生产制造、销售、管理。
- 同一处失败最多重试一次，第二次停下报告。

## 第六步：交付

1. 只交付 `fill` 返回的 `path`（`present <path>`）。`fill` 没返回 `path` 就是没生成成功：停下报告还缺什么，**禁止拿 `assets/费用报销单模板一.xlsx` 或别的单的文件顶替**。
2. `node /opt/v-harness/skills/voffice/scripts/voffice.mjs upload <path>`
3. `node /opt/v-harness/skills/voffice/scripts/voffice.mjs open <云端文件名>`
4. 把返回的 `url` 原样发给用户；说明审批/签字区留空、A4 横向打印。

## 红线

- 不猜、不自作主张：取不到就问，问不到就停并报“缺 X，未生成”。
- 空值不找候选，直接说“还没填”；值不合法只报“不在模板里”，不列猜测项。
- 要重开一笔：`discard --app <旧id>` 后重新 `init`/`add`；报 `duplicate-in-other-app` 就是这个处理。
- 不用 `ls`/`cat`/`grep` 翻状态，`status` 一条看全。
