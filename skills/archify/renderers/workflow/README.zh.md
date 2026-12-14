# Workflow 渲染器

[English](README.md) | 中文

把 `diagram_type: "workflow"` 的 JSON 文件渲染为标准 Archify HTML 模板。

```bash
node archify/renderers/workflow/render-workflow.mjs input.workflow.json output.html
```

渲染器使用内置的独立校验器对照 `archify/schemas/workflow.schema.json` 校验输入。无需安装依赖。

省略 `output.html` 时，渲染器使用 JSON 文件中必填的 `meta.output` 值。

渲染后运行产物检查器：

```bash
node archify/scripts/check-render-output.mjs output.html
```

它捕获最容易在浏览器中看到的最终 SVG 问题：非有限 SVG 值、意外的两点对角箭头，以及穿过图例的箭头。

## 输入

Workflow JSON 文件必须设置：

```json
{
  "schema_version": 2,
  "diagram_type": "workflow",
  "meta": {
    "title": "Agent Tool Call Workflow",
    "output": "agent-tool-call.html"
  },
  "lanes": [],
  "phases": [],
  "groups": [],
  "mainPath": [],
  "nodes": [],
  "edges": [],
  "cards": []
}
```

新 workflow 使用 `schema_version: 2`。其可读布局编译器把每个 `col` 视为 `0..5` 的逻辑秩，并从测量后的文档推导几何。`schema_version: 1` 仍是现有源的固定旧契约；合法 v1 输出逐字节保留，绝不静默重新解释为 v2。

常见 v2 情况请省略 `meta.viewBox`，让编译器使用内在测量边界。在 v1 中，省略的宽度保持固定 720，高度由泳道数量推导。完整示例位于 `archify/examples/agent-tool-call.workflow.json`；其 `schema_version` 选择适用的契约。

schema 位于：

```text
archify/schemas/workflow.schema.json
```

## 迁移与布局回执

把现有 v1 源迁移到单独的 v2 文件：

```bash
node archify/bin/archify.mjs migrate workflow old.json new.json --to-schema 2 --json
```

以其 schema-v2 输出作为新源再次运行该命令是幂等验证过程：目标字节与几何保持不变。

如果旧 v1 源仅因 `meta.output` 缺失或不再可移植而被阻止，请为单独的 v2 目标提供其替代值：

```bash
node archify/bin/archify.mjs migrate workflow old.json new.json --to-schema 2 --output reports/workflow.html --json
```

`--output` 自身必须是可移植 POSIX 相对 `.html` 路径。它只更新已验证的目标候选；源字节保持不变，所有非输出 schema 与编译器诊断仍会阻止迁移。

默认情况下该命令从不覆盖源。它把绝对 `via[*][0]`、`labelAt[0]` 与 `channelX` 值从旧坐标映射到求解后的秩空间，保留 y 坐标，除非报告的垂直约束需要作者输入；仅在无歧义的包含修复时为显式 viewBox 扩容，并只在 v2 编译与产物检查通过后写目标。有歧义的显式固定会失败且不产生目标。

迁移保留 `semanticChecks`，并对照完整作者拓扑校验这些要求。临时布局规划可能省略已路由的边，但作者使用迁移时不需要移除或放宽其契约。完整迁移后的文档仍须满足每项作者要求。

用以下命令检查稳定的面向作者的 v2 计划：

```bash
node archify/bin/archify.mjs validate workflow input.workflow.json --layout-json
```

回执报告选中的契约、测量后的 `viewBox` 与 `requiredViewBox`、求解列、节点、边、标签与因果诊断。它有意省略求解器迭代与候选分数。被较晚的布局、画布或文本检查拒绝的完整计划也会包含这些几何，并带 `ok: false`；校验仍以非零状态退出且不写 HTML。其 `viewBox` 是拒绝时尝试的框，而 `requiredViewBox` 是同一被拒绝计划的测量占位。标签使用其锚点坐标，而不是标签遮罩左上角。早期或不完整失败只保留契约与因果诊断。失败的几何是修复证据，不是接受；迁移失败报告也可能增加测量的画布证据，而不接受被拒绝的计划。

## 图例

