---
name: reimbursement
description: "把发票、行程单整理成公司《费用报销单》并交付。用户发送 /报销，或提到报销、发票、行程单、报销单时触发。"
---

# 费用报销单

六步。每条命令都从这里开始，**直接整条复制执行**，不要省略参数：

```bash
python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py <命令>
```

在**当前可写的工作目录**执行。单据建在 `./reimbursements/`，换目录会看不到之前的单，会重复建单。

## 第一步：看开关

用户一提报销，第一条命令必须是这条，没有例外：

```bash
python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py status
```

从输出里记下三件事：

- `recognition`：`local` 或 `cloud`，决定第二步怎么取字段
- `apps[].missing`：这笔单还缺什么（`department`、`category`、`row-1-subject`）
- `writable.config`：`false` 表示配置目录只读，不要执行 `config`，部门/类别改用 `init --department/--category` 传

还没有单时 `apps` 是空数组，`missing` 要等 `init` 之后才有。

## 第二步：建单、提取发票

先建单。把 `<报销人>` 换成用户说的或票面姓名，取不到就问，不要从旧单里拿：

```bash
python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py init --applicant <报销人>
```

部门、类别知道就一起传，不知道就不传：

```bash
python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py init --applicant <报销人> --department <部门> --category <类别>
```

输出里的 `app` 就是本单编号。<ID> 后面每条命令都用它，原样替换，不要自己编。

**add、update、fill 必须带 `--app <ID>`**，不带会报 `app-required`，不会自动挑旧单。

### 取字段

- **local**：直接加票，CLI 自己识别：

  ```bash
  python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py add <文件> --app <ID>
  ```

- **cloud**：PDF 用 `text <文件>` 取文本；图片用你自己的图像读取工具看（`read_image` 是 agent 工具，不是 `reimbursement.py` 的子命令，别去 CLI 里执行）。读到「发票号码」「价税合计」就直接解析，读不到再 `extract <文件>`，都没有才用 `office` 技能打开。字段齐了，逐张执行：

  ```bash
  python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py add <文件> --app <ID> --fields '{"invoice_number":"12345678","invoice_type":"普通发票","issue_date":"2026-12-01","seller_name":"商家名","item_name":"*住宿服务*住宿费","total_with_tax":"400.00","tax_amount":"0.00","amount":"400.00","is_red":false}'
  ```

  字段 JSON 只允许这些键：`invoice_number`、`invoice_type`（专用发票/普通发票/红字发票，铁路票按普通发票）、`issue_date`、`seller_name`、`item_name`、`total_with_tax`、`tax_amount`（普票填 `"0.00"`）、`amount`、`is_red`。

  其中 `invoice_number`、`item_name`、`total_with_tax`、`amount` 必须从票面读到；`issue_date`、`seller_name` 读不到就用当天和空，不要编。

  `add` 报 `missing-item-name`：票面商品名没读出来。问用户这几张票是什么费用（住宿/餐饮/办公用品/打车…），把用户原话写进 `item_name` 再 `add`，不要用占位符编。

  `text <文件>`、`extract <文件>`、`subjects` 都不带 `--app`，直接执行。

  `add` 返回 `duplicate:true` 表示这张票已经在本单里，没有新增行；不要改文件内容绕过，先 `status` 看行数，确认它是不是已经加过。

  `add` 报 `invoice-number-invalid` 或 `amount-mismatch`：票面读错了，重新读图或核对票面，不要改数字硬填。报 `duplicate-in-other-app`：这张票已收进另一笔单，先 `status` 确认，要重开就 `discard` 旧单，不要改文件绕过。

- 非发票：`add <文件> --app <ID> --kind attachment`。

每张票回一句：“第 N 张：商家，¥金额，票型。” 这一阶段不问问题。

## 第三步：读手册

读 `assets/报销制度（试用版）.pdf`，用《常见报销事项指引》判类别和每行科目。

- **类别看部门和这笔钱办什么事，不要从科目反推。** 差旅费、交通费、业务招待费都可能落在管理/研发/销售
- 类别落到模板原词：研发、生产制造、销售、管理
- 科目以 `subjects` 为准，手册只负责判断，不许自创
- 手册里的科目名模板里没有（比如“专家差旅费”），查 `subjects` 后问用户选哪一项，不要硬套
- 手册没覆盖的按商家、商品名判；判不出进第四步

## 第四步：问缺失

按 `status` 的 `missing`、票面读不出的字段、第三步判不出的科目，合并成**一条**消息问用户：

- 票面读不出的 `item_name`、`seller_name`、金额：直接问，不要用占位符

- 报销部门：先取 config 默认，取不到问
- 类别：只取 config 默认，没有就问，不沿用上一笔
- 报销人：票面姓名 → 用户回答，都取不到就问
- 判不准的科目：给 2–3 个候选让用户挑
- 项目：问一句有没有，没有留空

旧单只在 `status` 里出现，**不许 `show`，不许从里面取姓名、部门、类别、科目**。
不问日期、金额、税额、摘要、页数、借款（自动算或默认 0）。

## 第五步：填表

用户回答后，逐条执行，把值换成用户给的：

```bash
python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py update --app <ID> --header department=<部门> --header category=<类别>
python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py update --app <ID> --row 1 --field subject=<科目>
python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py update --app <ID> --row 2 --field subject=<科目>
python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py fill --app <ID>
```

