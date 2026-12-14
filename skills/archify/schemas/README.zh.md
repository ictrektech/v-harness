# Archify JSON IR Schema

[English](README.md) | 中文

每个类型化渲染器都消费一个 JSON 中间表示（IR），在任何布局工作开始前先对照本文件夹中的某个 schema 校验。

## 文件

| Schema | 管辖 | 结构数组 |
|--------|---------|-------------------|
| `workflow.schema.json` | `diagram_type: "workflow"` | `lanes`、`phases`、`groups`、`mainPath`、`nodes`、`edges` |
| `sequence.schema.json` | `diagram_type: "sequence"` | `participants`、`segments`、`messages`、`activations` |
| `dataflow.schema.json` | `diagram_type: "dataflow"` | `stages`、`nodes`、`flows` |
| `lifecycle.schema.json` | `diagram_type: "lifecycle"` | `mainPath`、`states`、`transitions` |
| `architecture.schema.json` | `diagram_type: "architecture"` | `components`、`boundaries`、`connections` |
| `erd.schema.json` | `diagram_type: "erd"` | `entities`、`relationships` |
| `tree.schema.json` | `diagram_type: "tree"` | `nodes`（每个带一个 `parent`） |
| `class.schema.json` | `diagram_type: "class"` | `types`、`relationships` |
| `timeline.schema.json` | `diagram_type: "timeline"` | `events`（`lanes` 可选） |
| `waterfall.schema.json` | `diagram_type: "waterfall"` | `spans`（每个带可选 `parent`） |
| `common.schema.json` | 仅共享 `$defs`（无顶层文档） | — |

每个图表 schema 都要求 `schema_version`、`diagram_type`、`meta`（含 `title` 与持久可移植的 `output`）及其结构数组——除了 `segments`、`activations`、ERD 与 class 的 `relationships` 以及 `cards` 是可选的——并在每一层设置 `additionalProperties: false`，因此未知字段会被拒绝而不是静默忽略。

每个 `meta` 对象还接受 `animation: "trace"`，在生成的 HTML 中选择启用 SVG/CSS 动效。省略它或设为 `"none"` 得到默认静态输出。它还接受 `locale`，即任何格式良好的语言标签（schema pattern `^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$`）。该字段选择固定的 Viewer UI、渲染器拥有的默认图例与无障碍文案、文档标题后缀以及 `<html lang>` 值；它不翻译作者字符串。`locales/manifest.json` 中登记的内置目录（`en`、`zh-CN`、`zh-TW`、`es`、`ko`、`ar`）按标签大小写不敏感选择；区域与书写系统变体是不同的标签。任何其它标签需要匹配的 `translations` 对象（见下文），否则渲染器回退到英文并公开说明。省略 `locale` 保留历史行为并解析为英文。格式非法的语言标签会让 schema 校验失败，而不是被猜测或静默改写。

`meta.translations` 是可选的数据形式逐键覆盖：一个对象，把规范消息键（`locales/en.json`）映射到翻译字符串，其 `{placeholder}` token 与英文源匹配。每条消息按以下顺序解析：合法 `translations` 值 → 该 `locale` 的内置目录 → 英文。无法识别的键或占位符不匹配绝不替换优先级的合法消息，也不会令渲染失败；`validate`/`render`/`deliver` 会向 stderr 报告被拒绝的条目与最终解析覆盖率。`visual_preset` 接受 `classic`（稳定默认）、`signal-flow`（发光的动态优先呈现）、`blueprint`（高对比工程审查）或 `editorial`（温暖的出版风格设计审查与文档）。预设只改变查看器样式；不改变语义 ID 或几何。时序 `meta` 还接受 `column_fit`。无论是否提供 `meta.viewBox`，默认都是 `spread`。显式 `fixed` 保留历史 108px 列距与 86px 参与方框。`spread` 从 viewBox 推导列距与框宽，参与方卡片之间至少 16px 沟槽，从而把宽画布转化为列距与标签空间，而不是右侧空白。两种方式下泳道顺序、ID 与消息语义都不变。

`meta.views` 已退役。schema 仍接受旧的引导视图形状以便现有文件继续校验，但渲染器忽略它；不要编写它。

### 图例呈现契约

每个 `meta` 对象都接受相同的可选图例形状，而不改变该渲染器已选择的 schema 版本：

```json
"legend": {
  "mode": "auto",
  "entries": {
    "security": { "label": "restricted data", "visible": true }
  }
}
```

