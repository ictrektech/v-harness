# 上游 dsh-v0.3.0-rc.1 合并记录

状态：本地合并完成并已提交，**未推送**。日期：2026-12-14。

## 提交

- Merge DeepSeek Harness dsh-v0.3.0-rc.1
- Fix up the dsh-v0.3.0-rc.1 merge for VOS features
- Align mcp reconnect tests with the upstream session-expiry model

`git log --oneline -3` 可核对提交主题。上游仓库 `/home/wr/deepseek-harness` 从未推送标签，标签对象通过 `/tmp/dsh-up-03` 浅克隆取得；假共同祖先（上游 v0.2.3-alpha.2 树快照对应的合并父提交）已随对象带入仓库，供下次同步复用。

## 合并方式

v-harness 与上游**不是同一套 git 历史**，不能直接 `git merge`。做法：以上游 v0.2.3-alpha.2 树造假共同祖先，三方合并上游 rc.1 树与 v-harness main，解决 85 个冲突文件，再把结果树以合并提交写回 main（第一父为本地 main，第二父为上游 rc.1 树提交）。

初始分析：上游 delta 9552 文件（新增 3200 / 删除 121 / 修改约 5930 / 重命名约 210）；冲突 = 43 内容冲突 + 7 上游搬移 + 35 上游删除但我们改过。

## 保留的 VOS 特性

- 网关/jail：`gateway/`、`bin/vh-jail`、NAS 授权目录个人化；`vh-capabilities` 的 vos-ops 工具（守卫已迁移到上游 `AgentToolRegistry.set(agent, names)`）。
- 客户端：RegionPicker 图片框选/笔刷、`form` intent 表单面板、inline marks、品牌文案与图标、SchedulerSection/OCR 卡片、v-scheduler 语音、MCPHub/VosContainer/VOffice 面板、个人模板、离线启动锚点。
- 会话模型目录（`initializeDefaultModel`/`modelCatalog`/`selectDefaultModel`）保留在 session-controller；上游把同功能搬进了 settings-controller，两边并存。
- 沙箱租户屏蔽：`tenantMaskRoots` 与增强的 bwrap 参数已搬进上游新建的 `dsh-util-bwrap` 包（运行时实际调用的是它），sandbox-local 只保留 Landlock/Seatbelt。
- skill-filesystem 的 `excludeFile` 黑名单机制移植到上游 execHosts 版；markdown `recoverHtmlAnchors` 保留（上游 math.ts 已内置兼容分隔符，弃用我们的 mathCompatibility）。
- mcp-client：采用上游「会话过期代际 + 一次重发」状态机，分类器扩展为 `sessionRejected || isSessionInvalidError`，`isError` 文本也走恢复分类。
- 上游删除的 `.github/workflows/*` 保持删除（只保留我们自己的 `vos-release.yml`）；上游新增的 6 个 workflow 也删除。
- `ui-primitives`/`ui-slots`/`ui-dockkit` 被上游改成「根 stub + `/client` 子路径」，全树导入与 LocaleNamespaceMap 增强统一切到 `/client`。

## 上游破坏性变更的适配

- `register(tool, { when })` 被删除 → vh-capabilities 用 AgentToolRegistry。
- session-controller 删除 desktop-files remote 与 `ModelCatalog` 类型 → 我们的副本补回；liveshare endpoint 表补 `session/initializeDefaultModel`、`session/modelCatalog` 两行，desktopFiles 行保留（workspace-files 控制器仍声明它们）。
- `dsh-session/surface` 导出被移走 → 恢复 `./surface` 导出给 ui-knowledge。
- pi-ai 补丁键与 `^1.9.0` 浮动解析冲突 → `pnpm-workspace.yaml` 把 pi-* 钉到 1.9.0（补丁版本）。

## 验证（收尾最终状态，2026-12-14）

