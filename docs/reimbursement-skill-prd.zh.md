# v-harness 费用报销单 Skill — 需求文档
[English](reimbursement-skill-prd.md) | 中文

状态：草稿（2026-12-07）

适用项目：v-harness（`/home/wr/v-harness`）

关联输入：公司《费用报销单模板一.xlsx》、《报销制度（试用版）.pdf》、现有 `skills/`、`PLUGINS.md`、`MULTIUSER.md`

关联外部系统：V-Lens（发票 OCR/字段抽取）、dsh-im（微信入口）

## 1. 背景

### 1.1 目标用户与场景

公司内部开发人员自己报销：把发票、行程单、审批表等材料发给 v-harness（网页或微信），由 v-harness 自动整理、按公司模板填好《费用报销单》，用户确认后直接交给财务。

用户不需要理解 OCR、模板公式或报销科目，只需要：

1. 上传材料；
2. 回答少量缺失信息（部门、类别、项目、原借款等）；
3. 确认生成的表格；
4. 下载并交财务。

### 1.2 现状

v-harness 已具备：

- 每租户一个 Linux 账号、一个 dsh 进程、一份 `DSH_HOME`，租户间 OS 级隔离（`MULTIUSER.md:7`）。
- 文件系统 skill、agent 工具插件、客户端卡片三层扩展模型（`PLUGINS.md:9`）。
- `office-xlsx` / `office` 工具：用 openpyxl/pandas 创建、修改、校验 xlsx（`packages/skill/skill-office/assets/office/SKILL.md`）。
- `voffice` skill：把产物存到 V-Office，取在线预览/编辑链接（`skills/voffice/SKILL.md`）。
- `dsh-im` 微信入口（`gateway/agent-plugins/registry-plugins.json:3`）。
- 随包 Python 与 `openpyxl` 等库，通过 `load_workspace_dependencies` 获取（`packages/skill/tool-workspace-dependencies`）。

V-Lens 已具备：

- 发票上传、OCR、LLM 字段提取、双引擎校对、查重、报销集、通用 Excel/PDF/ZIP 导出。
- 本地 OCR 算力（PaddleOCR/PP-OCRv4；GPU profile 使用设备上的 ollama 视觉模型），可以先本地识别和规则解析，不消耗外部 LLM token；本地 OCR 与 LLM 双引擎可按配置分开使用。
- MCP 只暴露 `extract_document` / `polish_text`，返回 text/tables/layout，不返回结构化发票字段（`backend/app/routers/mcp.py:50`）。
- 结构化发票字段绑在 `upload → 异步 OCR → GET /api/invoices/{id}` 流程上，会创建发票记录。
- `invoice_type` 未落库，导出时硬编码“电子发票”（`backend/app/services/reimbursement_service.py:557`）。
- 没有“只抽取、不建发票记录”的接口。

### 1.3 要解决的问题

1. v-harness 没有报销 skill：材料收完以后没有下一步。
2. V-Lens 只做到“发票识别成字段”，没有把字段交给后续流程；它的通用 Excel 也不是公司模板。
3. 公司模板和制度是固定的，必须逐格填写、保留公式、控制 20 行/一单一类别等规则。
4. 微信入口需要把图片/文件落到租户 workspace，并把发送者映射到当前 VOS 用户。
5. 生成记录要能查，至少申请人自己能找回历史报销单。

另外，默认把每张发票的整页 OCR 文本都送给大模型会浪费 token。应优先使用 V-Lens 本地 OCR/规则解析，只有低置信度或关键字段缺失时才升级到 LLM。

## 2. 目标与非目标

### 2.1 目标

- **P0**：v-harness 提供一个 `reimbursement` skill，完成“收材料 → 抽字段 → 按模板填表 → 校验 → 输出 xlsx → 本地记录可查”。
- **P0**：模板填写确定性执行，金额/税额/合计/页数/应退补由代码计算，不依赖模型心算。
- **P0**：微信入口通过 dsh-im 接收图片/文件；至少支持单聊，材料落到当前租户 workspace。
- **P0**：V-Lens 作为可替换的发票字段来源；skill 不依赖 V-Lens 的报销集或通用 Excel。
- **P0**：抽取默认走低 token 模式：V-Lens 本地 OCR/规则解析优先，LLM 只按需升级；简单发票不产生 LLM 调用。
- **P1**：网关级报销记录/查询（跨会话、跨设备），财务或本人按时间/状态查询。
- **P1**：非发票附件（审批表、合同、行程单）纳入附件清单和页数统计。
- **P1**：合并打印 PDF、V-Office 归档、导出记录。