`mode` 为 `auto`（默认）、`all` 或 `hidden`。`auto` 只包含类型化 IR 中出现的种类；`all` 包含渲染器的完整稳定目录；`hidden` 移除完整图例并优先于条目覆盖。省略显式 `viewBox` 的架构文档从与最终 SVG 布局相同的已测量解析图例占位自动定 viewBox 尺寸。在所有渲染器中，省略 `meta.legend` 的旧文档使用兼容安全的隐式 `auto`：如果解析后的图例无法放入显式作者 viewBox 而不重叠，Archify 会省略完整图例，而不是把先前合法的 schema-v1 文档变成硬失败。一旦作者添加 `meta.legend`（包括显式 `mode: "auto"`），布局就是有意为之，放不下的标签或带会以带路径前缀的诊断失败。条目可设置非空有界的 `label`、布尔 `visible`，或两者兼有。`visible: false` 移除已解析条目，`visible: true` 把受支持但未使用的种类强制加入视觉图例。未知种类与属性会让严格校验失败。

支持的键由渲染器拥有：

| 渲染器 | `meta.legend.entries` 键 |
|---|---|
| Architecture | `frontend`、`backend`、`database`、`cloud`、`security`、`messagebus`、`external` |
| Workflow | `frontend`、`backend`、`security`、`messagebus`、`database`、`cloud`、`external` |
| Sequence | `emphasis`、`return`、`security`、`dashed`、`default` |
| Dataflow | `emphasis`、`security`、`dashed`、`database`、`default` |
| Lifecycle | `start`、`active`、`waiting`、`decision`、`success`、`failure`、`neutral`、`external` |
| ERD | `pk`、`fk`、`uk`、`one`、`many`、`optional` |
| Class | `dependency`、`association`、`inheritance`、`realization`、`composition`、`aggregation` |

标签仅为呈现：它们不重命名稳定种类，不改变节点/关系，也不创建 Semantic Lens 边事实。时序消息与数据流流变体条目是视觉键。由精确编译节点事实支撑的组件/状态条目获得交互式 Semantic Legend 桥；这包括存在真实 `nodes[].type: "database"` 事实时的 Dataflow `database`。

每个关系集合（`connections`、`edges`、`messages`、`flows` 与 `transitions`）都接受可选的作者控制 `id`，使用共享 ID 模式。渲染器单独保留其源顺序运行时键，而作者 ID 启用稳定的 `#relation=<id>` 查看器链接，可在数组重排后存活。无 ID 文档仍然合法，其关系固定保留在当前页面局部。

每个语义节点集合（`components`、`nodes`、`participants` 与 `states`）还接受一个可选 `brand`：要么是 `archify brands --json` 返回的规范字符串，要么是 `archify brands capture <url> --json` 返回的摘要固定 `{ "url", "sha256" }` 对象。已知 ID 与已知品牌域使用内置矢量目录。未知 URL 必须在编写前通过该显式命令抓取；渲染与校验从不执行未固定摘要的网络抓取。不安全、不可用、已变化或不受支持的内容会以品牌诊断按失败关闭处理。省略 `brand` 保留先前输出。

## schema_version 策略

Workflow 支持 schema 版本 1 与 2。版本 1 仍是固定布局兼容契约；版本 2 选择可读 workflow 编译器，并可通过 `archify migrate workflow ... --to-schema 2` 显式生成。Lifecycle 只接受版本 3，即自动主路径布局（见[生命周期渲染器](../renderers/lifecycle/README.zh.md)）。其它三个图表 schema 保持 `schema_version` 固定为 `1`；它们没有 schema 版本迁移命令。对于这五种图表类型中的任何一种，请在源中修复缺失或不可移植的旧 `meta.output` 并运行 `validate`。专门针对 workflow v1 到 v2 迁移时，`migrate workflow` 也接受 `--output reports/diagram.html`，把该可移植值写入单独的 v2 目标而不改变旧源。

Workflow 还接受可选 `semanticChecks`。`allowedRoots` 与 `allowedTerminals` 封闭有意设计的图源与汇集合；`requiredEdges` 要求精确的作者关系；`requiredPaths` 要求有向可达性，同时允许中间节点。编译器在布局前评估这些事实并返回类型化 `workflow/*` 诊断。该字段是增量且几何中性的：省略它保留现有 workflow 行为，包含已满足的契约不改变 SVG 或布局回执字节。

今天通过校验的文件在其声明的版本内必须在整个 2.x 发布线上继续通过校验与渲染。明确审查过的可移植输出加固是唯一例外：省略 `meta.output` 的旧 v1 文档必须添加可移植 POSIX 相对 `.html` 路径（例如 `reports/diagram.html`）；普通的显式 CLI 输出参数不能替代这个持久作者值。仅 workflow 的 v1 到 v2 迁移命令可以改为显式接收该值 `--output reports/diagram.html`；它只把该值写入其单独的已校验目标。增量的查看器、无障碍与呈现改进可以增强生成的 HTML，但不得重新解释作者 IR，也不得把先前合法的无 profile v1 文件变成新的硬布局失败。破坏性 IR 变更需要新版本；增量、向后兼容的字段不需要。

## 共享定义（common.schema.json）

