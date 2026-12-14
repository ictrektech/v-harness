# 内置品牌图标

[English](README.md) | 中文

Archify 附带一个规模有限的品牌目录，收录 107 个常用于架构、工作流、时序、数据流与生命周期节点的品牌。品牌图标是可选的作者声明身份：它绝不替换节点的语义 `type`、颜色、标签或关系。

未知站点通过显式的两阶段工作流处理。先运行 `node bin/archify.mjs brands capture <url> --json`，再根据返回的摘要固定（digest-pinned）`brand` 值编写配置。普通渲染与校验命令不会执行未固定摘要的抓取，内容变化或不可用时按失败关闭处理。

大多数矢量路径与品牌元数据由 Simple Icons 16.28.0 生成。OpenAI 图标描摹自 OpenAI 官方品牌指南。每个生成条目都在 `renderers/shared/generated-brand-marks.mjs` 中记录其来源，以及上游提供时的指南与许可证元数据。

品牌名称与标识可能是各自所有者的商标。Simple Icons 的 CC0 许可仅覆盖其收集工作，不覆盖每个底层商标或图形。贡献者在添加或更新图标前必须审查已记录的来源、当前品牌指南以及预期引用用途。Archify 不暗示赞助、认可或合作关系。

编辑 `catalog.json`，然后重新生成已提交的零运行时依赖 bundle：

```bash
npm run generate:brand-marks
npm run check:brand-marks
```

不要手工编辑 `renderers/shared/generated-brand-marks.mjs`。