### 2.2 非目标

- 不在 V-Lens 内实现公司报销模板、制度、审批流或记录。
- 不实现审批自动化、付款、借款、财务系统对接；审批意见和签字仍由人手工完成。
- 不做财务级跨用户报表、权限体系或对账；P0 只做申请人自己的记录。
- 不训练/微调 OCR 模型；不解决发票识别准确率本身。
- 不自动替用户提交给财务；必须用户确认后由用户发送。
- 不承诺自动生成“小票合并粘贴页”；P0 只填报销单，粘贴由用户完成。

## 3. 术语

| 术语 | 含义 |
|---|---|
| 申请 / application | 一次报销的材料集合与表单数据 |
| 材料 / material | 一张发票、行程单、支付凭证、审批表或合同 |
| 明细行 / row | 报销单 5–24 行中的一行，一般对应一张发票 |
| 模板 | 公司《费用报销单模板一.xlsx》 |
| 科目 | 模板 `K` 列的 28 个报销科目 |
| 类别 | 研发 / 生产制造 / 销售 / 管理，一张单只能一个 |
| 完成信号 | 用户表示“发完了/没有了/填单吧”，触发冻结材料与填表 |
| 低 token 模式 | V-Lens 本地 OCR/规则解析优先，LLM 只在低置信度/缺字段时升级 |

## 4. 用户流程

### 4.1 微信/会话主流程

1. 用户在单聊里说“我要报销”或直接发第一张发票。
2. skill 创建 application（collecting），回复已收到，并告知还缺哪些常见材料（按费用类型）。
3. 用户连续发送图片/PDF/文件；skill 逐条确认，按 message id + 文件 SHA-256 去重。
4. 每收到一张发票，skill 调用 V-Lens 的低 token 抽取（本地 OCR/规则优先）；只有低置信度或关键字段缺失时才升级到 LLM。抽取失败时明确告诉用户哪张需要重拍/补信息。
5. 用户说“发完了/没有了/填单吧”，或材料清单满足后 skill 询问“还有材料吗”，用户确认。
6. skill 冻结材料，统一校验：类别、科目、20 行上限、专票/普票、金额、抬头/税号、重复票、差旅/加班标准。
7. 缺少表头信息时一次性追问：部门、类别、报销人、填单人、项目、原借款、附件页数。
8. skill 生成 xlsx，回复摘要（张数、合计、税额、应退/补、warnings），把文件交给用户。
9. 用户确认后，文件落到 `~/reimbursements/<id>/out/`，manifest 标记 `exported`；用户自行打印/交财务。
10. 用户以后说“查一下我上个月的报销”，skill 从本地 manifest 列表返回。

### 4.2 网页/手动文件流程

没有 dsh-im 或微信不可用时，用户可以直接把文件放到会话 workspace 或通过上传入口交给 skill；后续流程相同。P0 必须保证这条兜底路径可用。

### 4.3 完成信号

优先级：

1. 用户明确说“发完了/没有了/就这些/填单吧”；
2. 材料清单满足（按费用类型）；
3. 静默超时后询问“还有材料吗”，用户确认。

**不能只靠超时自动出单。** 自动填单只生成草稿，必须用户确认后才标记 exported。

## 5. 功能需求

### F1 材料接收（P0）

- 接收图片（JPG/PNG）、PDF；单文件上限沿用 V-Lens 的 10MB；超限要明确报错。
- 接收微信图片/文件时保留原始字节；不要只拿压缩缩略图。
- 每条材料记录：`message_id`、`sender_id`、`chat_id`、`file_name`、`mime`、`sha256`、`size`、`received_at`。
- 同一 `message_id` 或同一 `sha256` 重复投递时返回已有材料，不重复建行。
- 文件写入 `~/reimbursements/<id>/materials/`，文件名做 zip-slip 清洗。

### F2 申请/会话（P0）

- 同一微信单聊 + 同一用户 + 连续材料默认归入同一个 collecting application。
- 用户说“新报销/重新开始”时创建新 application。
- application 状态：`collecting → parsing → needs_review → ready → filled → confirmed → exported`；失败可 `cancelled`。
- 状态持久化在 `manifest.json`，不依赖会话历史。
- 同一 application 的处理串行化，避免并发写 manifest。

