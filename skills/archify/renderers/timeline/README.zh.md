# 事件时间线渲染器

[English](README.md) | 中文

把 `diagram_type: "timeline"` 的 JSON 文件渲染为标准 Archify HTML 模板。

```bash
node archify/renderers/timeline/render-timeline.mjs input.timeline.json output.html
```

`--layout-json` 打印轴段、断点、刻度、泳道以及放置后的事件（含毫秒时间戳与 x 坐标），而不是 HTML。

## 输入

```json
{
  "schema_version": 1,
  "diagram_type": "timeline",
  "meta": { "title": "Payment failure incident", "evidence": "illustrative", "timezone": "Asia/Shanghai" },
  "lanes": [{ "id": "release", "label": "Release" }],
  "events": [{ "id": "deploy", "at": "2026-10-01T10:00:00+08:00", "title": "Deploy v2.4", "lane": "release" }]
}
```

- `at` 是带显式 `Z` 或 `±HH:MM` 偏移的 ISO 8601（见 schema）。不存在的日期会以 `timeline/invalid-timestamp` 失败。
- `meta.timezone` 是 IANA 时区（默认 `UTC`），用于每个刻度和标签；刻度落在该时区的墙钟上，因此 `+05:30` 时区按其自身小时打刻度。未知时区会以 `timeline/invalid-timezone` 失败。
- 跨时区偏移变化时，日刻度保持当地午夜，小时刻度使用真实的当地时刻。重复小时的两个出现都保留；跳过的小时或日期不会补造刻度。事件时间戳与按比例分配的实际耗时间距保持不变，因此相邻日刻度之间可以是 23 或 25 小时。现有标签过滤仍会隐藏放不下的文字。
- 夏令时和时区调整不会把刻度固定在时间段起点的 UTC 偏移上：日刻度保持当地午夜，小时刻度仅对应真实存在的当地时刻。回拨产生的两个相同墙钟时刻都保留；跳过的小时或整天不补造刻度。事件时间与轴上的实际时间距离不变，因此相邻日刻度之间可以是 23 或 25 小时；空间不足的刻度文字仍按原有规则隐藏。
- `meta.evidence`（`observed` 或 `illustrative`）为必填，并以徽标绘制在画布左上角。
- 使用 `lanes` 时，每个事件必须指向已声明的泳道（否则 `timeline/unknown-lane`）。`detail` 显示在语义护照中；`kind`（`change`、`alert`、`action`、`recovery`）决定卡片颜色并增加图例项。

## 坐标轴

事件按时间排序（同一时间保持作者顺序）。x 与时间线性对应，全图共用一套比例；每条泳道共享同一坐标轴，因此同一时刻在每条泳道中有相同的 x，无论各时间戳以什么偏移书写。

`layout.breaks: "auto"`（默认）会压缩长于不同时间戳中位间隔的 8 倍且超过总跨度 10% 的静默期（在保留比例时间空间的前提下，最多压缩最长的八段）。断点是固定宽度的斜线带，轴上带锯齿并标注省略的时长（`≈ 1 d 11 h`）；坐标轴说明会指出压缩了多少段，每个断点携带 `data-break-ms` 与无障碍标签。每段内部比例是同一常数，因此段内距离保持精确。`layout.breaks: "none"` 绘制单一比例轴。`layout.width`（默认 960）是坐标轴宽度。

## 卡片

每个事件是其泳道线上的一个圆点，外加一张带精确时间与标题的卡片。卡片以其时刻为中心，位于泳道线两侧，并从线向外逐行堆叠：每张卡片选择让它最靠近泳道线且不碰到更早卡片的一侧（平局放下方），因此同时或相近的事件会堆叠而不是重叠，密集事件向两侧展开。引线绘制在所有卡片之后，所有圆点位于同一共享光晕层，因此相隔数秒的事件会合并成一个带描边的胶囊。卡片是安静的表面，按类型带色调强调。标题在词之间换行。多日轴上，刻度只在日期变化时显示日期。

## 测试规模

`examples/archify-dev-activity.timeline.json` 是观测数据（来自本仓库 `origin/dev` 的 20 个标签与合并时间戳，包括相隔 19 秒的事件、一个 `+05:30` 提交者偏移以及五段被压缩的静默期）。它约 0.3 秒渲染完成并通过 showcase 门禁。
