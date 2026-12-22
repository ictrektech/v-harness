---
name: correctness-gate
description: 交付正确性门禁。报表、公文、数据材料等高风险输出交付前强制执行：事实与数字只来自用户素材、逐数对账机检、按客户上传规范核对，产出核对单（manifest），未通过即阻断交付。也用于把用户上传的制度文件/模板编译成本单位规范包。
whenToUse: 当任务是生成、改写、填充报表/公文/数据类交付物（docx/xlsx/md/pdf）时使用。用户要求"交付、出稿、导出、生成报告"等动作时必须先走本门禁。也用于把用户上传到设置里的规范文档编译成本单位规范包。
user-invocable: true
metadata:
  version: 0.1.0
  license: MIT
  spec_schema: specs/SPEC_SCHEMA.md
---

# correctness-gate（交付正确性门禁）

一条铁律：**交付物里所有事实和数字，只能来自用户素材，不许编。**
规范按单位替换：有客户规范包用客户的，没有落回内置默认。

## 路径约定（固定，不要 cd）

- 本 skill 根目录：`/opt/v-harness/skills/correctness-gate`
- 内置默认规范：`/opt/v-harness/skills/correctness-gate/specs/default/<场景>.yaml`
- 用户上传的规范文档：`$HOME/.dsh/correctness-gate/uploads/`（设置页「规范管理」上传，只读使用）
- 编译后的客户规范包：`$HOME/.dsh/correctness-gate/specs/<单位>/<场景>.yaml`（经用户确认后写入）
- 对话里 `@规范文档` 选中的文档以 `<spec-document>文件名</spec-document>` 出现在消息中，对应 `$HOME/.dsh/correctness-gate/uploads/<文件名>`。

## 一、六条红线（任何场景、任何客户规范都不可覆盖）

1. **事实只来自素材。** 数字、人名、职务、单位名、文号、日期、引语、政策依据、排名获奖，只能来自：用户输入、用户上传的文件、单位画像。规则文件里已有的条号可引用但不扩写。
2. **缺要素标占位，不编。** 文号、时间地点、金额、负责人等缺了文书不成立的要素写 `【待补：说明】`；正文禁止出现编造的数字、项目名、负责单位、领导讲话原文（哪怕措辞通用）。
3. **素材只有总数的不拆分。** 不自行估算分项、不构造占比、不补"全年XX次"式细节。
4. **涉密先于生成。** 材料带密级标识（秘密/机密/绝密★、内部资料等）即停止处理并告知用户；个人敏感信息（证件号、手机号、住址、真实姓名）脱敏为"张某""138****0000"。
5. **规则可溯源。** 每个格式/数字判断注明依据（国标条款号或客户规范条目 id）。
6. **辅助不代笔。** 事实和判断由用户负责；核对单是交付的一部分，不许省略。

## 二、交付前四步（不可跳过、不可合并）

### 第 1 步：事前防编造机检（fabrication_check.py）

生成或改写完成后**立即**运行，不等交付：

```bash
python3 /opt/v-harness/skills/correctness-gate/checker/fabrication_check.py <稿件.md|txt|docx> [--json]
```

- 退出码 0：无 P1 项；退出码 1：存在 P1 项，落笔阶段必须改掉；改不掉或无素材可改的 P1 项**阻断交付**；
- 退出码 2：输入无法读取；
- 结果记入核对单「防编造机检」行（P1/P2 计数以脚本输出为准，不手数）。P2 只提示，不阻断。

### 第 2 步：逐数对账（ledger_check.py）

```bash
python3 /opt/v-harness/skills/correctness-gate/checker/ledger_check.py <交付物> <素材1> [素材2 ...] --strict [--json]
```

- 退出码 0：交付物中每个数字/日期/文号/引语都能在素材中找到；
- 退出码 1：存在"产物有、素材没有"的事实，**阻断交付**，逐条向用户列出；
- `【待补：…】`/`【待核实：…】` 占位不计入对账，单独计入 `pending`；
- 核对单里的「对账 N 项 / 待补 M 项 / 存疑 K 项」**必须**取自脚本输出：文本模式首行或 `--json` 的 `counts.checked / counts.pending / counts.uncertain`，不许手动估算；
- 无 Python 环境时逐数人工比对，并在核对单写明"未运行机检"。

### 第 3 步：按规范核对

加载顺序（场景级整段替换，无字段合并）：