### F3 发票字段抽取（P0）

- skill 通过 V-Lens 获取结构化字段；V-Lens 是默认实现，但不是唯一实现。
- 优先使用无状态抽取接口（见 §9.2）；不可用时回退到现有 `POST /api/invoices/upload` + 轮询 `GET /api/invoices/{id}`。
- **默认低 token 模式**：先走 V-Lens 本地 OCR + 规则/解析器，不调用 LLM。本地 OCR 使用设备 CPU；GPU profile 使用设备上的 ollama 视觉模型，都不产生外部 LLM token。
- **按需升级**：本地结果置信度低于阈值、关键字段缺失、或 OCR/规则冲突时，才升级到 LLM；只发送必要的字段/文本片段，不把整页 OCR 文本整段重发。升级次数按单张/单申请设上限。
- **llm 模式**：只有用户/管理员明确要求，或本地 OCR 不可用时才整体走 LLM。
- 抽取结果至少包含：发票号码、发票代码、发票类型（专用/普通/红字）、开票日期、购方名称/税号、销方名称/税号、项目名称、金额、税率、税额、价税合计、置信度、问题列表、页数，以及 `mode_used` / `used_llm` / `llm_calls`。
- 低置信度、关键字段缺失、OCR/LLM 不一致时，材料标记 `needs_review`，在聊天里逐项问用户，不静默填入；用户确认的结果优先于模型。
- 抽取失败可重试；重试不重复建材料。相同文件 SHA-256 + 相同 mode 命中缓存时不再调用 OCR/LLM。

### F4 类别与科目（P0）

- 类别只能是研发、生产制造、销售、管理；不同类别必须拆单。
- 科目只能是模板的 28 个科目（见附录 B）；必须用列表内的值。
- 科目映射优先级：
  1. 用户明确指定；
  2. 规则/关键词映射（配置在 `policy.json`）；
  3. 模型建议 + 用户确认；
  4. 仍不确定时问财务意见，不写“其他”糊弄。
- 一张单内允许出现多个科目；但类别只能一个。
- 标记“硬件相关”用于研发/生产制造的审批路由；判定依据由用户确认或按科目/项目配置。

### F5 模板填表（P0）

- 复制模板，只写数据单元格；保留公式、合并、样式、数据验证、打印区。
- 固定映射见 §6。
- 日期写成文本 `YYYY.M.D`，不写 Excel 日期。
- 金额写数值；`J` 列只有增值税专用发票才填。
- 页数用中文大写写入 `L3`。
- `C25` 原借款没有就留空/0；有借款时由模板公式计算应退/补。
- `J34` 填填单人姓名，`L34` 填日期。
- 审批意见、领款人签字、会计/复核/签字区一律留空。
- 模板变更时只改模板和映射，不改脚本逻辑。

### F6 校验（P0）

必须校验：

- 一张单一个类别；明细行 1–20 行。
- 科目在 28 个列表内。
- 金额、税额为有效数值；合计 = 各行金额之和；税额只统计专票。
- 专票才允许 `J` 列有值；普票填了含税额要报错。
- 日期有效，格式正确；跨月/跨年只提示，不擅自改。
- 发票抬头/税号与公司配置一致（配置为空时跳过并提示未配置）。
- 同一发票号码/文件 SHA-256 在本次申请内不重复；跨申请重复只提示。
- 差旅/加班标准：住宿、工作餐、打车、餐补超标准时提示，不自动改金额。
- 附件页数不少于明细行数；少页提示。
- 原借款与合计的应退/补方向正确。

输出 `warnings[]` 与 `errors[]`；有 error 不生成最终文件，或生成后标记 `needs_review`（由实现决定，但必须明确）。

### F7 输出与交付（P0）

- 输出一张 xlsx，文件名建议：`<报销人>_<类别>_<YYYYMMDD>_费用报销单.xlsx`。
- 同时输出 `manifest.json` 和 `warnings.json`（或合并到 manifest）。
- 用 `present` / 文件卡片交付；微信里发文件或下载链接。
- 告知用户：审批意见和签字区留空，需要手写；打印设置已保留 A4 横向。
- P1 可选：合并 PDF、V-Office 归档、ZIP。

### F8 记录可查（P0 最小）

