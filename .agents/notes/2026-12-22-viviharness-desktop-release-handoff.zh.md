# ViviHarness 桌面版发布交接文档（2026-12-22 晚）

[English](2026-12-22-viviharness-desktop-release-handoff.md) | 中文

**接手人必读**：main 已推送 `v0.3.0-rc.1.vos.05`。发布 run `51052206247`（workflow_dispatch on main）三平台桌面包全部构建成功，正在进行 `publish-desktop` 签名/公证（macOS 托管 runner 容量受限，首次失败作业已重跑）；完成后自动挂 GitHub Release `v0.3.0-rc.1.vos.05` 并触发 App Store 上架。

---

## 一、今天修复的问题（全部已合入 main）

| # | 现象 | 根因 | 修复版本 | 验证方式 |
|---|---|---|---|---|
| 1 | 规范管理/产品技能/API 文档 三个设置页 404（**每个包都坏，从第一个 VOS 桌面包起**） | 插件加载器从桌面 profile 自己的 node_modules 解析 bundle 入口；`@deepseek-ai/dsh-desktop-host`（承载 vos-sections/vos-voice）从未进 profile → 两个 Host 插件从未加载 | `v0.3.0-rc.1.vos.05`：applyRelease 把内置 Host 包复制进 profile 作用域（`applyRelease` → `stageDesktopHostPackage`） | 本机真实 Host 复现：修复前三接口 404，修复后全部 200 |
| 2 | V-Office/V-Lens 等 agent 技能报「未接入/当前不可达」（Windows） | ① Windows 无 unix socket，`vh-capabilities` 只会绑文件路径必 EACCES；② 技能用 `existsSync` 探测命名管道恒 false；③ 契约 0600 权限校验在 Windows（文件固定读 0666）恒拒绝 | `v0.3.0-rc.1.vos.05`：能力网关+契约+管道；契约校验仅 POSIX+技能直拨管道；技能点文件进包 | Wine+Windows Node 实测管道绑定；契约测试 win32 接受/linux 拒绝 |
| 3 | 能力转发 404（各应用入口前缀错） | 桌面映射套了 `/app/<app-id>` 规则；实际大部分应用在 `/api/<app-id>`，weknora 应用 id 是 `com.ictrek.hybrag` | `v0.3.0-rc.1.vos.05`：按设备实测修正映射 | 未登录探测：401=路由存在/404=前缀错 |
| 4 | 模型列表 404 | 桥接层 `/v1` 重复拼接 | `v0.3.0-rc.1.vos.05`：桥接层修复 | 实测 11 模型、chat 200 |
| 5 | 安装包解压慢 + 载荷损坏风险 | 插件载荷 18,473 文件（16 份重复嵌套 zod 9,536 文件 + 测试/文档/类型声明） | `v0.3.0-rc.1.vos.05`：暂存后自动裁剪 → 5,261 文件（-72%） | 实测裁剪后插件可加载 |
| 6 | 技能启动即 ERR_MODULE_NOT_FOUND | 安装包 skills 目录丢失 `.skill-guard.mjs` / `.capability-socket.mjs`（electron-builder `**/*` 过滤器不带点文件） | `v0.3.0-rc.1.vos.05`：copy filter 显式带上 + `verifyVosInstalledResources` 加校验门槛 | 单测：缺失时校验报错 |
| 7 | mac x64 打包失败（LibreOffice 冒烟转换超时/卡死） | 共享 Intel runner 上 LibreOffice 原生操作偶发卡死（成功构建同一阶段仅 34–50s）；把引擎超时放宽到 300s 仍不够，且冒烟客户端 fetch 超时（120s/240s）比引擎超时更短，直接暴露成 undici `TimeoutError` | `v0.3.0-rc.1.vos.05`：每个 Office 操作拆为独立 HTTP 请求并记录阶段日志；客户端超时 330s 大于引擎 300s；整次冒烟超时后换新 Host 重试一次 | run `51052206247` mac x64 冒烟全阶段通过（`smoke-runtime.spec.ts` / `prepared-runtime-smoke.spec.ts` 9 passed） |
| 8 | 安装后启动 ENOENT `dsh\node_modules\@deepseek-ai\dsh-desktop-host not found in ...app.asar` | **不是 asar 缺包**：`stageDesktopHostPackage` 用 `fs.cpSync` 从密封 `app.asar` 目录树复制整个 Host 包，Electron 44 的 ASAR 层不代理 `cpSync`，对 asar 内目录必抛这个误导性的 ENOENT（`existsSync`/`statSync`/`readdirSync`/`readFileSync` 都正常；已在 Electron 44.22 用 asar 夹具实锤） | `v0.3.0-rc.1.vos.05`：改为递归 `statSync`+`readdirSync`+`readFileSync`/`writeFileSync` 的 asar 兼容复制；保留 asar 逐包门槛 | Electron 44 实测旧实现抛同错、新实现复制成功；单测 `project-manager.spec.ts` 覆盖嵌套目录与覆盖旧文件 |

## 二、发布流程现状（ViviHarness / vos.05）