默认图例从 `nodes[].type` 推导组件种类。支持的 `meta.legend.entries` 键按稳定顺序为 `frontend`、`backend`、`security`、`messagebus`、`database`、`cloud` 与 `external`。标签与可见性可通过共享图例契约覆盖；只有由已渲染节点支撑的种类获得 Semantic Legend 控制。

## 布局契约

### 固定 v1

| 常量 | 值 |
|----------|-------|
| viewBox | 默认 `[720, auto]` —— auto 高度 = 52 + lanes×104 + (lanes−1)×20 + 124 |
| 泳道框 | x 40，宽 640，高 104，间隙 20；首个泳道顶部位于 y 52 |
| 泳道标题条 | 每个泳道顶部 30px；节点框必须保持在其下方 |
| 列中心（`col` 0–5） | x = 88、220、300、430、500、625 |
| 阶段标题 | 可选 `phases[]` 渲染在首个泳道上方，跨越 `fromCol..toCol` |
| 泳道组 | 可选 `groups[]` 框出同一泳道内的并行工作或分支工作 |
| 异常泳道 | 为重试、拒绝、回退或失败路径设置 `lane.variant: "exception"` |
| 主路径检查 | 可选 `mainPath[]` 检查正常路径步骤有匹配边且不向后移动 |
| 默认节点 | 92×52（设置 `tag` 时高 68） |
| 节点间距 | 同一泳道内节点之间 ≥8px |
| 边长 | 直线段必须跨度 ≥28px |
| 图例行 | y = 泳道底部 + 44；viewBox 高度必须 ≥ 图例 y + 18 |

列中心间距为 132 / 80 / 130 / 70 / 125 px：列 1↔2（80px）与 3↔4（70px）无法在同一泳道中同时容纳默认宽度 92px 的节点。此类非法 v1 源会收到一个因果 `workflow/column-capacity` 诊断与经过验证的迁到 v2 的修复；v1 从不回退到自适应布局。

### 可读 v2

| 不变量 | 契约 |
|----------|----------|
| 逻辑列 | `col` 是 `0..5` 中的整数；像素中心是测量输出 |
| 相邻秩基线 | 文档专属约束前中心距离 120px |
| 同泳道节点净空 | 垂直节点区间重叠时 ≥8px |
| 朝向直连边 | 清晰间隙 ≥`max(28px, 测量标签遮罩宽 + 8px)` |
| 自动路径节奏 | 直线段 ≥28px；端点短桩 ≥8px；内部转折段 ≥16px |
| 隐式 viewBox | 内在内容边界加契约 padding |
| 显式 viewBox | 包含容量；过小输入报告精确 `requiredViewBox` 与贡献项 |
| 泳道测量 | 同列垂直堆叠（两个或更多不同 `yOffset` 值）会让隐式、未固定的 workflow 采用逐泳道测量。显式 `meta.viewBox`、`via`、`labelAt`、`channelX` 或 `channelY`，以及没有堆叠的 workflow，保留共享高度的 v2 几何以保持兼容。 |

未固定的 v2 草稿在重叠的同泳道节点之间预留 32px 供路径使用，省略的节点宽度可从 92px 增长到 200px 以容纳其文本。带显式 `meta.viewBox` 或绝对 `via`、`labelAt`、`channelX` 或 `channelY` 固定的文档在编译与迁移规划中都保留现有宽度默认值与 8px 秩净空约束。作者指定的宽度保持权威。

自动 showcase 画布对照桌面阅读下限检查副标签，而不把文本放大到超过其现有 8px 槽位。如果画布无法保持该槽位可读，`workflow/sublabel-readability` 报告所需字体与画布宽度。标准质量与显式画布保留先前文本适配行为以及现有组合/浏览器质量检查。

编译器只把约束应用于实际相关或重叠的同泳道节点，因此无关泳道中的宽节点不会扩展每个秩。旧中心在正确性约束之后只是软偏好，不是几何承诺。阶段与组框从求解后的秩带推导。自动路径规范化一次，最终的同一场景驱动校验与 SVG 序列化。长自动标签比较直接沟槽增长与合法通道，而不是加宽每个下游秩。测量的多行图例参与内在高度与显式 viewBox 容量。

Issue #250 的形状已经有无需作者泳道尺寸的 v2 表示。把三个阶段放在一个分组泳道中，省略 `meta.viewBox`，并把它们的偏移围绕零居中：

