# 报销邮件助手（v1）

[English](README.md) | 中文

把现有报销技能、openmail 邮箱技能和 V-Office 交付串起来：报销人在对话里完成报销并可选发邮件给财务，财务在自己的邮箱里批量收单、校验、生成汇总表并标记入账/退回。所有邮件读取和发送仍由用户在 Mail 中批准，脚本不绕过 openmail，也不使用自定义 SMTP。

## 组成

- `scripts/reimbursement.py`：在原有 `init/add/update/fill/discard/reopen` 之上新增 `mail`（生成审核摘要与 openmail 草稿请求）、`delivery`（记录交付方式/对象/版本）、导出版本与 `superseded` 标记、邮件与财务配置项。
- `scripts/finance.py`：财务侧 `collect` / `inspect` / `verify` / `mark` / `list` / `summary` / `reply`，复用 `fill_form` 与 `reimbursement` 的字段校验规则，不另写识别引擎。
- `scripts/mailbridge.py`：定位已安装的 openmail 命令并管道 JSON，不读取、不打印授权配置或令牌；`sender_status()` 用 `accounts:prepareSend` 区分桥接可用与发件邮箱就绪，并保留 openmail 错误码（含 `configuration_required`）。
- `send-mail`（`reimbursement.py` 子命令）+ openmail `reimbursement:send`（`scripts/openmail/agent.mjs`）：默认的「文字确认发信」路径（只要有 openmail 且 `mail_available: true` 就统一走这条，不弹桌面窗口；只有用户明确要求在 Mail 窗口审核时才用 `--payload` + `draft:send`）。agent 先跑 `mail` 预览，用文字把发件人/收件人/主题/金额/附件发给用户，用户回「发送」后调用 `send-mail --app <ID> --version <版本>`；它复用桌面 Mail 已登录的邮箱与底层发信接口（不弹桌面审核窗口、不需要重输密码），成功后自动记录 `delivery --method email status=sent`，并内置 `already-sent`（同版本防重发）、`version-changed`（版本变化拒绝发旧版）、`recipient-required` 保护。桌面 App 需保持运行且 Mail 已登录邮箱；`--payload | openmail` 弹窗流程仅作为用户明确要求在 Mail 窗口审核时的备选保留。
- `scripts/openmail/agent.mjs`（仓库 `scripts/openmail/agent.mjs`）：新增 `reimbursement:collect` 动作，一次 Mail 批准内完成列邮件、取详情和下载附件，附件类型与内容由调用方按不可信数据处理；`q` 主题关键字在桥接客户端按主题过滤并游标翻页，不依赖服务端 IMAP 中文搜索。`accounts:prepareSend` 在无可用邮箱账户时返回 `configuration_required`，否则返回 `choose_sender` 与 `accounts` 列表。
- `scripts/openmail/preview.js`：Mail 审核卡片在单账号时直接显示发件人（无下拉），多账号时保留下拉并默认选中预填账号。
- `SKILL.md`：给桌面与 Web agent 的对话流程与红线（含无 openmail 环境的手动交付与手动回复分支）。

## 环境依赖

- Python 3.10+，已安装 `openpyxl`（沿用现有报销技能依赖）。
- v-harness 桌面版包含 openmail / CitrusMail（邮箱入口在侧栏 New Session 下方），并已在 Mail 中添加报销人和财务人的邮箱账号。
- 本地识别需要 V-Lens；云端识别需要模型能读图/PDF；铁路票解析可选 `pdfdetach`，PDF 文本层可选 `pdftotext`。
- V-Office 交付沿用现有 `skills/voffice` 技能。

## 绑定角色与默认配置

配置保存在 `$DSH_HOME/reimbursement.json`（默认 `~/.dsh/reimbursement.json`），示例见 `assets/reimbursement.config.example.json`。可以在对话里用命令绑定一次，之后默认沿用：

```bash
python3 skills/reimbursement/scripts/reimbursement.py config \
  --mail-to finance@example.com \
  --mail-account me@example.com \
  --mail-subject-template '费用报销单-{applicant}-{date}' \
  --mail-body-template $'{applicant} 的《费用报销单》请查收。\n部门：{department}\n类别：{category}\n明细：{rows} 笔，合计 ¥{total}\n单据编号：{app}\n版本：v{version}\n附件：报销单及原始发票（共 {materials} 份）' \
  --finance-account finance@example.com \
  --finance-folder INBOX \
  --finance-subject 费用报销单 \
  --finance-limit 10
```