- VERSION = `0.3.0-rc.1.vos.05`，main 包含 #1–#8 与冒烟修复；tag `vos-v-harness-v0.3.0-rc.1.vos.05` 已指向该发布版本。
- 发布 run `51052206247` 为 `vos-release.yml` workflow_dispatch on main：release ✅、mac x64 ✅、mac arm64 ✅、win x64 ✅；`publish-desktop / source` ✅。
- 2026-12-22 21:07 CST 首次 `publish-desktop / sign (arm64|x64)` 因 GitHub macOS 托管 runner 容量不足未被领取（注解 `The job was not acquired by Runner of type hosted even after multiple attempts`）被取消；已执行 `POST /actions/runs/51052206247/rerun-failed-jobs` 重跑，等待签名、发布与 appstore。
- 同事新建了配对发布流程：`vos-release.yml` 只暂存 web 包 artifact；`vos-publish-desktop.yml` 取桌面包+web 包校验后一起挂 GitHub Release；App Store 上架在桌面发布完成之后。桌面构建已支持 workflow_call。
- 桌面构建产物上传已改为**仅单个安装包文件**（不再带 2.7 万文件的 win-unpacked）。

## 三、发布操作步骤

```bash
# 1. Desktop packages (including all fixes)
gh workflow run vos-desktop.yml --ref main
# After the win x64 job finishes (~40 minutes), download the exe:
gh run download <run-id> -n v-harness-win-x64-<run号> -D win-x64

# 2. Web package + paired release (web package stages; desktop package optionally backfilled via build_run_id or latest)
gh workflow run vos-release.yml --ref main
# vos-publish-desktop then attaches both to GitHub Release v0.3.0-rc.1.vos.05 and submits to the App Store
```

**安装包验证清单（装前装后各一遍）**：

1. `npx @electron/asar list resources/app.asar | grep "dsh-desktop-host/package.json"` 必须存在（#8 门槛已在打包端做，人工复核保险）；
2. `resources/vos/skills/` 下必须有 `.skill-guard.mjs` 和 `.capability-socket.mjs`；
3. 启动 → 规范管理/产品技能/API 文档能加载；
4. 连 VOS 主机（`https://10.144.144.232:1180`）后让 agent 跑 `voffice me`、`ocr`（V-Lens）验证技能。

## 四、能力映射（桌面 → VOS 平台真实入口，全部实测/探测过）

| 能力 | 桌面入口前缀 | 说明 |
|---|---|---|
| voffice | `/api/com.ictrek.v-office` | 设备热修实测通过 |
| image-studio | `/api/com.ictrek.image-studio` | 探测 200 |
| weknora | `/api/com.ictrek.hybrag` | 应用 id 是 hybrag（web 网关代码印证） |
| v-scheduler | `/api/com.ictrek.v-scheduler` | 按规则推断，**未登录实测** |
| album | `/app/com.ictrek.ai-album/api` | 探测本来就对 |
| v-lens | `/app/com.ictrek.v-lens` | 探测本来就对 |
| photocraft | `/app/com.ictrek.photocraft/storage` | 探测确认 |

配置位置：`apps/desktop/vos/vivi-vos-capabilities.mjs` 的 `CAPABILITY_APPS`。**各应用前缀不统一，不能套 `/app/` 或 `/api/` 单一规则**。服务端 agent 建议用登录态逐项复检一遍。

## 五、Windows 技术要点（后人必读）

1. **Windows 没有 unix socket**：能力传输在 Windows 用命名管道 `\\.\pipe\v-harness-<能力>-<DSH_HOME 摘要前16>`。规则实现在两处，必须一致：
   - 插件侧：`packages/host/vh-capabilities/src/contract.ts` 的 `capabilitySocketPath`；
   - 技能侧：`skills/.capability-socket.mjs`。
2. **`existsSync` 对 Windows 命名管道恒 false**：技能不能用它判断管道是否存在，win32 直接拨（连接失败会报真实错误）。
3. **Windows 文件 mode 固定 0666**：任何"0600/无组权限"校验必须加 `platform !== 'win32'` 条件。
4. **asar 是密封包**：里面的文件缺失只能重装，无法热修；打包端已有 asar 完整性门槛（#8）。热修只能动 `resources/vos/` 与 profile 目录（`~/.dsh/profiles/desktop`），**绝不能动 app.asar**。
5. 插件加载器从 **profile 自己的 node_modules** 解析 bundle 入口；桌面包给 profile 暂存 `@deepseek-ai/dsh-desktop-host`（applyRelease）与能力传输覆盖包（`resources/vos/capability-transport` → 启动时覆盖 `@deepseek-ai/dsh-host-vh-capabilities`）。
6. 环境变量注入：主进程设置 `process.env` 即可传导到 Host 子进程（`VH_GATEWAY_PORT`、`VH_PHOTOCRAFT_ENDPOINT`、`VH_SCHEDULER_SOCKET` 都是这么注入的）。

## 六、遗留与风险

1. **#8 已实锤并修复**：报错文案是 Electron ASAR 层对 `cpSync` 内部 stat 失败的固定措辞，不代表 asar 真缺包；修复后需要新包验证启动（`stageDesktopHostPackage` 不再崩，Host/VOS 路由正常）。asar 逐包门槛保留作为打包端保险。
2. **能力映射两处未登录实测**：v-scheduler、weknora（hybrag）建议登录后复检。
3. **桌面包改名 ViviHarness 后 userData 路径变化**：`%APPDATA%\v-harness` → `%APPDATA%\ViviHarness`，老用户设置/主机列表不会自动迁移（如需保留要加迁移逻辑）。
4. **PR #11（CitrusMail 邮箱）**：同事的 Draft PR，基于 main 无冲突，真实邮箱收发未验证；合入需重新打包。
5. **问题 2（用户报"自定义插件用不了"）**：依赖能力 socket 的插件随 #2/#8 修复应恢复；若有独立插件仍报错，需具体插件名/报错再查。