- 每个 application 保存 `manifest.json`，至少含：id、created_at、updated_at、status、applicant、department、category、period、materials 摘要、form 摘要、exports、warnings。
- skill 提供 `list` 能力：按申请人、时间范围、状态、类别过滤；默认只列当前租户自己的记录。
- 记录位置：`~/reimbursements/<id>/`；跨设备/跨会话可查，依赖租户 workspace 持久化。
- P1 如需财务/管理员跨用户查询，再引入网关 SQLite 台账；P0 不做。

### F9 错误、重试与降级（P0）

- V-Lens 不可用：材料标记 `pending_extract`，提示稍后重试；不要伪造字段。
- OCR 失败/低置信度：保留原件，标记 `needs_review`，让用户重拍或手填关键字段。
- 文件超限/格式不支持：明确报错；微信图片可提示发原图/PDF。
- 模板缺失/损坏：停止生成，报告具体缺失的工作表或单元格。
- 重复消息/重复文件：幂等返回，不重复入账。
- 生成失败：保留 input.json 与材料，可重跑。
- 任何情况下都不要自动替用户提交财务。

## 6. 模板契约

模板：`费用报销单模板一.xlsx`，工作表 `报销单模板一`，打印区 `A1:M34`，A4 横向。

| 单元格/区域 | 内容 | 写入规则 |
|---|---|---|
| `M1` | 报销部门 | 文本；来自用户/部门映射 |
| `M2` | 类别 | 只能是 研发/生产制造/销售/管理；模板已有数据验证 |
| `L3` | 单据及附件共（ ）页 | 中文大写页数；保留括号和“页” |
| `A5:A24` | 序号 | 模板已预填 1–20，不要重写 |
| `B5:B24` | 日期 | 文本 `YYYY.M.D`，如 `2026.1.5` |
| `C5:C24` | 报销人 | 逐行；默认申请人，可多人 |
| `D5:D24` | 摘要 | 合并 `D:H`；写清事项，不写发票商品名堆砌 |
| `I5:I24` | 金额（元） | 数值；合并小票填本页合计 |
| `J5:J24` | 含税额（仅限专票） | 只有增值税专用发票才填，其他留空 |
| `K5:K24` | 报销科目 | 必须是 28 个科目之一；模板有数据验证 |
| `L5:L24` | 所属项目编号/名称 | 合并 `L:M`；可选 |
| `C25` | 原借款 | 数值；没有就留空/0 |
| `I25` / `J25` | 合计 / 税额合计 | 模板公式，不要覆盖 |
| `C26` | 应退/补款金额 | 模板公式，不要覆盖 |
| `I26` | 人民币大写 | 模板公式，不要覆盖 |
| `B28:J33` | 按科目/报销人汇总 | 模板数组公式，不要覆盖 |
| `K28/K30/K32` | 部门/行政/领导意见 | 留空手写 |
| `J34` | 填单人 | 姓名 |
| `L34` | 填单时间 | `YYYY 年 M 月 D 日` |

硬约束：

- 不改模板的公式、合并、数据验证、打印区、列宽、行高。
- 最多 20 行；超过拆单。
- 一张单一个类别；不同类别拆单。
- 小票合并粘贴时，一行对应一页合计；摘要写清页数和内容。
- 审批/签字区永远不填。

## 7. 制度规则

制度来源：《报销制度（试用版）》。规则必须配置化，不硬编码在代码里。

### 7.1 类别

研发、生产制造、销售、管理。一张单只能一个类别。

### 7.2 科目

28 个：原材料、材料费、加工费、设计试验费、委托研发费用、检验费、知识产权费用、设备调试费、设备维护费、其他研发费用、固定资产、修理费、运输费、差旅费、交通费、员工福利费、业务招待费、办公费、租赁费、水电费、保险费、咨询服务费、云服务费、展览费、会议费、广告费、佣金、其他。

### 7.3 审批路由

| 场景 | 金额 | 路由 |
|---|---|---|
| 研发/生产制造，硬件相关 | ≤1,000 | 第一审批人 |
| 研发/生产制造，硬件相关 | 1,000–10,000 | 第二审批人 |
| 研发/生产制造，硬件相关 | >10,000 | 最终审批人 |
| 研发/生产制造，非硬件 | 任意 | 最终审批人 |
| 销售/管理 | ≤2,000 | 第一审批人 |
| 销售/管理 | >2,000 | 最终审批人 |
| 差旅/加班，标准内 | 任意 | 行政核实后交财务 |
| 差旅/加班，超标准 | 任意 | 总经理 |