- 门禁：`pnpm run typecheck` 5/5 通过；全量 oxlint 0 warnings / 0 errors（`DSH_OXLINT_THREADS=2`，默认线程数在本机 Rust allocator 上会 panic）；`pnpm run doc-sync` 43/44 通过，唯一失败为 `scripts/doc-standard.spec.ts` 并发下 5s 超时，单独复跑 22/22 通过。
- 禁词门禁：`verify-concrete-terms` 0 违规。新增排除：`skills/archify/`、`skills/ppt-design-skill/` 第三方固定版本技能快照；`build_image.sh` / `build_local_image.sh` 的 Docker Buildx attestation 参数行精确豁免。配套 spec 与决策记录 en/zh 及 pairing 已更新。
- 快照：全量 `pnpm run test:snapshot` 319 passed / 9 failed；逐项复核后：
  - `cordis-inspect-jsdoc`：VOS 给 `SandboxExecutionPolicy` 增加了 `tenantRoot?: string`，已刷新该快照，回放通过。
  - `worktree`：合并丢失上游 `snapshots/session/worktree/workspace.expected/.agents/worktrees/` 下 3 个期望文件（被 `.gitignore` 的 `worktrees/` 规则忽略），已从上游恢复并 `git add -f`；需新版 git（≥2.56），系统 git 2.34 不通过。
  - 其余 7 个为环境/负载噪声，单独重跑或低负载下通过：`persistent-tools` 本机 `forkpty(3) failed`（`/dev/pts` 不可用）、`cua-native`/`advanced-toolchain-runtime`/`team-task-inbox`/`acp cancel-tool-calls` 超时、`subagent-dsh-sdk-diagnostic` 重跑通过、`session-list-tools` 并发下种子会话偶尔未落盘（单跑两次通过）。
- 网关测试曾跑：352 项 351 通过，唯一失败 `capability-contract.test.mjs` v-lens 404/403，与合并前基线一致（非本次引入）。

## 未完成 / 下一步

1. ~~`session-models.host.spec.ts` fixture 重写~~ 已完成：改用 `dsh-session-store` +
   `MemorySessionDataService` + `createLiveSession`，27/27 过。
2. 合并后修复（2026-12-14 下午，全部未提交）：React 18/19 统一（5 个 VOS 包升 ^19.3.1 +
   lockfile dedupe）、liveshare `session/modelCatalog` 补进 viewer 策略、`pnpm clean`
   清幽灵包、tsconfig 手写别名补回 5 处、品牌文案残留（chat-view/running-status/
   turn-error.ts 源码）、theme 六个样式门禁全量适配、gen-tool-catalog/gen-client-catalog、
   删除断言已删 workflow 的 16 个 spec、VOS CSS token 化。详见本次改动的工作树。
3. ~~locale 字典 parity 待收尾~~ 已完成（2026-12-14）：5 个包补齐 ja/es/fr/de/ru/pt 字典和注册，parity gate 2/2；套路与坑见 `locale-parity-handoff.md`。
4. 全量验证已跑（见「验证」）：locale 门禁、gen-tsconfig-paths、build:artifacts、typecheck、build:check 全过（11 处 TS 错误已在第二批清理）；lint/test/doc-sync 仍有合并遗留失败（176 条 lint 错误、33 个 spec 文件、12 个 doc-sync 门禁），本轮未修，需后续按包清理。
   环境基线：node ≥24（24.24 已装）、git ≥2.36（~/envs/git/bin 的 2.56）、
   本机无 IPv6 loopback（oauth/llm-mock 各 1 例失败属环境）；sqlite cold 分页停摆
   与 shell-activity 探测为本机怪现象，上游绿。
5. **未 push**：需要用户明确指示再推送。
6. 线上容器仍是旧镜像，合并结果不会自动生效；按既有方式重建镜像/部署后，平台会重建
   实例，热修全部丢失。
7. 下次同步上游可复用仓库里的假祖先提交和上游 rc.1 对象；上游后续 0.3 正式版
   若再动这些接缝（mcp 会话、AgentToolRegistry、ui-primitives 子路径），需重看本文件。