```json
{
  "schema_version": 2,
  "diagram_type": "workflow",
  "meta": { "title": "stack", "output": "stack.html" },
  "lanes": [{ "id": "cage", "label": "one cage" }],
  "groups": [{ "id": "g", "label": "cage", "lane": "cage", "fromCol": 1, "toCol": 3 }],
  "nodes": [
    { "id": "a", "lane": "cage", "col": 2, "type": "security", "label": "stageA", "yOffset": -90 },
    { "id": "b", "lane": "cage", "col": 2, "type": "security", "label": "stageB", "yOffset": 0 },
    { "id": "c", "lane": "cage", "col": 2, "type": "security", "label": "stageC", "yOffset": 90 }
  ],
  "edges": [
    { "from": "a", "to": "b", "fromSide": "bottom", "toSide": "top" },
    { "from": "b", "to": "c", "fromSide": "bottom", "toSide": "top" }
  ]
}
```

测量的泳道高度超过 104px 基线的隐式可读 v2 垂直堆叠声明 `data-reader-fit="width-first"`；任何否则会在全宽下溢出 1440×900 桌面页的隐式可读 v2 画布也一样。桌面 Viewer 使用可用阅读宽度与正常页面滚动来保持高阶段可读，沿用现有 1.5× 自动放大上限。这只改变显示尺寸：规范 SVG 几何与显式 `meta.viewBox` workflow 保留作者契约。嵌入、演示与打印保留现有适配模式。`visual-check` 仍检查可读性、水平包含与裁切；该声明不削弱节点或路径校验。

作者指定的 `via`、`labelAt`、`channelX` 与 `channelY` 在 v2 中是绝对硬固定；不可行的固定返回 `workflow/explicit-pin-conflict`，而不是被静默移动。`fromSide` 与 `toSide` 仍是方向约束。路径预设限制自动候选族，但本身不是绝对坐标固定。当任一端侧省略时，v2 编译器选择可行侧；作者指定的一侧把该端点限制到命名端口。不可行的预设返回 `workflow/route-preset-conflict`，并给出实际被拒绝的 `evidence.invariant`。对于节点净空，它还会指出节点、段、端点角色与所需净空。使用该障碍修改连接的放置或路径约束，然后重新校验；仅有最小段长不能建立清晰路径。`workflow/route-preset-conflict` 的具体替代方案通过在活动质量配置下重新规划完整 workflow 来检查。

## 设计规则

- 用泳道表示所有权或运行时边界。
- 用阶段标题表示高层故事节拍，例如 Intake、Plan、Execute 与 Report。
- 用组表示并行检查、分支处理或泳道内的有界工作；每个组至少包含一个节点。
- 对于堆叠在一个容器内的顺序阶段，使用一个 v2 泳道与一个组，把阶段放在同一列，并省略 `meta.viewBox`。`yOffset` 相对于泳道内容区域中心，因此三阶段堆叠用 `-90 / 0 / 90` 居中，而不是 `0 / 90 / 180`。由编译器拥有路径与画布时，编译器只扩展该泳道。
- 对人类等待、拒绝、重试、回退与失败泳道使用 `lane.variant: "exception"`，而不是把这些路径混入正常路径。
- 当图表有清晰正常路径时设置 `mainPath`；渲染器校验连续 id 有匹配边并从左向右移动。
- 用泳道 ID 与 `0..5` 中的 `col` 索引放置节点，而不是原生 SVG 坐标。
- 保留语义边标签。可读 v2 分配测量的标签净空；当标签放不下时，修复报告的容量或路径约束，而不是删除含义。
- 为决策、审批、协议、异步追踪、返回路径以及任何未由端点完全暗示的关系含义添加标签。
- 优先使用路径预设——`drop`（在泳道间弯折；`bias` 0–1 选择位置）、`outside-right`、`return-left`、`bottom-channel` 与 `up-channel`——而不是原生 `via` 点。`straight` 与默认 `auto` 覆盖其余情况。
- 保持 workflow 示例紧凑，以便在窄聊天/浏览器预览中渲染良好。

### 可选语义检查