审批人姓名、公司抬头/税号、部门映射等私有信息放 `policy.local.json`，不提交仓库。

### 7.4 差旅与加班标准

- 差旅：飞机经济舱、高铁二等座、火车硬卧。
- 住宿：一线 400、二线 300、其他 200 元/人/天。
- 工作餐：100 元/人/天。
- 加班打车：工作日 22:00 后回家、周末/节假日往返，≤100 元/人/天。
- 加班工作餐：工作日 21:00 后；周末/节假日 4–8 小时一餐，>8 小时两餐；≤50 元/餐。
- 标准内实报实销，超标准需总经理批准；skill 只提示，不改金额。

### 7.5 附件清单

| 事项 | 附件 |
|---|---|
| 物料采购 | 发票、采购合同、采购申请单、送货单、入库单 |
| 委托设计/检验/研发 | 发票、委托合同、付款申请单 |
| 委托加工 | 发票、委托合同、付款申请单 |
| 固定资产 | 发票、采购合同、采购申请单、资产登记信息 |
| 设备维修 | 发票、维修合同或维修单、付款申请单 |
| 出差差旅 | 火车票、机票/行程单、出租车票、工作餐发票、出差审批表、行程说明 |
| 市内交通 | 出租车票/加油/停车发票、办事目的与起止说明 |
| 加班补贴 | 出租车票/公交票/餐饮发票、加班审批表 |
| 业务招待 | 餐饮发票、招待审批表 |
| 办公用品 | 发票、采购申请单 |

其他填写规范：

- 押金、分期付款在摘要注明“（有押金条）”“（首期款）”“（尾款）”等。
- 电子发票 A4 打印；纸质小票可合并粘贴，注明页数和合计。
- 附件顺序与明细行一致；不要订书针。
- 境外消费：附扣款证明/汇率说明；按实付人民币或消费日中国银行中间价折算。

## 8. 数据与文件布局

### 8.1 工作区

```
~/reimbursements/
  <application-id>/
    manifest.json
    input.json
    materials/
      <sha256>_<filename>
    out/
      <报销人>_<类别>_<YYYYMMDD>_费用报销单.xlsx
      warnings.json
```

- `application-id`：`<YYYYMMDD>-<applicant-slug>-<short-hash>`。
- 所有路径在租户 home 内；禁止 `..` 和绝对路径。
- 记录持久化依赖租户 workspace；容器重建/迁移策略由 v-harness 现有卷负责。

### 8.2 manifest.json

```json
{
  "id": "20260105-zhangsan-a1b2c3",
  "created_at": "2026-01-05T10:00:00+08:00",
  "updated_at": "2026-01-05T10:05:00+08:00",
  "status": "exported",
  "applicant": "张三",
  "department": "软件开发部",
  "category": "管理",
  "period": "2026-01",
  "materials": [
    {
      "id": "m1",
      "type": "invoice",
      "file": "materials/abc123_发票.pdf",
      "sha256": "abc123",
      "message_id": "wx-msg-1",
      "status": "extracted",
      "extract": {
        "invoice_number": "...",
        "invoice_type": "普通发票",
        "issue_date": "2026-01-05",
        "seller_name": "...",
        "amount": "108.93",
        "tax_amount": null,
        "total_with_tax": "108.93",
        "confidence": 0.96,
        "issues": []
      }
    }
  ],
  "form": {
    "department": "软件开发部",
    "category": "管理",
    "applicant": "张三",
    "filler": "张三",
    "fill_date": "2026-01-05",
    "pages": 3,
    "loan": "0.00",
    "rows": []
  },
  "exports": [
    {
      "format": "xlsx",
      "path": "out/张三_管理_20260105_费用报销单.xlsx",
      "sha256": "...",
      "created_at": "2026-01-05T10:05:00+08:00"
    }
  ],
  "warnings": []
}
```

## 9. 接口

### 9.1 Skill 入口（建议）

- `SKILL.md` 负责对话流程、完成信号、追问、确认、错误文案。
- `scripts/reimbursement.py`（或 Node CLI）负责状态与编排：`init`、`add`、`list`、`complete`、`fill`、`show`。
- `scripts/fill_form.py` 负责纯填表：输入 `input.json`，输出 xlsx + JSON 回执。
- `assets/费用报销单模板一.xlsx`：空白模板，清除示例人员数据。
- `assets/policy.json`：类别、科目、审批档位、差旅/加班标准、附件清单；`policy.local.json` 覆盖私有信息。

