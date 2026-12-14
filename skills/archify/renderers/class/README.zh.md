# 类与接口渲染器

[English](README.md) | 中文

把 `diagram_type: "class"` 的 JSON 文件渲染为标准 Archify HTML 模板。

```bash
node archify/renderers/class/render-class.mjs input.class.json output.html
```

渲染器使用内置的独立校验器对照 `archify/schemas/class.schema.json` 校验输入。无需安装依赖。省略 `output.html` 时使用 `meta.output`，否则回退为当前工作目录下的 `class.html`。`--layout-json` 打印放置后的类型与路径，而不写 HTML。

## 输入

```json
{
  "schema_version": 1,
  "diagram_type": "class",
  "meta": { "title": "Payment module types" },
  "types": [],
  "relationships": [],
  "cards": []
}
```

类型在 `label` 中携带名称、`kind`、一个 `row`/`col` 网格单元（或绝对 `pos`），以及可选的 `sublabel`、`attributes`、`methods` 与 `sources`。作者选择解释所需的成员；类型可以不显示任何成员。

| `kind` | 标题 | 色系 |
| --- | --- | --- |
| `class` | 仅名称 | 后端 |
| `abstract` | `«abstract»`，名称斜体 | 后端 |
| `interface` | `«interface»` | 前端 |
| `enum` | `«enumeration»`；`attributes` 为常量 | 消息总线 |
| `record` | `«record»` | 数据库 |

属性为 `{ name, type?, visibility?, static? }`，绘制为 `+ name: Type`。方法为 `{ name, parameters?, returns?, visibility?, static?, abstract? }`，绘制为 `+ name(parameters): Returns`。可见性使用 UML 符号：`+` 公有、`#` 受保护、`~` 包内、`-` 私有；静态成员带下划线，抽象方法为斜体。接口属性描述属性契约（例如 TypeScript 的 `interface Person { name: string }`）；它们不暗示存储实现状态。接口也可以声明静态常量。

## 关系

每条关系按 `from` -> `to` 读取，`kind` 决定完整记号，因此实现绝不可能看起来像调用箭头：

| `kind` | 含义 | 线型 | 标记 |
| --- | --- | --- | --- |
| `dependency` | `from` 使用 `to` | 虚线 | 指向 `to` 的开放箭头 |
| `association` | `from` 持有对 `to` 的引用 | 实线 | 指向 `to` 的开放箭头 |
| `inheritance` | `from` 继承 `to` | 实线 | 指向 `to` 的空心三角 |
| `realization` | `from` 实现接口 `to` | 虚线 | 指向 `to` 的空心三角 |
| `composition` | `from` 拥有 `to` 及其生命周期 | 实线 | 位于 `from` 的实心菱形 |
| `aggregation` | `from` 聚合 `to` 但不拥有它 | 实线 | 位于 `from` 的空心菱形 |

语义检查：realization 从非接口指向接口（`class/realization-target`）；inheritance 不跨越接口边界（`class/inheritance-kind`）；inheritance 不能形成环（`class/inheritance-cycle`）；关系不能把类型连接到自身。

## 布局

`layout.mode: "grid"`（默认）按 `row`/`col` 把类型放到与 ERD 渲染器共享的带状网格上：每列取其最宽的类型，每行取其最高的类型。类型在其行带中居中，因此同一行两个类型之间的关系是一条直线。半步 `col`（例如 `1.5`）把类型居中于两列之间而不改变任一列宽度，这正是父类型对称地置于两个子类型之上的方式；它同时占据两个相邻单元。`layout.gapX`/`gapY`（默认 128/84）为标记与标签留出空间；`layout.typeW`（180）是最小自动宽度，`layout.typeMaxW`（300）是最大自动宽度。

成员绝不截断。没有 `width` 的类型增长到其最宽成员，上限为 `typeMaxW`；更长的成员换行。换行的方法按格式化器输出的方式排版：`name(` 结束第一行，参数缩进一级（在逗号后换行），`): Return` 结束。可见性符号与类型注解使用弱化墨色，使成员名称承载该行。作者指定的 `width` 具有权威性，只有放不下的标题会报错（`class/title-text-capacity`）。

只要两个类型不并排，泛化关系就垂直路由，因此父类型位于子类型上方。同一种泛化在两个以上且至少 40px 间隙的子类型中汇入同一父类型时，绘制为一条层级总线：单个三角与主干、间隙中间的水平总线，以及到每个子类型的下落线。总线从父类型向外绘制，使虚线 realization 总线保持单一虚线相位。其 `data-motion-path` 携带源到目标的路径，因此 Viewer token 与流动叠加层遵循关系的语义方向。会穿过另一个类型的总线会回退到普通路径。

主干还会与完整场景中的其他关系共同检查：同一个主干组可以共享端口和线段。主干候选若与其他组或普通关系争用标记空间、重叠走廊或形成内部交叉，整组关系回退到现有路由器，以独立端口和走廊重新规划；无冲突的其他主干保留。每轮回退后重新检查剩余主干，且只删除冲突组，不反复恢复尝试。类型位置、关系种类和方向、显式 `via`、端口、路由及标签位置保持作者的控制。此检查决定是否保留自动主干，不承诺固定路线周围满足全部自动间距或任意布局都能成功。固定路线之间的冲突和无法绕开的复杂交叉仍遵循现有路由约束，不会修改作者指定的几何。

所有其它关系使用共享正交路由器（`../architecture/routing.mjs`）以及共享的 Clean Flow、交叉、走廊、节奏与标签净空门禁。

标签放在空间最多的线段上：水平段上方、竖直段旁。`labelAt`、`labelDx`/`labelDy` 与 `labelSegment` 可覆盖它。

`via: []` 与省略 `via` 等价，在主干选择和回退路由前统一按无路径点处理。非空 `via` 仍是显式几何；其他路由与标签控制不变，原始 JSON 不会被改写。

## 阅读器与导出

自动画布声明 `data-reader-fit="intrinsic-height"` 与 7.5px 的阅读器文字下限，与 ERD 一样，因此很高的模型会滚动而不是把成员缩小到不可读。图例列出出现的关系种类，并以各自记号绘制；悬停或聚焦某项会弱化其它种类。每个类型都是可聚焦节点，其护照显示种类与 `sublabel`；提供的 `sources` 作为仓库证据出现。记号位于 SVG 自身的 `<style>` 与 markers 中，因此 SVG/PNG 导出保留它。

## 测试规模

`examples/payment-processors.class.json`（11 个类型、10 条关系、长签名）约 0.2 秒渲染完成，并在 1440px 桌面阅读器的 7.5px 投影文字下限下通过 showcase 门禁。更宽的模型需要更多行而不是更多列，以保持在该下限之上。