1. 确定场景（公文/报表/其他，见各 yaml 的 `scenes`）；
2. `$HOME/.dsh/correctness-gate/specs/<本单位>/<场景>.yaml` 存在 → 用它；
3. 不存在 → 落回 `/opt/v-harness/skills/correctness-gate/specs/default/<场景>.yaml`；
4. 都没有 → **fail loud**：明报"该场景无规范，请上传规范或确认使用默认"，不许静默跳过。

逐条执行 yaml 里 `scenes.<场景>.rules` 的 `check`，结果记入核对单。红线永远附加执行。

报表场景必须执行规范包里的 `assertion` 勾稽断言：

```bash
python3 /opt/v-harness/skills/correctness-gate/checker/assertion_check.py <工作簿.xlsx> <规范.yaml> --scene report [--json]
```

- 退出码 0：无阻断 P1；退出码 1：存在不通过或求值失败（缺单元格/非数值）的 P1 断言，**阻断交付**；退出码 2：输入/规范错误（文件或场景不存在、`assertion` 语法错误/不是可执行表达式），须修正规范包或命令后重跑，**同样阻断交付**；
- 只能执行规范包 `assertion` 字段里的表达式，不能把 `check` 文本或人工判断当机检；
- 内置默认包 `specs/default/report.yaml` 的 assertion 只是示例版式（E33、C5、F2:F6）；工作簿版式不同时，按实际单元格改写进本单位规范包并经用户确认后再跑，不要直接拿示例断言下结论。

### 第 4 步：出核对单（manifest）

交付物后附 `【核对单】`，每条一行：

```
【核对单】
- 防编造机检 FAB：通过（P1 0 项 / P2 N 项）｜或：不通过——P1 2 项（阻断）
- 数字对账：机检通过（对账 N 项 / 待补 M 项 / 存疑 K 项）
- 规范 GW-FMT-001 标题格式：通过（依据：specs/<单位>/gongwen.yaml）
- 规范 RP-DAT-001 合计勾稽：不通过——左值=1180，右值=1250（阻断）
- 本次使用规范包：<单位> v1.2（gongwen）/ default v0.1（report）
```

**阻断条件（任一条成立即阻断交付，只交核对单和具体原因）：**
- 防编造机检存在 P1 项（`p1_count > 0` 且未在落笔阶段消除）；
- 逐数对账 `--strict` 退出码 1（存在产物新增事实）；
- 规范包任一 P1 规则不通过（含 `assertion_check.py` 报不通过或无法执行）。

P2 项不阻断，但必须记入核对单。

## 三、规范包：上传 → 编译 → 确认 → 生效

用户在设置页上传规范文档后（仅支持 `.docx`、`.md`、`.txt`，单文件 ≤ 20 MB），在对话里触发本流程：

1. **读取上传**：列出 `$HOME/.dsh/correctness-gate/uploads/` 的文件（docx 用 python3 标准库 zipfile 读取文本，txt/md 直接读），逐份理解。
2. **编译**：按 `specs/SPEC_SCHEMA.md` 整理成 `<单位>/<场景>.yaml`，提炼：格式规则、必用/禁用词、固定提法、勾稽断言（报表）。每条规则必须带 `evidence`（出自哪份上传材料的哪一节/原文一句话）。
3. **确认**：把 yaml 全文给用户过目，用户明确确认后才能落盘生效。没确认的规范包不许参与核对。
4. **生效**：写入 `$HOME/.dsh/correctness-gate/specs/<单位>/<场景>.yaml`，同一场景覆盖默认。核对单里记录包名和版本。

用户说"删除/停用某单位规范"时，先给出将受影响的场景清单，确认后删除对应 yaml。

## 四、场景与机检

| 场景 | 机检 | 默认规范 |
|---|---|---|
| 公文 | ledger_check.py + fabrication_check.py | specs/default/gongwen.yaml |
| 报表 | ledger_check.py（数值对账）+ assertion_check.py（勾稽断言） | specs/default/report.yaml |

fabrication_check.py：事前词表机检（疑似发文字号、无出处精确数据、人名+职务+讲话行为、过度承诺词）。生成类任务**写完即跑**（第 1 步），P1 项在落笔阶段就改掉，不等交付；未消除的 P1 记入核对单第一行并阻断交付。

```bash
python3 /opt/v-harness/skills/correctness-gate/checker/fabrication_check.py <稿件.md|txt|docx> [--json]
```

## 五、本 skill 自身的边界

- 机检脚本只依赖 Python 3.x 标准库，内网离线可用。
- 机检是确定性的，但"规范怎么理解"靠本协议；协议与客户规范冲突时，红线优先，其余听客户的，并向用户说明。
- 核对单不是免责声明：它是交付物的一部分，缺核对单的交付视为未走门禁。