P0 可以只做一个 Python CLI 包揽状态与填表；但填表逻辑必须独立可测。

### 9.2 V-Lens 抽取契约（依赖）

**推荐：无状态接口**

```
POST /app/com.ictrek.v-lens/api/invoices/extract
Content-Type: multipart/form-data
file=<binary>
filename=<name>
persist=false
mode=local            # local | hybrid | llm；默认 local，不调用 LLM
```

响应：

```json
{
  "ok": true,
  "invoice": {
    "invoice_number": "...",
    "invoice_code": "...",
    "invoice_type": "专用发票|普通发票|电子发票|红字发票",
    "issue_date": "2026-01-05",
    "buyer_name": "...",
    "buyer_tax_id": "...",
    "seller_name": "...",
    "seller_tax_id": "...",
    "item_name": "...",
    "amount": "100.00",
    "tax_rate": "13%",
    "tax_amount": "13.00",
    "total_with_tax": "113.00",
    "is_red": false,
    "page_count": 1
  },
  "confidence": 0.96,
  "mode_used": "local",
  "used_llm": false,
  "llm_calls": 0,
  "needs_llm": false,
  "escalated_fields": [],
  "suggested_fields": [],
  "token_usage": null,
  "issues": [],
  "meta": { "engine": "...", "model": "...", "elapsed_ms": 1200 }
}
```

要求：

- `persist=false` 时不创建发票记录、不进入报销集。
- 同一文件 SHA-256 可缓存/幂等，重复调用返回同一结果。
- **默认 `mode=local` 不调用 LLM**：本地 OCR/规则不足时返回 `needs_llm=true` 和 `suggested_fields`，由调用方决定是否升级，避免 V-Lens 自己偷偷消耗 token。
- `mode=hybrid`：只对低置信度/缺失字段升级；`escalated_fields` 标明升级了哪些字段；单张最多 N 次 LLM 调用（N 可配置）。
- `mode=llm`：整张走 LLM，只用于用户明确要求或本地 OCR 不可用。
- 返回 `used_llm`、`llm_calls`、可选 `token_usage`，方便 v-harness 统计与限流。
- 相同 SHA-256 + mode 缓存；重复上传不重复调用。
- 错误码稳定：文件格式不支持、文件过大、OCR 不可用、模型未就绪、解析失败。
- 鉴权：VOS 用户 Bearer；v-harness 网关代签，agent 不持有 token。
- 若 V-Lens 暂不提供该接口，回退到 `upload` + 轮询；回退模式会创建 V-Lens 发票记录，需在文档中标注。

### 9.3 dsh-im 要求（依赖）

- 单聊接收图片/文件，下载原始字节到当前租户 workspace。
- 传递 `message_id`、`sender_id`、`chat_id`、`received_at`。
- 将发送者映射到当前 VOS 用户/租户；不能由消息内容自报身份。
- 支持发送文本、文件/下载链接；支持在文件生成后回复用户。
- 不把 VOS token 暴露给 agent 子进程。
- 如果 dsh-im 只支持文本，P0 必须提供手动文件投放/网页上传兜底。

### 9.4 鉴权与租户

- skill 以租户 dsh 进程身份运行；只能访问自己的 `~/reimbursements`。
- 调 V-Lens 时由 v-harness 网关做每租户 capability 代理（参考 `gateway/office.mjs` 的 `voffice.sock` 模式），或使用受限 service token + 用户断言。
- 禁止把 VOS access token 写入环境变量、workspace、会话日志或 `presentationMeta`。

## 10. 非功能需求

### 10.1 确定性

- 模板填写、金额计算、页数大写、科目校验必须是代码路径；模型只负责抽取建议、摘要润色、追问。
- 同一输入重复运行应得到相同单元格内容（文件时间戳除外）。

### 10.2 隐私与安全

- 发票、税号、银行信息属于敏感数据；只在当前租户 workspace 和当前单聊处理。
- 不在群聊回显完整票号/税号；不把敏感信息放进 `presentationMeta` 或工具结果摘要。
- 模板和制度中的公司私有信息不提交公开仓库；`policy.local.json` 不提交。
- 生成文件不自动外发；用户确认后由用户发送。