- `--row` 一次只改一行，一条命令写两个 `--row` 会报 `multiple-rows`
- `--field` 必须带 `--row`，否则报 `row-required`
- 类别和科目必须是模板原词
- `fill` 报 `missing-subject` / `missing-department`：说明哪行缺科目、缺部门，回去问
- `fill` 报 `missing-summary`：这一行没有摘要，说明当初 `add` 没带 `item_name`；用 `discard` 重开一笔，带 `item_name` 重新加票
- `fill` 报 `invalid-subject`：用 `subjects` 查清单后问用户选哪个
- `fill` 报 `invalid-category`：类别只能是研发、生产制造、销售、管理
- 同一处失败最多重试一次

## 第六步：交付

1. 从 `fill` 输出拿 `path`。没有 `path` 就是没生成成功，停下报告缺什么，禁止拿模板或其他单的文件顶替
2. 用 `present` 工具交付这个 `path`
3. 执行：

   ```bash
   node /opt/v-harness/skills/voffice/scripts/voffice.mjs upload <path>
   node /opt/v-harness/skills/voffice/scripts/voffice.mjs open <云端文件名>
   ```

4. 把返回的 `url` 原样发给用户，说明审批/签字区留空、A4 横向打印

## `/报销` 入口（飞书 / 微信 / QQ 等 IM 渠道）

IM 渠道里的 `/报销` 走槽位状态机，由 `reimbursement.py flow step` 驱动；其他说法和网页流程仍按上面六步交付。状态机只保存槽位、校验、渲染提示和出单，**语义理解由你完成**：

- 把用户的每条消息解析成结构化意图再调用 CLI；不要自己维护对话流程或拼业务提示。
- 每个 IM 聊天固定传同一个 `--chat <聊天标识>`，并带上入站 `--message-id <消息id>`（重投幂等）。
- 用户发 `/报销`：调 `flow step --entry`；同一条消息里已经带了表头信息就一起传 `--header`。
- 表头槽位：`--header applicant=张三 --header department=研发部 --header project=项目A --header category=研发`。用户用自然语言说或更正表头都转成这些参数；项目没有时传 `--header project=`。**类别由你根据部门、项目和《常见报销事项指引》/制度判断**，取值只能是模板里四类之一（`研发`、`生产制造`、`销售`、`管理`），不向用户追问类别；判断依据不足或不在模板里才问用户。
- 发票：把入站图片/PDF 的本地路径传给 `--file <路径>`。`cloud` 模式下第一次调用可能返回 `needs_fields`：用 `read_image` 或 `text` 读票，按 `add` 的字段 JSON 规范把每张票的字段按顺序放到 `--fields '<json>'` 再调用一次（同一个 `--message-id`）。`local` 模式不用传 `--fields`。用户随时补发的发票、表头没填完时先发的发票，都直接传 `--file`，状态机会先收下并提醒缺的表头。
- 用户说“好了 / 发完了 / 就这样”：传 `--done`。如果发票一张都没有，状态机会提示先发发票。
- 状态机返回 `reply`：**原样发送给用户**（`present`/文本），不要改写或补充；返回 `active: false` 表示没有进行中的报销流程，按普通对话处理。
- 返回 `needs_category`：根据 `header` 判断类别后，调 `flow step --chat <聊天标识> --header category=<类别>` 继续拿 `reply`。中间结果不要发给用户。
- 返回 `needs_choices`：列表里是还缺科目候选的发票（含 `summary`、`seller_name`、`item_name`、`amount`）。按《常见报销事项指引》为每张票选 2–3 个模板内候选科目，用 `--choice <行号>=<标签>:<科目1>|<科目2>` 调用 `flow step`（只传 `--choice`），拿到要发送的科目选择提示。标签用简短费用名（如 `餐饮费`、`交通费`）。
- 用户回答科目（编号、科目名、一次答一部分都行）：由你解析成 `--subject <行号>=<科目名>` 调用 `flow step`；科目名必须是模板 `subjects` 里的原词。用户答案对不上模板或候选时，重新发送原来的选择提示并指出问题，不要自行编科目。
- 用户发来的内容无法归入任何槽位（闲聊、乱序、突然发图）：不丢已有槽位；把能识别的表头/文件/科目照常传入，无法识别的就不传参数调一次 `flow step --chat <聊天标识>`，拿回当前状态提示重新引导用户。用户要取消就传 `--cancel`。
- 返回 `xlsx`（同时 `done: true`、`reply` 为空）：**只发这个 xlsx 文件**。只调用一次 `present` 交付这个路径；不要调用 `dsh_im_return_file`、不要重复调用 `present`、不要上传 V-Office、不要 `open`、不要发链接、路径或审批/打印说明，最终回复不要再输出文字或 Markdown 文件链接。

一次完整对话的调用顺序示例：

```sh
python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py flow step --chat c1 --entry
python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py flow step --chat c1 \
  --header applicant=张三 --header department=研发部 --header project=项目A --header category=研发
python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py flow step --chat c1 \
  --file /tmp/invoice-1.jpg --fields '<字段JSON>'
python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py flow step --chat c1 --done
# 若返回 needs_choices：
python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py flow step --chat c1 \
  --choice '1=餐饮费:业务招待费|员工福利费'
python3 /opt/v-harness/skills/reimbursement/scripts/reimbursement.py flow step --chat c1 \
  --subject '1=员工福利费'
```

## 红线

- 不猜、不自作主张：取不到就问，问不到就停并报“缺 X，未生成”
- 空值不找候选，直接说“还没填”；值不合法只报“不在模板里”
- 重开一笔：`discard --app <旧ID>` 后重新 `init`/`add`
- 不用 `ls`/`cat`/`grep` 翻状态，`status` 一条看全
