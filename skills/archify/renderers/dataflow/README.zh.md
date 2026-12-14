# 数据流渲染器

[English](README.md) | 中文

把 `diagram_type: "dataflow"` 的 JSON 文件渲染为标准 Archify HTML 模板。

```bash
node archify/renderers/dataflow/render-dataflow.mjs input.dataflow.json output.html
```

渲染器使用内置的独立校验器对照 `archify/schemas/dataflow.schema.json` 校验输入。无需安装依赖。

省略 `output.html` 时，渲染器使用 JSON 文件中必填的 `meta.output` 值。

## 输入

数据流 JSON 文件必须设置：

```json
{
  "schema_version": 1,
  "diagram_type": "dataflow",
  "meta": {
    "title": "Product Analytics Data Flow",
    "output": "product-analytics-dataflow.html",
    "viewBox": [940, 720]
  },
  "stages": [],
  "nodes": [],
  "flows": [],
  "cards": []
}
```

完整示例位于 `archify/examples/product-analytics.dataflow.json`。

schema 位于：

```text
archify/schemas/dataflow.schema.json
```

## 图例

默认视觉图例从 `flows[].variant` 推导种类（省略 `variant` 表示 `default`），并仅在存在数据库节点时添加 `database`。支持的 `meta.legend.entries` 键按稳定顺序为 `emphasis`、`security`、`dashed`、`database` 与 `default`。流变体保持纯视觉，因为 Archify 在本切片中没有编译后的边种类事实。存在 `database` 项则不同：它来自精确的 `nodes[].type: "database"` 事实，因此发布正常的语义图例计数、无障碍名称与键盘交互。在没有数据库节点时强制显示 `database` 保持纯视觉。

## 布局预算

| 常量 | 值 |
|----------|-------|
| viewBox | 省略宽度时容纳所有阶段框与节点（含作者指定宽度），右内边距 24px、最小 480px（五个默认宽度阶段需要 1068）；高度默认 720，在完全自动的 showcase 中容纳内容；schema 最小 `[360, 360]` |
| 阶段（2–5） | 中心在 x = 100 + stage×215；阶段带宽 168，标题位于 y 46 |
| 行顶部（`row` 0–4） | y = 128、242、356、470、584（加 `yOffset`） |
| 默认节点 | 112×58 |
| 节点区域 | x 在 `[24, width − 24]` 内；y 在 `[104, height − 74 − node height]` 内 |
| 节点间距 | 任意两个节点之间 ≥10px（跨阶段与行检查） |
| 流长度 | 端点之间 ≥34px |
| 图例行 | y = height − 36 |

流的路径预设：`straight`、`vertical-channel`、`bottom-channel`、`top-channel`、显式 `via` 点，或默认 `auto`（中点折线）。

作者指定的 `meta.viewBox` 具有权威性。省略时，画布宽度在 `standard` 与 `showcase` 中都容纳阶段框与节点，包括显式节点宽度。增大宽度无法修复左边缘溢出。

Showcase 的节点尺寸、排版、自动高度、端口桥与标签放置仅在省略 `meta.viewBox` 以及所有节点 `width` 时生效。作者指定画布或节点宽度会保留既有布局行为，`standard` 也一样。有效质量配置为 `process.env.ARCHIFY_QUALITY_PROFILE || meta.quality_profile`；公共 CLI 的 `--quality standard|showcase` 设置环境变量覆盖。

完全自动的 showcase 中，节点宽度可以在其阶段与画布预算内增长，以使辅助文本在桌面投影下可读。高度跟随实际节点边界、路由点与渲染后的标签板，在内容下方留 24px，再加 74px 的阶段/图例预留。行与作者指定的路径保持权威；未激活的通道控制不放大画布。

拥挤的入向箭头可以在默认节点所在行的剩余空间内把节点垂直扩展，最高 104px。其行中心与文本组保持在原位，因此清晰的同行输出保持直线。16px 角沟槽与 10px 节点间隙始终保留。显式节点高度或 `yOffset`，或关联的路径、侧边或标签固定，会保留原框。空间限制仍可能让非常密集的输入拥挤；不会移除任何关系或标签。