五个图表 schema 引用 `common.schema.json#/$defs/...`：

- `id` —— 元素标识符，模式 `^[a-zA-Z][a-zA-Z0-9_-]*$`
- `point` —— 数字的 `[x, y]` 对（用于 `via` 与 `labelAt`）
- `componentType` —— `frontend`、`backend`、`database`、`cloud`、`security`、`messagebus`、`external`
- `locale` —— 格式良好的渲染器语言标签（内置目录列在 `locales/manifest.json`；任何其它标签需要匹配的 `translations` 对象）
- `translations` —— 规范消息键 → 翻译字符串，覆盖在 `locale` 的内置目录之上，再回退英文
- `portableOutputPath` —— `meta.output` 使用的可移植 POSIX 相对 `.html` 路径；见[交付契约](../references/delivery-contract.md#output-path-contracts)中的两个输出路径边界
- `brandMark` —— 一个可选内置品牌 ID 或显式 HTTP(S) 站点 URL
- `variant` —— `default`、`emphasis`、`security`、`dashed`（时序消息在本地以 `return` 扩展此列表）
- `legendMode` 与 `legendEntry` —— 各渲染器拥有的键映射使用的共享严格模式与标签/可见性覆盖形状
- `guidedViews` —— 已退役的 `meta.views` 形状，仍被接受并忽略
- `cards` —— 渲染在 SVG 下方的摘要卡片块

Lifecycle 状态 `type` 是模式专属的（`start`/`active`/`waiting`/...），保留在 `lifecycle.schema.json` 中。

JSON Schema 定义是可移植契约在结构上可表达的前置检查。随附的生成校验器包装与 CLI 还额外强制基于字节的组件限制与完整运行时路径契约；需要相同跨平台接受边界的消费者应使用该包装。

## 运行时校验

开发时，`scripts/generate-validators.mjs` 使用 ajv 的 draft 2020-12 独立生成器，以 `strict: true` 与 `allErrors: true` 编译全部五个 schema。生成的 `renderers/shared/generated-validators.mjs` 被提交并随 skill 发布，因此运行时校验没有 npm 或网络依赖。`renderers/shared/validator.mjs` 在渲染器自身布局检查之前应用匹配的独立校验器。共享加载器随后检查 JSON Schema 在这里无法清晰表达的跨集合事实：重复视图 ID、重复聚焦 ID、不存在于图表语义集合中的聚焦 ID，以及模式关系集合内重复的作者关系 ID。

全部五种模式都支持可选的、锁定版本的仓库证据。`meta.repository` 命名仓库 URL 与完整 commit SHA，带可选 `provider`（`github`、`gitee` 或 `gitlab`）与 `link_mode`（`web` 或 `local-only`；见编写契约）；节点可携带一到三个 `sources`，含仓库相对 POSIX 路径、可选行范围与可选标签。Sources 编写在模式自身的节点集合上——Architecture `components`、Workflow 与 Data Flow `nodes`、Sequence `participants`、Lifecycle `states`——校验后的载荷按节点 id 索引。形状经 schema 检查，然后渲染器要求 `--repo-root`：本地 Git origin 必须匹配，且 Git 必须证明该 commit、blob 与请求的行。验证后的证据嵌入在规范 SVG 之外，供语义护照与节点查找使用；普通文档与视觉导出不带仓库证据。

## 视觉质量与工程真相

`meta.quality_profile` 与 `meta.engineering_profile` 回答不同的问题。`quality_profile` 在全部五种模式中可用，控制 Archify 判定组合的严格程度。`engineering_profile` 是可选且仅 Architecture 的语义契约；省略它保留普通 v1 行为。

第一个工程 profile 是 `deployment-ownership`。仅在用户希望失败关闭的部署审查且源事实已知时启用。它要求每个非外部组件在 `tag` 中命名所有者，并恰好属于一个 `region`；文档必须同时包含 `region` 与 `security-group` 边界；每个 `database` 必须在某个 `security-group` 内；每个安全组必须包含来自同一共享区域的成员；每条改变区域或安全组成员关系的连接必须在 `label` 中命名真实跨越机制。

Profile 只校验作者 IR。它不发现基础设施、不推断所有者，也不证明图表与实时环境一致。如果某个事实未知，请不设置 profile 或去获取该事实，而不是凭空捏造。

`npm test` 以检查模式运行生成器，并在已提交校验器偏离 schema 时失败。

## 错误格式

Schema 违规以非零状态退出。每个 ajv 错误单独一行报告，先是实例路径——标注最近的包含元素的 `id` 或 `label`——后跟消息与参数：

```text
workflow schema validation failed:
  /nodes/3 (id/label: "router") must NOT have additional properties {"additionalProperty":"colour"}
```

Schema 捕获形状错误（类型、枚举、范围、未知字段）；重叠与标签碰撞等几何问题由渲染器负责。