- `mailTo` / `mailCc` / `mailAccount`：报销人发邮件时的默认收件人、抄送和发件账号；`--to` / `--cc` / `--account` 可临时覆盖。
- `mailSubjectTemplate` / `mailBodyTemplate`：主题与正文模板，支持 `{applicant}` `{department}` `{category}` `{rows}` `{total}` `{app}` `{version}` `{materials}` `{date}` `{date_compact}`；未配置时必须用 `--subject` / `--body` 传入，代码里不写死公司主题规则。
- `financeAccount` / `financeFolder` / `financeSubject` / `financeLimit`：财务读取账号、文件夹、主题关键字和单次上限；未配置时 `collect` 会报 `config-required`，不会静默扫描。
- 密码/客户端授权码只在 Mail 界面里输入，脚本和对话都不保存。

## 运行一次完整演示

1. 报销人上传发票或在对话里发起报销，按现有流程 `init` → `add` → `update` → `fill` 生成 xlsx。`fill` 输出 `version`、`previous_version`、`sent_before`、`resend_required`；旧版本导出会被标记 `superseded`。
2. 用户只说“生成/上传 V-Office/本地交付”时，不进入邮件流程，只记录本地或 V-Office 交付（`delivery --method local|voffice`）。
3. 用户明确说“发给财务”后：
   - 运行 `reimbursement.py mail --app <ID>` 得到不含 base64 的确认摘要（含 `mail_available`、`mail_bridge_available`、`sender_ready`），在对话里展示发件账号、收件人/抄送、主题、正文、附件清单、金额合计和异常提示。`mail_available` 为 `true` 要求桥接存在且 `accounts:prepareSend` 探测发件邮箱就绪（若配置了 `mailAccount`/`--account`，还需在账户列表中）。
   - `mail_available: true`（桥接已接入且发件邮箱就绪）：用户确认后执行 `reimbursement.py mail --app <ID> --to <邮箱> --payload | <openmail 命令>` 生成草稿，再调用 openmail `draft:send`；Mail 审核卡片显示报销单表格与发票原件预览，用户在 Mail 里选发件账号并点击发送；根据结果调用 `delivery --app <ID> --method email --target <收件人> --status sent|cancelled|failed --version <版本号>`。
   - `mail_available: false`（Web / IM 未接入 openmail，或桌面 `mail_bridge_available: true` 但 `sender_ready: false` 即邮箱账户未配置完成/发件账号不在账户列表）：脚本已把报销单和原始发票打成 ZIP 写到 `manual_package.zip_path`；agent 不执行 `--payload` 管道。桥接可用但未就绪时提示用户去 Mail 配置账户后重新预览，或直接交付 ZIP 给用户自行发邮件；手动交付用 `delivery --app <ID> --method local --target <manual_package.zip_path>` 记录，不记 `method=email` 已发送。
   - 修改已通过 Mail 发送的单后重新 `fill`，新版本不会自动重发；再次 `mail` 必须用 `--to` 明确指定收件人，否则报 `recipient-required`。手动交付记录为 `local`，不触发 `recipient-required`。
4. 财务侧：
   - `finance.py collect`：一次 Mail 批准批量读取财务邮箱的报销邮件与附件（主题关键字由桥接客户端按主题过滤，`finance.py` 入库前再核对一次主题，避免服务端中文搜索失效导致漏单或混入无关邮件），保存到 `reimbursements/finance/inbox/<key>/attachments/`；只保存 xlsx 与图片/PDF，其他类型跳过并提示；正文含诱导指令/链接时只产生警告，不执行。无 openmail 环境直接返回退出码 2 与 `code: "openmail-unavailable"`（在配置校验之前，不会先要求绑定邮箱账号）；邮箱未配置完成时透传 `code: "configuration_required"`（退出码 2），不会包装成通用 `mail-failed`。
   - `finance.py inspect --message <key>`：解析报销单，返回表头/明细和发票识别提示。
   - `finance.py verify --message <key> --fields '<json 数组>'`（或 `--invoices-file`）：校验字段、重复票、金额与票单一致，生成 `reimbursements/finance/out/财务汇总.xlsx`，状态变为 `待核对`。
   - `finance.py mark --message <key> --status 已入账|已退回|待核对 [--note ...]`，`finance.py list` 查看状态与历史；`finance.py summary` 重新生成汇总表。本地已收集数据的 `list`/`inspect`/`verify`/`mark`/`summary` 不依赖 openmail，Web 端可正常使用。
   - 可选回复：`finance.py reply --message <key> --body '...'` 预览含 `mail_available`；为 `true` 时用 `--payload | <openmail 命令>` 生成回复草稿并在 Mail 批准，为 `false` 时直接把收件人/主题/正文交给用户用财务邮箱手动回复（`--payload` 在无 openmail 时返回 `openmail-unavailable`）。