对于在路径轴两侧朝向的自动端口，若相距不足 16px，当直线路径畅通时，未共享端点可以与 spread 端点对齐。这保留共享槽位、16px 角沟槽、已占用端口以及作者指定的路径/标签控制。两端都是 spread 或直线路径被阻挡时，保留现有的垂直桥。当避障路由反转分支的初始行进方向时，共享侧可以按稳定后路径的首个转折重新排序现有槽位。这在放置标签前最多尝试 16 组全自动的 2–8 端口组。只有某条路径变直且没有成员增加长度或弯折、增加交叉、折返，或失去节点、边界或走廊净空时，该组才被接受。显式侧边、路径与标签控制保留其槽位。

路径与标签稳定后，有界轮次可以重试此对齐，同时保持其它所有路径与标签不变。它最多检查 16 个标签放置；直线路径必须保留端口间距与清晰、附近的标签位置。网格修复在替换有效桥之前也保留路径节奏下限。未固定的标签保持在自身路径 36px 遮罩净空内。如果因为外来路径占据附近槽位而使标签仍在节点内，有界联合修复可以移动该路径并重新放置标签。它最多检查 16 个标签槽与 16 个路径候选，不增加弯折或交叉。未解决的放置保留其碰撞诊断。显式 `labelAt`、`labelDx`、`labelDy` 与 `labelSegment` 保持权威，包括零偏移。现有有效标签被保留。

如果完整自动标签在路由后仍碰撞，其文本可以在水平段旁换成两行。字号、措辞、分类与所有路径保持不变。标签板保持在该段的跨度内，并距离每条路径至少 4px，而不是移到附近节点上方。此最后容量修复对每个受阻标签最多尝试八个词边界拆分与 64 个位置。如果两行都放不下，保留原诊断。

## 设计规则

- 用阶段表示数据生命周期边界：source、ingest、process、store、consume。
- 按阶段索引与行索引放置节点；常见情况下不要手工放置原生 SVG。
- 用流标签命名数据资产，而不是传输原语：`clickstream`、`identity map`、`normalized facts`、`feature vectors`。
- 用 `classification` 表达简短敏感度或治理上下文：`PII touch`、`non-PII`、`approved only`、`batch`、`read-only`。
- PII、策略、同意、访问控制或受限连接用 `security`。
- 主数据路径用 `emphasis`，异步或批处理派生用 `dashed`。
- 标签要短到能放进窄预览。

schema 违规以非零状态退出，消息带路径前缀并标注元素 id 或标签。渲染器在能检测到布局问题时也会失败，包括缺少阶段、节点 ID 重复、节点位于可读图表区域之外（`dataflow/node-above-area` / `dataflow/node-below-area`；below-area 诊断只在提高后的页面仍符合目标视口时提供 `meta.viewBox[1]` 增量，并指出可行的高度范围——页面包含是建模轴，而投影文本可读性由交付检查单独报告（`viewer/projected-text-readability`））、节点重叠、标签与节点或其它标签碰撞、标签宽于其节点、未知流端点、缺少流标签、短到不可读的流、流穿过无关节点（2px Clean Flow 净空），或阶段超出 viewBox。阶段框是有意的直通容器。文本宽度估算感知 CJK：全角字形计为两个单位。

把 `meta.quality_profile` 设为 `showcase` 以获得精修交付。未解决的规范 X 形交叉以 `composition/proper-crossing` 失败；默认 `standard` 把它们保留为产物回执警告。在没有作者指定画布或节点宽度的自动 showcase 布局中，渲染器比较清晰绕行与明显分离的交叉。它偏好短而清晰的路径，但可以保留带不透明光晕的较短自动交叉，而不是很长的外围绕行。比较交叉前，有界路径搜索会尝试修复进入无关节点或共享模糊走廊的自动路径。它们保留节点净空与走廊分离；失败的搜索仍保留阻挡诊断。两条交叉路径都需要匹配的光晕；产物检查验证其几何并报告 `resolvedCrossovers` 供视觉审查。提供的 `via`、非 auto 的 `route` 与通道坐标保留其几何与交叉诊断。共线阶段走廊不在规范 X 规则之内，但单独的门禁会在无关流重叠至少 8px 时于 `standard` 警告、于 `showcase` 失败。共享语义端点、点接触与更短的重叠仍然有效。Showcase 还拒绝任何低于 8px 的路径段与任何低于 16px 的内部转折段；普通的 8–15px 端点短桩仍然有效。
