---
description: "通过按租户隔离的 PhotoCraft 能力以自然语言编辑照片：运行调色、抠图、去水印等配方，再把结果导出为 PSD 或 JPG。"
kind: "package-reference"
---

# @deepseek-ai/dsh-skill-photocraft

[English](README.md) | 中文

基于按租户隔离的 PhotoCraft 能力的自然语言照片编辑：从聊天附件或用户的 VOS 目录打开照片，运行配方（调色、抠图、去水印、画质修复、海报标题），查看预览，再把结果导出为 PSD 或 JPG。

## 概述

- 两个工具：`photocraft_edit`（打开文件、按用户原话选择配方、运行并保存 PNG、返回预览）与 `photocraft_export`（把当前文档导出为 PSD 或 JPG）。
- 不处理凭据：网关（`gateway/photocraft.mjs`）持有租户的 VOS token，并暴露一个归租户所有的 unix socket。
- 每个修改图像的工具都会以持久附件形式返回预览，因此模型可以看到自己的结果。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

<a id="use-this-package"></a>
## 使用本包

列在 `gateway/agent-plugins/plugins.txt` 中，并由载体补丁挂载：

```yaml
- id: skill-photocraft
  name: '@deepseek-ai/dsh-skill-photocraft'
  disabled: !!js "!!process.env.VH_PHOTOCRAFT_OFF"
```

配置（全部可选）：

| 字段 | 默认值 | 含义 |
|---|---|---|
| `endpoint` | `unix:$HOME/.dsh/photocraft.sock` | 能力端点；绝对 `http(s)://` URL 指向开发服务器 |
| `previewSide` | `768` | 交给模型的预览长边 |
| `requestTimeoutMs` | `300000` | 单次调用时限 |

<a id="understand-the-implementation"></a>
## 理解实现

- `src/client.ts` —— 基于 Streamable HTTP 的 MCP（支持 JSON 或 SSE 回复，保留会话 id）与文件桥（`volumes`/`upload`/`download`/`index`/`new_folder`）。`EngineClient` 和 `BridgeClient` 是配方与工具消费的接口，因此它们的测试不需要 socket。
- `src/recipes.ts` —— 以代码而非数据表达的愿望目录：一个配方把一步返回的图层 id 交给下一步。
- `src/coords.ts` —— 输入 `0..1` 比例，输出像素。输入法的 `<region/>` 标签由模型读取而非在此解析；工具只接收 `regions` 与 `strokes` 数组。
- `src/tools.ts` —— 两个工具定义及其卡片。

<a id="model-experience"></a>
## 模型体验

### 照片编辑工具

#### 模型可见内容

模型看到两个工具，其描述点明各自回应的愿望，另有一份包含工作流与注意事项的 `SKILL.md`；调用会在保存文件旁返回预览，因此验证是视觉的而非文本的。

#### Token 影响

目录避免把 918 条命令引擎塞进提示词；预览以附件而非 base64 进入记录，每次调用只增加一张图片，因此长编辑会话不会让文本历史膨胀。

#### KV Cache 影响

工具定义是静态的，因此系统前缀跨回合保持可缓存。预览图像作为回合内容追加，而不是重写先前消息。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- **没有生成式编辑。** PhotoCraft 没有 ML 运行时：物体插入、换脸与外扩不可用；`SKILL.md` 会把它们转给 Image Studio。
- **坐标来自模型或用户。** 输入法的区域选择器（`ui-attachment`）发出 `<region/>` 标签，由模型转录为 `regions`/`strokes`；转录错误会擦除错误区域。
- **没有人脸检测。** `select.colorRange` 拒绝 `detectFaces`；磨皮只基于颜色范围工作。
- **`select.sky` 在绘制或纹理复杂的天空上不可靠**，会报告 `changed: false` 而不是靠猜。
- **每个对话一个文档。** 打开另一个文件会替换当前文档；工具目前没有多文档工作区。
- **批量变体尚未启用。** `poster` 可以导出数据集，但没有工具参数传入 `variants`，导出的文件也不会被读回，因此「批量出几套文案」这一愿望会被拒绝而不是半完成。
- **无法访问相册。** 工具既不读也不写 AI 相册；图片通过聊天附件或工作区文件到达工具。

<a id="dev-note"></a>
### 开发备注

- 能力端点是网关移交的归租户所有的 unix socket；网关持有租户的 VOS token，从不与当前进程共享。
- `gateway/agent-plugins/plugins.txt` 承载挂载行；`VH_PHOTOCRAFT_OFF` 在 bundle 构建时禁用它。
