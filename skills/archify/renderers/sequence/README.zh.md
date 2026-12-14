# 时序图渲染器

[English](README.md) | 中文

把 `diagram_type: "sequence"` 的 JSON 文件渲染为标准 Archify HTML 模板。

```bash
node archify/renderers/sequence/render-sequence.mjs input.sequence.json output.html
```

渲染器使用内置的独立校验器对照 `archify/schemas/sequence.schema.json` 校验输入。无需安装依赖。

省略 `output.html` 时，渲染器使用 JSON 文件中必填的 `meta.output` 值。

## 输入

时序 JSON 文件必须设置：

```json
{
  "schema_version": 1,
  "diagram_type": "sequence",
  "meta": {
    "title": "Cache Miss Request Sequence",
    "output": "cache-miss-request.html",
    "viewBox": [920, 760]
  },
  "participants": [],
  "segments": [],
  "messages": [],
  "activations": [],
  "cards": []
}
```

时间线随 viewBox 高度缩放：更高的 `meta.viewBox` 换来更多消息空间，更矮时缩小可读带而不是裁切。完整示例位于 `archify/examples/cache-miss-request.sequence.json`。

schema 位于：

```text
archify/schemas/sequence.schema.json
```

## 图例

默认视觉图例从 `messages[].variant` 推导种类（省略 `variant` 表示 `default`）。支持的 `meta.legend.entries` 键按稳定顺序为 `emphasis`、`return`、`security`、`dashed` 与 `default`。这些是视觉消息键，不是 Semantic Lens 控制；标签/可见性覆盖不会创建边事实。

图例位于所有时间线内容之下：最后一条消息及其 note、激活条与分段框，并留 12px 间隙。没有 `meta.viewBox` 时画布高度容纳该内容（没有固定 760px 下限），并在较晚消息需要更多空间时增长。作者指定的 `viewBox` 太矮时，`showcase` 会失败并给出应设置的确切高度，而 `standard` 会隐藏隐式图例而不是把它画在内容上。生命线止于图例上方。消息标签使用其线的颜色；灰色默认线与返回线保持弱化文字颜色。

## 布局预算

| 常量 | 值 |
|----------|-------|
| viewBox | 自动高度容纳内容 + 图例（最小 327px 可读带）；较晚内容需要更多空间时增高；自动宽度对 2–3 个短标签参与方收拢到 560–800px（4 个以上默认 920；长标签仍会变宽）。schema 最小 `[480, 480]` |
| 参与方框 | `spread`（默认）：相对 viewBox 的宽度从 86px 到 190px；`fixed`：宽 86px；两者高 60px，位于 y 72 |
| 参与方列 | `fixed`：中心在 x = 62 + index×108；`spread`：列分布在可用 viewBox 宽度上，卡片沟槽至少 16px |
| 参与方数量 | 最后一个框必须在 width − 40 或之前结束；放不下的布局按失败关闭 |
| 生命线 | 从 y 142 到 height − 65（绘制到图例上方）；带高必须 ≥120px |
| 消息 `y` 范围 | `[160, height − 83]` |
| 消息间距 | 共享水平空间的消息之间垂直距离 ≥28px |
| 箭头跨度 | 两个参与方之间水平距离 ≥60px |
| 消息 note | 箭头下方 7px 上下文文字，正常阅读缩放可见（Map 隐藏它而不改变时间线几何），在一个相邻生命线间隙内按 11px 行距换行（消息跨越最宽的那个间隙；相差 0.5px 内的间隙视为相等并解析到最左侧，note 一直从那里开始），避开激活条；很长的连续文本在 `/ . - ? & = # _` 后断行，否则任意字符断行，因此每个导出都保留完整 note。在 `showcase` 中，note 到达后续消息会以 `sequence/note-overlap` 失败并给出该消息需要的 `y`，note 超过画布内容上限会以 `sequence/note-canvas-limit` 失败并给出需要的 `meta.viewBox[1]`，分段标签经四次上移仍覆盖消息标签、路径或 note 会以 `sequence/segment-label-overlap` 失败；每个诊断都指出源路径，并在存在时提供已验证的 `supportedFixes` 编辑 |
| 分段 | y 像素范围，`to > from`，位于 `[72, 生命线底部 + 20]` 内 |
| 图例 | 最后一行基线位于 height − 54；额外行向上换行并保持在时间线内容下方 12px |

