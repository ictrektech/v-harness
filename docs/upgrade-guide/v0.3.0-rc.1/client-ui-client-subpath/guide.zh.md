---
kind: upgrade-guide
description: "client-ui 的 primitives、slots、dockkit 包根变成本体桩，组件、钩子和类型全部移到 /client 子路径。"
---

# client-ui 包根变成本体桩，导入迁到 `/client`

[English](guide.md) | 中文

## 变更

`@deepseek-ai/dsh-client-ui-primitives`、`@deepseek-ai/dsh-client-ui-slots` 与 `@deepseek-ai/dsh-client-ui-dockkit` 各自只暴露两个入口：

- 包根是宿主侧桩，只导出空的 `apply()`，即 cordis `immediately` Client 行的插件体。cordis.yml 里指向包根的 Loader 行继续可用；
- `/client` 承载浏览器侧的一切：组件、钩子、类型，以及 `LocaleNamespaceMap` 与 `SlotMap` 的声明合并模块。

从包根导入组件、钩子或类型不再通过编译（运行时只会拿到桩）。针对 `@deepseek-ai/dsh-client-ui-slots` 编写的声明合并也够不到接口：合并的接口在 `/client` 之后，对包根的 `declare module` 会静默匹配不到任何东西。拆分的原因是 `client/index.ts` 里的样式表导入：只有浏览器 bundle 能加载它们，宿主 Loader 绝不能执行该模块。

受影响的是 client 插件作者、测试装置，以及任何导入这三个包符号或对其映射做声明合并的包。宿主 `cordis.yml` 行不变。

## 迁移

1. 把每个 client 模块里的符号导入指向子路径：

   ```ts ignore-check
   // before
   import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
   // after
   import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
   ```

2. `declare module` 合并同样指向子路径：

   ```ts
   declare module '@deepseek-ai/dsh-client-ui-slots/client' { /* ... */ }
   ```

3. cordis.yml 里指向包根的行保持原样：包根就是 Client 行的宿主面。

4. 用 `pnpm run typecheck` 确认——对已迁移符号的包根导入会报 `Module has no exported member`；再跑 client 测试，其 jsdom 通道会拒绝渲染宿主桩。
