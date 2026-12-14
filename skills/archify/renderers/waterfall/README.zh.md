# 执行瀑布图渲染器

[English](README.md) | 中文

把 `diagram_type: "waterfall"` 的 JSON 文件渲染为标准 Archify HTML 模板。

```bash
node archify/renderers/waterfall/render-waterfall.mjs input.waterfall.json output.html
```

`--layout-json` 打印坐标轴、比例、刻度以及每行的时间与条形几何，而不是 HTML。

## 输入

```json
{
  "schema_version": 1,
  "diagram_type": "waterfall",
  "meta": { "title": "Checkout request", "evidence": "illustrative", "unit": "ms" },
  "spans": [
    { "id": "request", "name": "POST /checkout", "start": 0, "end": 1200 },
    { "id": "auth", "name": "Authenticate caller", "start": 0, "duration": 100, "parent": "request" }
  ]
}
```

span 声明 `start` 以及 `end` 或 `duration` 之一（两者同时存在时必须一致），单位为 `meta.unit`（`us`、`ms` 或 `s`，默认 `ms`），从共享的追踪原点起算。`parent`、`status`（`ok`、`error`、`cancelled`、`incomplete`）、`service`、`detail` 与 `sources` 均为可选。`meta.evidence`（`measured` / `illustrative`）为必填，并绘制为徽标。

| 代码 | 拒绝的输入 |
| --- | --- |
| `waterfall/invalid-timing` | 结束早于开始、结束与时长不一致，或非 `incomplete` 的 span 既无结束也无时长（负值在 schema 校验失败） |
| `waterfall/missing-parent` | `parent` 指向未声明的 span |
| `waterfall/cycle` | 父链接形成环 |
| `waterfall/duplicate-id` | id 重复声明 |

没有结束的 `incomplete` span 会按虚线体、开放边缘绘制到追踪中最后记录的瞬间，并标注 `incomplete, ≥ X`——这是下界，绝不是实测时长。允许多个根 span。

## 布局

行采用深度优先：每个 span 后跟按开始时间排序的子 span，并在名称列以树形引导线缩进，因此嵌套从左侧阅读、时间从条形阅读。一条线性比例把追踪从最早开始映射到最晚结束，铺满 `layout.width`（默认 760 px）；刻度使用 1/2/2.5/5 步长。不同行上重叠的条形代表并发工作。

有子节点的 span 绘制为覆盖其时间范围的带色描边括号；自身执行工作的 span 是实心条，因此绘制区分包含式摘要与叶子工作。颜色表达 `service`：每个服务按首次出现顺序获得自己的调色板色系（没有 service 的 span 继承父级；无归属 span 为中性色），名称列有一个圆点，出现多个服务时显示图例项。共有五种服务颜色；超过五个服务后循环使用，共享颜色的服务共用一个图例项（`gateway · inventory`），因此图例键绝不会把颜色绑定到它并不拥有的单一服务。红色保留给 `status: "error"`。

每个条形在其结束位置之后紧接精确时长；画布在轴后为最宽标签预留空间，因此短操作仍带标注。标题展示墙钟总时长与范围。语义护照显示精确起止、时长与占比，形式为“N% of T wall-clock”；父级时长是包含式的，从不加到子级上。不绘制关键路径或等待时间：输入没有支持它们的依赖模型。

## 测试规模

`examples/example-rebuild.waterfall.json` 是实测追踪：一次本地运行中的 25 个 span，在三个并发 worker 间渲染并检查八个内置示例（从子进程启动到退出，使用 `performance.now()` 偏移）。它约 0.2 秒渲染完成并通过 showcase 门禁。