### 10.3 幂等与并发

- `message_id` + `sha256` 去重。
- 同一 application 串行处理；manifest 写入使用原子替换。
- 重复“完成”信号不重复生成文件；已有 exported 记录返回原文件。

### 10.4 限制

- 单文件 ≤10MB；单 application ≤20 行；单次材料数量建议 ≤50。
- 支持 PDF/JPG/JPEG/PNG；HEIC/OFD/压缩包 P0 不支持，明确报错。
- 模板最多 20 行；超过拆单。

### 10.5 性能与 token 成本

- 单张发票抽取目标 ≤10 秒（依赖 V-Lens）；批量材料并行度受限，避免打爆 OCR。
- 填表脚本 <1 秒；不阻塞聊天。
- 长任务（OCR/PDF）异步化，聊天里给进度。
- **默认不消耗 LLM token**：本地 OCR/规则解析优先；只有低置信度/缺字段才升级，单张最多一次 LLM 调用（可配置）。
- 相同文件 SHA-256 + mode 命中缓存，重复上传不重复调用。
- 不要在 skill 侧把整页 OCR 文本再送给模型做二次总结；摘要优先用规则/模板，必要时只送关键片段。
- 记录 `mode_used`、`used_llm`、`llm_calls`、可选 `token_usage`，便于统计和限流。

### 10.6 兼容性

- 不修改现有 `voffice`、`office-xlsx`、`album`、`image-studio` 等 skill 的行为。
- 新 skill 可被 `skill-toggles` 关闭；关闭后 CLI 拒绝执行。
- 模板/制度升级通过配置与版本号管理，不要求用户重装。

## 11. 验收标准

1. 微信单聊发送 3 张发票 + 1 张行程单，说“发完了”，skill 生成 1 张 xlsx；表头、明细、合计、页数大写正确。
2. 重复发送同一张图片（同 message id 或同 hash）不重复入行。
3. 发送 21 行材料时，skill 明确要求拆单或生成两张，不把第 21 行塞进模板。
4. 专票填写 `J` 列、普票留空；普票填含税额时被拒绝并提示。
5. 科目不在 28 个列表内时被拒绝；不确定时向用户/财务确认，不写“其他”糊弄。
6. 同一申请混入研发和管理两类时，skill 要求拆成两张单。
7. 模板公式、合并、数据验证、打印区在输出文件中保持；审批/签字区为空。
8. V-Lens 不可用时，材料标记待抽取，用户可重试；不生成假数据。
9. agent 环境中看不到 VOS token；V-Lens 调用经网关鉴权。
10. `list` 能按时间/状态查到自己生成的报销单；文件可重新下载。
11. 现有 v-harness skill 的测试不回归；新 skill 可被开关关闭。
12. 生成的 xlsx 在 Excel/WPS 中打开后公式重算正确，打印预览为 A4 横向。
13. 普通发票在默认 `local` 模式下完成抽取，`used_llm=false`；只有低置信度/缺字段时才升级。
14. `hybrid` 模式只对低置信度字段升级，返回 `escalated_fields`；同一文件重复上传不重复调用 LLM。
15. 抽取回执记录 `mode_used`、`used_llm`、`llm_calls`，可用于统计 token 消耗。

## 12. 测试计划

- **单元测试**：`fill_form.py` 用假数据填模板，断言 `M1/M2/L3`、明细行、`C25`、`J34/L34`、公式保留、数据验证保留、打印区保留。
- **边界测试**：0 行、20 行、21 行、无效科目、普票含税额、负数金额、超页数、无借款/有借款。
- **集成测试**：mock V-Lens 返回，验证材料 → input.json → xlsx 全链路；重复 message/hash 幂等。
- **token 测试**：高置信度 local 结果不触发 LLM；低置信度 hybrid 只触发一次；缓存命中不触发；`used_llm`/`llm_calls` 正确记录。
- **端到端**：dsh-im 或用文件投放模拟，走“收材料 → 完成 → 生成 → 下载”。
- **人工验收**：Excel/WPS 打开生成文件，检查打印预览、公式、汇总、签字区空白。
- **安全测试**：租户 A 不能读租户 B 的 `~/reimbursements`；agent 环境无 VOS token；路径穿越被拒绝。

## 13. 分期

### P0（本次）