`segments[].from/to` 与 `activations[].from/to` 是 y 像素坐标，不是参与方 id；激活还要求 `to > from`。

### 列适配

时序图默认 `meta.column_fit: "spread"`，无论是否提供 `meta.viewBox`。显式 `"fixed"` 保留历史上的 86px 框与 108px 列距。要保留历史固定坐标，请显式设置 `meta.column_fit: "fixed"`。当较宽的 viewBox 会在右侧留下空白，或有意义的参与方标签放不进固定 86px 框时，使用 `"spread"`。Spread 从 viewBox 推导框宽与列距，同时保留参与方顺序、生命线与消息语义。参与方卡片保留至少 16px 沟槽。能容纳这些卡片的窄画布可以把左边距从 62px 降到 40px；普通画布保持 62px，右边距保持 40px。太窄而无法容纳这些边距与沟槽的框会失败，而不是放大作者指定的 viewBox。

产物检查器从已渲染的参与方、路径与文本报告 `composition.sequenceColumnSpace`。固定布局中右侧大片未使用区域会在 `finalize` 产生 `inspect-sequence-width` 建议；这是建议，不是新的警告或失败。见[时序宽度审查](../../references/delivery-contract.md#sequence-width-review)，了解有界的编写修复与显式 fixed 保留规则。

## 设计规则

- 消息目前要求 `from` 与 `to` 为不同参与方。虽然 schema-v1 接受相同 ID，但本渲染器不绘制自调用循环，并以 `sequence/self-message-unsupported` 拒绝，指明消息路径与参与方。增加列距无法修复自消息。请把内部步骤的措辞、归属与顺序保留在真实交互上的 note 或显式有序的卡片中。不要仅仅为了通过校验而虚构另一个参与方或更改目标。这些编写选择需要语义审查，不宣称为自动修复。
- 把参与方放在顶部，按读者应遵循的故事排序。
- 时间向下流动。
- 主请求路径用 `emphasis`。
- 认证、同意、权限与策略调用用 `security`。
- 安静的响应消息用 `return`。
- 异步追踪、事件、日志与非阻塞工作用 `dashed`。
- 把分段当作浅色背景引导；保持分段标签简短，并让每个框边缘距离每条消息箭头至少 4px。关闭阶段前检查完整换行后的 note 以及其箭头。`validate` 与 `check` 在 `composition.sequenceNoteBorders` 中报告交叉作为审查证据，但不阻止完成。提供的 `supportedFixes` 编辑只延伸指定的底边；没有单一编辑可行时，同时调整阶段边界与消息间距，保留完整 note 与消息顺序。
- 保持标签简洁，但在为了塞进固定框而缩短有意义的参与方标签之前，先尝试 `meta.column_fit: "spread"`。

schema 违规以非零状态退出，消息带路径前缀并标注元素的 id 或标签。渲染器在能检测到布局问题时也会失败，包括缺少参与方、参与方 ID 重复、参与方标签宽于其框、未知消息端点、消息位于可读时间线之外、水平重叠的消息之间垂直间距过紧、非法分段或激活范围，或参与方超出 viewBox。共享 Clean Flow 契约把参与方标题视为语义框，同时明确允许消息跨越中间生命线、激活条与分段框。文本宽度估算感知 CJK：全角字形计为两个单位。

把 `meta.quality_profile` 设为 `showcase` 以获得精修交付。无关的规范消息 X 形交叉随后会以 `composition/proper-crossing` 失败；默认 `standard` 把它们保留为产物回执警告。消息仍可跨越中间生命线。共线走廊不在规范 X 规则之内，但单独的门禁会在无关消息重叠至少 8px 时于 `standard` 警告、于 `showcase` 失败。共享语义端点、点接触与更短的重叠仍然有效。Showcase 还拒绝任何低于 8px 的路径段与任何低于 16px 的内部转折段；普通的 8–15px 端点短桩仍然有效。