## 测试与验收覆盖

在 v-harness 源码仓库根目录执行（`scripts/openmail-smoke.test.mjs` 只随源码仓库提供，安装后的 skill 目录不包含它；CitrusMail `runtime` 未构建时用 `--test-name-pattern` 跳过依赖 runtime 的用例）：

```bash
python3 -m unittest discover -s skills/reimbursement/tests -v
node --test --test-name-pattern="reimbursement:collect|generated mail skill|accounts:prepareSend|reimbursement skill localizes" scripts/openmail-smoke.test.mjs
```

`tests/test_mail_finance.py` 覆盖：生成 xlsx 不调用邮件读取/写入接口；改科目/换票/删行生成新版本并作废旧版本；对话确认摘要（含桥接可用但发件邮箱未就绪时的区分提示与 ZIP 兜底） → openmail 草稿 → 发送 → 交付记录；未要求发邮件时无任何草稿/发送调用；财务批量收单、校验、汇总、重复票拦截与状态追溯；邮件正文注入指令只当数据并提示且跳过危险附件；缺类别/科目给出候选询问；改版后不自动重发且必须显式指定收件人；无 openmail 时 `mail` 落盘手动 ZIP 并阻止 `--payload` 管道、`local` 交付不占用已发邮件版本；无 openmail 时财务 `collect` 在配置校验前返回 `openmail-unavailable`、`reply` 走手动文案且本地已收集数据仍可查看；`collect` 透传 `configuration_required` 并本地过滤非主题匹配邮件。测试用本地假 openmail 命令验证请求协议与日志，不依赖真实邮箱账号。

## 未确定项与限制

- CitrusMail 的 `messages` 列表/详情响应字段没有在真实账号上联调；`agent.mjs` 与 `finance.py` 对 `messages/items/data`、`id/messageId/uid`、`attachments`/`attachmentCount` 做了容错解析，首次接入真实邮箱时需要核对返回字段。
- 财务汇总表列名按需求固定生成；没有公司特定入账模板或科目映射，若需要对接财务系统应新增模板/导出配置。
- 财务校验的发票字段由模型识别后传入（与现有报销 `add` 同一规则），脚本只做字段自洽、重复票和票单一致性校验，不做独立 OCR。
- 邮件正文只做关键词级注入/链接提示，不是内容安全审核系统；附件类型白名单为 `.xlsx`、`.pdf`、常见图片，其他类型一律跳过。
- openmail 单次附件上限 16 MiB，批量收集总预算 32 MiB；报销邮件 ZIP 上限 16 MiB（解压 40 MiB、256 个条目）。超限会返回明确错误而不是截断。
- 财务 `reply` 只生成草稿请求，不自动记录回复投递；发送仍走 openmail `draft:send` 的 Mail 批准。
- 收件人支持配置默认收件人/抄送、对话中显式地址与多选；联系人搜索/历史最近联系人补全未在 v1 接入（openmail 查联系人需要额外的 Mail 批准，当前约定发件账号和最终确认都在 Mail 审核卡片里完成）。
- openmail 邮箱服务只随 v-harness Desktop 提供，Web / IM 默认不接入。报销 `mail` 与财务 `reply` 预览会返回 `mail_available`；为 `false` 时自动走手动兜底（`mail` 落盘 `manual_package.zip_path` 供用户下载自寄，`reply` 输出文案供用户手动回复），`--payload` 管道与财务 `collect` 返回 `openmail-unavailable` 而不是通用失败。
- 模板布局沿用现有内置模板结构（工作表、表头/明细单元格由 `fill_form` 定义），用户上传模板需保持同结构。