布局校验无法从标签或卡片推断领域真相。当源证据确立了根、终节点、强制直接关系或强制有向可达性时，把这些事实编码进 `semanticChecks`：

```json
"semanticChecks": {
  "allowedRoots": ["request", "resource_catalog"],
  "allowedTerminals": ["reply", "audit_log"],
  "requiredEdges": [
    { "from": "dispatch", "to": "dispatch_ledger" }
  ],
  "requiredPaths": [
    { "from": "event_ledger", "to": "runtime_host" }
  ]
}
```

当 `allowedRoots` 或 `allowedTerminals` 存在时，它分别是对零入边或零出边节点的完整允许列表。`requiredEdges` 要求一个精确的作者方向；`requiredPaths` 允许中间节点但遵循作者边方向。这些检查在布局前运行，不改变 SVG 或回执字节，也不得仅为了解决路径或组合诊断而被削弱。省略领域事实未知的字段。

Schema 违规以非零状态退出，消息带路径前缀并标注元素 id 或标签。渲染器在能检测到布局问题时也会失败，包括节点重叠、节点位于其泳道之外、非法阶段/组列范围、空组、损坏的 `mainPath` 步骤、未知边目标、标签与节点或其它标签碰撞、标签宽于其节点、图例位于 viewBox 之外，或短到无法清晰阅读的直线箭头。共享 Clean Flow Gate 还会拒绝以 2px 净空穿过无关节点的边；泳道、阶段与组是有意的直通容器。文本宽度估算感知 CJK：全角字形计为两个单位。

诊断是因果的：秩容量失败会抑制衍生的短边、端点方向与标签重叠发现。`supportedFixes[]` 可包含由编译器修复搜索检查的具体编辑，或共享组合检查提供的一般修复指导。一般指导不是经过验证的编辑。任何编辑后，重新运行完整 `finalize` 命令。当标签存在并非导致失败不变量的原因时，诊断绝不建议移除语义标签。

把 `meta.quality_profile` 设为 `showcase` 以获得精修交付。无关的规范 X 形交叉随后以 `composition/proper-crossing` 失败；默认 `standard` 把它们保留为产物回执警告。共线泳道走廊不在规范 X 规则之内，但单独的门禁会在无关边重叠至少 8px 时于 `standard` 警告、于 `showcase` 失败。V1 保留其作者的共享端点契约。V2 还检查共享端点，包括显式控制的路径：长或混合样式的干段、逆流、规范内部 X 交叉与重叠的独立箭头都不豁免。固定会被保留而不是静默修复；未解决的 v2 走廊/箭头碰撞在 `standard` 警告、在 `showcase` 失败。

V2 仅当两条关系共享实际源或目标端口、有效 variant、描边宽度与角色时，才允许同方向共享终节点短桩最多 24 SVG 单位。非终节点重叠绝不是这样的短桩；前向共线途经点不会把长干段拆成被允许的片段。兼容的短合并可以共享其终节点箭头。自动路径考虑独立端口，在被争用节点保留绝对路径，并偏好清晰路径而非更短但含糊的路径。拥挤的自动走廊可以使用有界局部调整，而不移动节点或改变显式坐标。

SVG 携带 `data-layout-contract="readable-v2"` 与每条边的角色，使产物检查对实际可见路径几何应用相同分类，而不是陈旧的组合点元数据。这些内部输出属性不增加作者 schema 字段。其它图表类型保留其现有规则。V2 规范交叉诊断在编译器/布局 JSON 回执与最终 HTML 检查中都保留关系 ID、交点与支持的修复；`standard` 报告警告，`showcase` 拒绝该交叉。两种分析都合并前向共线途经点而不重写作者路径；真实弯折与反转保持端点接触，而不是被合并为 X。较旧的逐边 `data-composition-routing="workflow-v2-auto"` 标记保留与没有根布局契约的初轮导出 HTML 以及较旧产物检查器兼容。仅带标记的产物保留其较窄的自动配对交叉/逆流策略；根 `readable-v2` 契约在存在时具有权威性，也会检查显式路径。不要在没有退役该导出格式前把仅标记路径当作死代码移除。Showcase 还拒绝任何低于 8px 的路径段与任何低于 16px 的内部转折段；普通的 8–15px 端点短桩对于固定泳道间隙仍然有效。
