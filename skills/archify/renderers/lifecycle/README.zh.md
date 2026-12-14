# 生命周期渲染器

[English](README.md) | 中文

把 `diagram_type: "lifecycle"` 的 JSON 文件渲染为标准 Archify HTML 模板。

```bash
node archify/renderers/lifecycle/render-lifecycle.mjs input.lifecycle.json output.html
```

渲染器使用内置的独立校验器对照 `archify/schemas/lifecycle.schema.json` 校验输入。无需安装依赖。省略 `output.html` 时，渲染器使用 JSON 文件中必填的 `meta.output` 值。

## 输入

```json
{
  "schema_version": 3,
  "diagram_type": "lifecycle",
  "meta": { "title": "Deployment Release Lifecycle", "output": "deployment-release.html" },
  "mainPath": ["queued", "building", "verifying", "ready", "live"],
  "states": [],
  "transitions": [],
  "cards": []
}
```

完整示例位于 `archify/examples/deployment-release.lifecycle.json`。

- `mainPath` 是从初始状态出发的正常路径。每对相邻状态都需要一个转换；首个这样的转换绘制为主行。
- `states[]` 只承载语义：`id`、`type`、`label`，可选的 `sublabel`、`tag`、`step`、`icon`、`brand` 与 `sources`。
- `transitions[]` 承载 `from`、`to`，可选的 `id`、`label`、`note` 与 `variant`。没有路由或标签位置控制。

## 布局

几何完全由结构决定：

| 元素 | 放置 |
|---------|-----------|
| 主路径 | 一行从左到右。每个间隙容纳其转换标签。首个状态获得 UML 初始标记。 |
| 循环与跳过 | 两个非相邻主路径状态之间的转换（或回到更早状态、或自转换）是行上方的弧线。较短的弧嵌套在较长的弧内；端口排序使外层竖线绝不穿过内层弧。 |
| 其它状态 | 按距主路径的距离逐行排列。状态从其上一行所连接的状态下方开始；重叠状态并排放置。 |
| 行之间 | 正交路径穿过共享间隙。水平段使用独立轨道，选择以最小化交叉；接近竖直的路径拉直或加宽为可读的折线。 |
| 共享出口 | 一个目标若从至少两个主路径阶段收到完全相同的标签、note 与 variant 分组，则共享出口：连续阶段获得虚线复合框（如 UML 超状态）；非连续阶段共享带连接点的总线。其它出口保持独立连接器与各自标签。如果同一目标有多个符合条件的分组，所有出口保持独立。 |
| 同一较低行 | 相邻状态左右相连，并行转换绕共享边扇出（每对状态最多五个）。密集的并行标签与 note 会增加其轨道间距与该较低行的高度以保持清晰；其它配对在行下循环。 |
| 标签 | 主路径箭头上方、弧与循环段上，否则放在较低状态旁。每个标签都要避开其它路径、状态与标签；若无法避开，则增大较低行与路径间距并重复布局，最多五轮。主路径间隙在最小行宽超过文本可读预算前停止增长；间隙仍容纳其转换文本。 |

每条路径都带交叉光晕，因此不可避免的交叉（例如两个重叠循环）仍可读。线是带圆角的正交线。请把不同的 note 保留在原转换上。不要为了凑共享出口而删除或复制 note。布局重试后仍会执行最终宽度与标签净空检查。

## 图例与状态标记

状态颜色跟随 `states[].type`：active 与 start 为青色，waiting 为琥珀色，decision 为紫色，success 为绿色，failure 为玫红，neutral 与 external 为石板灰。首个主路径状态带初始标记；没有出边转换的状态获得双边框作为终止状态。默认图例从已渲染状态推导种类，总是列出初始标记，并在存在终止状态时增加不可交互的 `final` 项。支持的 `meta.legend.entries` 键按稳定顺序为 `start`、`active`、`waiting`、`decision`、`success`、`failure`、`neutral` 与 `external`。

状态装饰共享一条顶部轨道：左侧是类型符号与 `step`，右上角是品牌图标。只有读者应当注意的状态才获得默认符号：`waiting`（沙漏）、`decision`（菱形）、`success`（对勾）、`failure`（叉号）与 `external`；`start`、`active` 与 `neutral` 没有符号，除非 `icon` 指定，但作为终止状态时会获得停止符号，使每个结局都有标记。状态宽度从 140px 增长到 220px，以首选字号（标签 12px、副标签 9px、tag 8px）容纳文本，之后才缩小文字。

## 校验

schema 违规以非零状态退出，并给出带路径前缀的消息。渲染器还会拒绝重复状态 id、未知或重复的 `mainPath` 状态、缺少转换的 `mainPath` 步骤、未知转换端点、无法容纳在最宽状态中的状态文本、在桌面上宽于最小文字允许宽度的画布（`lifecycle/too-wide`）、经间距轮次后仍无法放置的标签（`lifecycle/label-unplaced`），以及相邻两个状态之间超过五个并行转换（`lifecycle/crowded-side-transitions`）。每个失败都是带支持修复建议的类型化诊断。

最终产物检查应用共享组合门禁（正交段、交叉、走廊、标签净空与路径节奏）。共享出口总线的路径声明 `data-composition-junction`；它们只可共享该水平总线、来自同一源端口的相同首个刻度，以及在同状态结束时合并落入该状态的垂直段。内部垂直段仍受走廊检查约束。

## 设计规则

- 把主路径当作故事：最多约六个阶段。
- 把中断、等待与退出放在主路径之外；由渲染器放置它们。
- 多个阶段共享的出口只给一个标签，例如“取消”。
- 可恢复的失败需要真实的返回转换。
- 完成用 `success`，失败出口用 `failure`，暂停用 `waiting`，质量门禁用 `decision`。
