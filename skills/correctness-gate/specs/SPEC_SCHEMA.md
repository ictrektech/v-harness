# 规范包 schema（v0.1）

一个规范包 = 一个目录 = 一个单位，内含若干 `<场景>.yaml`。同一场景整段替换默认包，不做字段合并。

```yaml
spec: <单位名>-<场景>        # 唯一标识
version: 1.0.0              # 每次用户确认后递增
source: built-in | uploaded # built-in=内置默认，uploaded=用户上传编译
scenes:
  <场景>:                    # gongwen / report / ...
    label: 场景中文名
    applies_to:              # 触发条件（文件类型/任务描述关键词）
      - "*.docx"
    rules:
      - id: <前缀>-<序号>     # 如 GW-FMT-001 / RP-DAT-002，核对单引用它
        severity: P1 | P2    # P1 不通过=阻断；P2=提示
        category: format | content | reconciliation | terms
        check: 人类可读的核对要求
        assertion: 可执行表达式（可选，reconciliation 类建议提供；由 checker/assertion_check.py 执行）
        evidence: 该条规则出自哪份上传材料哪一节（uploaded 包必填）
    terms:
      required: []            # 必用词/固定提法（原样使用，不换近义词）
      forbidden: []           # 禁用词
    placeholders:             # 占位与口径约定
      marker: 【待补：说明】
      date_note: 成文日期按签发日填写，年月按当前、日留空
```

约束：
- `assertion` 必须是 `checker/assertion_check.py` 能解析的可执行表达式（不能写说明文字）：单元格 `E33`/`Sheet1!E33`/`'汇总表'!E33`，区域 `D2:D31`，函数 `sum/min/max/abs/round`，运算 `+ - * / // % **`，比较 `== != < <= > >=`（浮点相等按 1e-9 容差）；如 `sum(D2:D31) == E33`、`C5 == C4 + C3`；
- uploaded 包每条 `rules[].evidence` 必填，用户确认时逐条可追溯；
- 红线（事实溯源/涉密/占位）不进规范包——它们在 SKILL.md 里，不可覆盖。