- `reimbursement` skill + 模板资产 + `policy.json`。
- 确定性的 `fill_form.py`（或等价 CLI）。
- 单会话材料收集、完成信号、模板填写、校验、xlsx 交付。
- 本地 `manifest.json` 记录与 `list` 查询。
- V-Lens 抽取（无状态接口优先，upload+poll 回退）；默认本地 OCR/规则优先，LLM 按需升级。
- 手动文件投放兜底；dsh-im 单聊接入按依赖进度。

### P1

- 非发票附件类型、附件页数自动统计、附件清单校验。
- 合并打印 PDF、V-Office 归档、ZIP。
- 网关 SQLite 台账、跨会话/跨设备查询、财务只读视图。
- 小票合并粘贴页生成。
- 模板/制度版本管理与升级提示。

### P2

- 审批路由自动提示/审批表生成（仍不代签）。
- 与财务/飞书/采购系统对接。
- 统计报表、月度提醒。

## 14. 风险与待确认

| 风险/问题 | 影响 | 处理 |
|---|---|---|
| dsh-im 是否支持图片/文件下载、发送者映射 | 微信入口不可用 | 先确认能力；P0 保留手动投放兜底 |
| V-Lens 无无状态抽取接口 | 回退 upload+poll，产生发票记录 | 推动 V-Lens 加 `extract`；或接受记录并定期清理 |
| 本地 OCR 准确率不足 | 复核率上升，可能仍要 LLM | 置信度阈值可配；低置信度升级或人工确认 |
| LLM 升级策略失控 | token 反弹 | 单张/单申请上限、只送关键字段、缓存、统计 |
| 本地 OCR 算力被占满 | 抽取变慢/排队 | 限制并发、异步任务、必要时才升级 LLM |
| `invoice_type` 未落库 | 专票 `J` 列无法自动判断 | V-Lens 增加字段/返回；P0 允许用户指定 |
| 28 科目与现有 10 类不匹配 | 科目填错/被财务退回 | `policy.json` 映射 + 用户确认 |
| 公司抬头/税号、部门、审批人未配置 | 无法校验/提示 | `policy.local.json` 配置；未配置时提示 |
| 城市分级表缺失 | 住宿标准无法判断 | 配置一线/二线/其他城市清单 |
| 页数统计口径 | 附件页数不准 | P0 用户确认；P1 自动统计 PDF/图片页数 |
| 模板被财务更新 | 单元格/公式变化 | 模板版本号 + 回归测试；脚本只依赖映射 |
| 微信图片压缩/HEIC | OCR 准确率下降 | 提示发原图/PDF；P0 不支持 HEIC |
| 本地记录仅限当前租户 | 换设备/重装后丢失 | 依赖 workspace 持久化；P1 网关台账 |
| 生成文件被用户手改 | 公式/格式破坏 | 文档说明“改数据请重跑”，不要手改公式 |

## 15. 附录

### A. 模板数据验证

- `M2`：`"研发,生产制造,销售,管理"`。
- `K5:K24`：`报销单填写说明!$B$32:$B$62`（28 个科目）。
- 打印区：`A1:M34`；A4 横向。
- 关键公式：`I25=SUM(I5:I24)`、`J25=IF(SUM(J5:J24)=0,"",SUM(...))`、`C26=ABS(C25-I25)`、`I26` 人民币大写、`B28:C33`/`F28:G33` 汇总数组公式。

### B. 28 个科目

原材料、材料费、加工费、设计试验费、委托研发费用、检验费、知识产权费用、设备调试费、设备维护费、其他研发费用、固定资产、修理费、运输费、差旅费、交通费、员工福利费、业务招待费、办公费、租赁费、水电费、保险费、咨询服务费、云服务费、展览费、会议费、广告费、佣金、其他。

### C. 参考文档

- `PLUGINS.md`：skill / agent 工具插件 / 客户端卡片三层模型；每租户 capability socket；令牌不能进 agent。
- `MULTIUSER.md`：每租户 Linux 账号、dsh 进程、`DSH_HOME`；V-Office capability 模式。
- `skills/voffice/SKILL.md`：skill CLI 与 capability socket 的写法。
- `packages/skill/skill-office/assets/office/SKILL.md`：openpyxl 使用规范。
- V-Lens：`backend/app/routers/mcp.py`、`backend/app/routers/invoices.py`、`backend/app/services/reimbursement_service.py`。
