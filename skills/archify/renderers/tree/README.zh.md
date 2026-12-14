# 层级与树渲染器

[English](README.md) | 中文

把 `diagram_type: "tree"` 的 JSON 文件渲染为标准 Archify HTML 模板。

```bash
node archify/renderers/tree/render-tree.mjs input.tree.json output.html
```

渲染器使用内置的独立校验器对照 `archify/schemas/tree.schema.json` 校验输入。省略 `output.html` 时使用 `meta.output`，否则回退为 `tree.html`。`--layout-json` 打印放置后的节点与连线，而不写 HTML。

## 输入

```json
{
  "schema_version": 1,
  "diagram_type": "tree",
  "meta": { "title": "Payment platform capabilities" },
  "nodes": [
    { "id": "platform", "label": "Payment platform" },
    { "id": "orders", "label": "Orders", "parent": "platform" }
  ]
}
```

节点包含 `id`、`label`，以及可选的 `parent`、`sublabel`、`collapsed` 与 `sources`。子节点按声明顺序读取。连线仅表示包含关系；第一版没有跨分支关系。

## 结构检查

层级严格等于作者声明的内容；不会附加或推断任何结构。

| 代码 | 拒绝的输入 |
| --- | --- |
| `tree/missing-parent` | `parent` 指向未声明的节点 |
| `tree/root-count` | 没有或存在多个无 `parent` 的节点 |
| `tree/cycle` | 父链形成环；环下所有节点都不可达，因此此诊断覆盖它们 |
| `tree/duplicate-id` | id 重复声明 |

## 布局

同一代共享一个波段：`layout.direction: "down"`（默认）时为一行，`"right"` 时为一列。在另一轴上每个子树占据连续区间，因此宽度与深度不等的分支绝不重叠。父节点居中于其首末子节点之间（若中间子节点与中点相差几个像素则精确对齐，避免主干折弯；连线绘制也会在取整后对齐相差 2px 内的主干）；向右时节点在其列内左对齐。

向下时，三个或更多连续叶子兄弟会作为一个缩进列表堆叠在父节点下，共享一个宽度并沿主干连接，而不是在行内扇出。这让真实层级（例如仓库目录）在一屏尺度下可读；更短的连续叶子与所有分支保持行布局。叶子是安静的卡片；根与分支带色调。

节点在 `layout.nodeW`（140）与 `layout.nodeMaxW`（向下 220、向右 200）之间按标签定宽。标签与副标签在词之间换行（CJK 可在任意字符换行），并在保持相同行数的最窄宽度换行，因此长标签变成均衡的盒子；单个词在拆分前可把节点加宽到 `nodeMaxW` 的 1.5 倍，因此不会截断。`gapX`/`gapY` 设置兄弟与代际间距。

自动画布声明 `data-reader-fit="intrinsic-height"` 与 7.5px 的阅读器文字下限，因此很深的向右树会滚动而不是缩小。

## 展开与折叠

每个有子节点的节点在其出边侧获得一个切换按钮，是节点之后的独立可聚焦按钮，带 `aria-expanded` 和说明隐藏了多少后代的本地化标签。Viewer 模块 `viewer/tree-branches.js` 拥有状态：

- 折叠只隐藏后代及其连线。位置按完整树计算一次，因此可见内容不会移动，读者保持当前位置。折叠节点显示堆叠卡片与隐藏数量。
- 键盘：切换按钮上按 Enter/Space；ArrowLeft 折叠、ArrowRight 展开当前聚焦分支节点。焦点保持在所用控件上。
- 只要有分支折叠，左上角就出现**全部展开**，并恢复作者声明的层级。
- 通过 Finder、节点大纲、引导视图或分享链接选择隐藏节点时，会先展开其祖先。
- `collapsed: true` 只设置 Viewer 的初始状态。SVG 始终包含完整树。

导出范围是显式的：无论屏幕上折叠了什么，每个 SVG/PNG/JPEG/WebP 导出都包含完整树。导出清理会从副本中移除折叠状态，并保持实时视图不变。

## 测试规模

`examples/archify-repository.tree.json`（31 个节点、深度 4、不均衡、四个堆叠列表）约 0.2 秒渲染完成并通过 showcase 门禁；切换在几毫秒内更新 DOM。
