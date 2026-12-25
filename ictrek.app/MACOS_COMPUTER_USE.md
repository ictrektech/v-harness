# macOS 桌面端「自动电脑操作」不可用问题说明与当前处理方案

## 1. 问题现象

在 ViviHarness macOS 桌面端中打开「自动电脑操作」（Computer Use / CUA）插件或权限页面时，插件显示为「异常」，权限面板加载失败，页面或日志中出现以下报错：

```text
typert gateway: cuaAccess/systemStatus: active Service "cuaAccess" is unavailable
typert gateway: cuaAccess/systemInputConfiguration: active Service "cuaAccess" is unavailable
typert gateway: cuaAccess/applications: active Service "cuaAccess" is unavailable
typert gateway: cuaAccess/applicationIcons: active Service "cuaAccess" is unavailable
```

点击页面上的「重试」无效；前往 macOS「系统设置 → 隐私与安全性」勾选「辅助功能」或「屏幕录制」也无法解决。第三方的 Skydive 电脑控制插件可以正常使用，因为它是一套独立实现并自带其原生组件，不依赖官方 CUA 的 helper。

## 2. 根因：安装包缺少 `DSH Computer Use.app`，导致 `cuaAccess` 服务未注册

### 2.1 插件由面板代码与原生独立助手组成

官方「自动电脑操作」不是纯 JavaScript 插件，它由两部分组成：

- 面板与服务代码（`@deepseek-ai/dsh-cua`、`@deepseek-ai/dsh-cua-bundle` 中的 JS 代码），负责界面展示、权限申请入口和接口调用；
- 原生助手应用程序 **`DSH Computer Use.app`**（由 `packages/experimental/cua-macos` 的 Swift 源码构建而成），负责实际读取辅助功能树、截屏以及模拟鼠标键盘。

macOS 的安全机制要求这类能控制输入和读取屏幕的程序必须是一个独立的 `.app` 应用程序包，预先完成 Developer ID 签名并经 Apple 公证（notarization），通过 LaunchServices 启动。macOS 的「辅助功能」和「屏幕录制」权限授予对象是 **`DSH Computer Use.app` 这个独立 App**，而不是 ViviHarness 主程序本体。给终端或 ViviHarness 主程序授权，不会把这个权限传给 helper。

### 2.2 运行时加载规则

`packages/experimental/cua-macos/src/native-build.ts` 中的 `prepareNativeExecutable` 对安装版的处理逻辑是硬性的：安装版**不会现场编译**，只从安装包内读取现成的应用。它按以下路径查找：

1. 先定位安装包内 `@deepseek-ai/dsh-cua-macos` 包目录，并把 `app.asar` 路径替换为 `app.asar.unpacked`；
2. 读取 `native/bin/darwin-<arch>/current.json` 回执文件，取出其中的 `bundle` 摘要目录名；
3. 检查 `native/bin/darwin-<arch>/<bundle>/DSH Computer Use.app/Contents/MacOS/dsh-cua-native` 是否存在且具有可执行权限。

如果 `current.json` 不存在，`prepareNativeExecutable` 会直接抛出 `Computer use helper application is missing ... this installation does not include the signed helper`。原生组件准备失败导致 CUA provider 插件未完成初始化，Cordis 容器中没有注册 `cuaAccess` 服务（`packages/experimental/cua/src/access.ts` 中的 `CuaAccess`）。

### 2.3 为什么四条 `cuaAccess` 报错和授权页失败是同一个问题

面板页面加载后通过 Typert 远程网关调用 `cuaAccess` 服务的四个方法：

- `systemStatus`：读取辅助功能与屏幕录制授权状态及 helper 进程信息；
- `systemInputConfiguration`：读取系统输入拦截/允许配置；
- `applications`：列出可授权或正在运行的目标应用；
- `applicationIcons`：读取应用图标。

由于 `cuaAccess` 服务根本没有启动注册，这四个接口都会统一返回 `active Service "cuaAccess" is unavailable`，权限页面也随之显示异常。因此这些红字和授权页报错是**同一个根因（helper 文件缺失、服务未启动）引起的**，不是多个独立故障。

同时这也解释了为什么「重试」和「系统设置勾选权限」都无效：重试仍然是在同一个缺少 `.app` 文件的安装包里查找文件；而安装目录里连要授权的原生应用都不存在（或 macOS 授权列表里指向了别的路径），单纯修改权限开关无法让程序文件凭空出现。

## 3. 打包层面的原因：为什么 `DSH Computer Use.app` 没有进入安装包

### 3.1 二进制成品不由 git 源码直接携带

`packages/experimental/cua-macos/native/.gitignore` 忽略了 `bin/`，因此干净的 git 源码检出后 `native/bin` 目录是空的（或不存在）。macOS 的 `.app` 必须经过编译、签名和 Apple 公证才能生成，不能作为普通源码文本存放在 git 中。

官方 DSH 的分发机制是通过专门的发布流水线预先构建、签名并公证 helper，把它放入 `dsh-cua-macos` 包的 `native/bin` 后再打包分发。**官方发布到 npm 的 `@deepseek-ai/dsh-cua-macos` 包里本身就带有完整的两个架构（arm64、x64）的 `DSH Computer Use.app`、`current.json` 回执和 `cua-helper.json` 生产者清单。**

### 3.2 本仓库 VOS 桌面打包流程此前漏掉了 macOS 的 helper 注入

VOS 桌面安装包走的是自己的流水线（`.github/workflows/vos-desktop.yml` → `apps/desktop/scripts/package-target.ts`）。桌面端打包不是直接打包 git 源码目录，而是先用本地工作区的包执行 `pnpm pack` 生成 tarballs，再由 `prepare-package-set.ts` 和 `prepare-dsh.ts` 安装并生成运行时。

在这条链路中：

- `package-target.ts` 只给 Windows 写了显式的 helper 构建步骤（`windows:cua-helper`），并调用 `verifyWindowsCuaHelper` 检查；macOS 分支没有对应的 helper 准备或注入步骤。
- `pnpm pack` 按 `packages/experimental/cua-macos/package.json` 中的 `files` 字段收集 `native/bin`；当 `native/bin` 不存在或为空时，`pnpm pack` 不会报错，只会把 JS 代码打进 tarball，helper 二进制就此缺席。
- `prepare-dsh.ts` 此前只在 `target.platform === 'win32'` 时执行 `verifyWindowsCuaHelper` 强制校验，macOS 没有对应的「安装包里必须存在 helper」的检查，因此空包被一路静默放行，正常完成打包、签名和公证。

这就是 Mac 桌面安装包一直缺少 helper 的直接原因；它不是用户机器环境差异，而是出包产物本身不完整。Windows 桌面包走独立的 helper 构建与校验逻辑，不受此问题影响。

## 4. 目前的解决办法（官方预签名成品 helper 注入方案）

当前解决办法的思路是：**不在桌面打包流程中重新编译 helper，而是在打包前把官方已发布到 npm、同版本且已签名公证好的 helper 放进 `dsh-cua-macos` 的 `native/bin`，再沿用原有的桌面打包和签名公证流程。**

该方案与官方 npm 安装版的机制一致：官方安装版用户本来就是直接从 npm 获取带有预签名 helper 的 `dsh-cua-macos` 包（上游代码约定安装版必须自带签名好的应用，只有源码开发环境才现场编译）。实现代码位于分支 `rescue/macos-cua-helper`（已通过测试 tag 完整构建验证），包含以下四个部分：

### 4.1 打包前注入：`scripts/cua-helper/stage-npm.mjs`

在 `.github/workflows/vos-desktop.yml` 的 `Build unsigned installer` 之前，macOS 任务会先执行 `node scripts/cua-helper/stage-npm.mjs`，按顺序完成以下校验和放置：

1. **精确版本匹配**：读取本地 `dsh-cua-macos/package.json` 的 `version`（例如 `0.3.0-rc.1`），只从公开 npm registry 拉取完全相同版本的 `@deepseek-ai/dsh-cua-macos` 元数据和 tarball。
2. **传输完整性**：核对下载 tarball 的 SHA-512 哈希与 npm registry 元数据中登记的 `dist.integrity` 完全一致，防止下载到损坏或被替换的文件。
3. **安全解包**：解包时只提取 `cua-helper.json`、`native/bin` 和 `native/protocol.schema.json`，拒绝包含 `..` 的路径、符号链接或特殊文件。
4. **协议一致**：强制比对包内 `native/protocol.schema.json` 与当前仓库工作区的 `native/protocol.schema.json` 字节完全一致，确保预编译 helper 与打包使用的 JS 协议不会错配；同时要求 `cua-helper.json` 里的 `version` 与本地版本一致。
5. **文件内容摘要**：调用上游自带的 `verifyCuaHelperPayload` 和 `readCuaApplication`，逐一校验 `current.json` 中的 `bundle` 值等于整个 `.app` 目录所有文件内容的实际哈希，且必需的 executable、Info.plist、签名资源文件齐全。
6. **Apple 官方工具验签**：在 macOS 打包机上对每个 `DSH Computer Use.app` 执行系统命令验证签名和公证状态：
   - `/usr/bin/codesign --verify --deep --strict`（深度严格验签）；
   - `/usr/bin/xcrun stapler validate`（验证已钉在包上的 Apple 公证票据）；
   - `/usr/sbin/spctl --assess --type execute`（验证 Gatekeeper 是否放行）。

全部通过后才把 `native/bin` 和 `cua-helper.json` 复制进工作区的 `dsh-cua-macos` 目录；任何一项不通过立即报错中止打包，不会带着不完整的 helper 继续出包。

这一步从公开 npm 下载文件并校验，不需要使用 Apple 私钥或签名证书，通常几十秒内完成。后续原有的 `pnpm pack`、依赖闭包和 `prepare-dsh.ts` 流程无需改动，helper 会自然进入桌面包。

### 4.2 在应用内的位置

仓库原有的 Electron 打包配置已经包含正确规则，无需额外修改：

- `apps/desktop/scripts/electron-builder-config.mjs` 的 `asarUnpack` 包含 `**/node_modules/@deepseek-ai/dsh-cua-macos/native/bin/**/*`，确保 `.app` 整个目录不被压缩进 `app.asar`，而是完整落在真实磁盘目录 `Contents/Resources/app.asar.unpacked/dsh/node_modules/@deepseek-ai/dsh-cua-macos/native/bin/` 下（LaunchServices 和子进程只能直接启动磁盘上的 `.app`）；
- 同配置中的 `signIgnore` 已忽略 `/Contents/Resources/app.asar.unpacked/dsh`，electron-builder 不会触碰该目录内已签好的文件；
- `runtime-file-policy.ts` 不会排除 `native/bin`，`prepare-dsh.ts` 会原样物化并记录文件哈希到运行时清单中。

### 4.3 外层签名公证与内层保留：`sign-harness.py`

正式或测试 DMG 的外层签名公证仍由 `.github/scripts/sign-harness.py` 执行，保持不变的部分是：

- 外层 `ViviHarness.app` 使用 Vivibit 的 Developer ID 证书（`Vivibit Inc. (Z8MNM7RZ3U)`）重签并硬化运行时；
- 重新生成 DMG、签名并提交 Apple `notarytool` 公证，等待 `Accepted` 后对 `.app` 和 `.dmg` 执行 `stapler staple` 与 `stapler validate`，最后通过 `spctl --assess` 检查。

`sign-harness.py` 中增加的唯一规则是：`sign_bundle` 在遍历 `.app` 目录树时，**跳过路径位于 `dsh-cua-macos/native/bin` 下的 `DSH Computer Use.app` 及其内部所有文件和子目录**。原因是：

- helper 已经带着完整的 Developer ID 签名、硬化运行时签名选项和已钉好的 Apple 公证票据，用 `macos-entitlements.plist` 再重签一遍会破坏其原始签名封条并使已贴票据失效；
- 保留 helper 原签名后，macOS 辅助功能和屏幕录制授权指向的身份清晰稳定（`com.deepseek.harness.computer-use`，DeepSeek 团队 `NAN929V4UM` 签名）；
- helper 内部的伴侣程序 `Contents/Helpers/dsh-app-cast-helper` 与主程序同为该团队签名，代码中 `CompanionLaunch.swift` 按 `ownTeamIdentifier` 校验子进程签名的要求继续满足；
- 外层包重新签名后仍会执行 `codesign --verify --deep --strict`、Apple 公证和 Gatekeeper `spctl` 检查，嵌套的已公证 helper 与外层 Vivibit 签名的兼容性已在完整签名公证流程中实测通过。

### 4.4 打包期强制检查（防止未来再次静默缺文件）

新增 `apps/desktop/scripts/verify-mac-cua-helper.ts`，并在 `prepare-dsh.ts` 的 `target.platform === 'darwin'` 分支调用。它在生成运行时清单前检查 materialized runtime 中：

- `node_modules/@deepseek-ai/dsh-cua-macos/native/bin/darwin-<arch>/current.json` 存在且符合回执格式；
- 回执指向的 `DSH Computer Use.app/Contents/MacOS/dsh-cua-native` 是常规文件且具有执行权限。

缺少任何一项都会中止打包并明确报错，从机制上杜绝以后再出现「helper 缺失也能打出安装包」的静默问题。同时附带单元测试 `apps/desktop/tests/verify-mac-cua-helper.spec.ts` 和 `sign-harness.py` 的跳过逻辑测试 `.github/scripts/test_sign_harness.py`。

## 5. 已完成的验证结果与验收方式

已通过一次完整的测试 tag 构建验证（测试 tag `vos-desktop-v0.3.0-rc.1-rescue1`，不发布 GitHub Release、不影响正式版本号）：

- 运行地址：`https://github.com/ictrektech/v-harness/actions/runs/51758122244`
- 运行整体结果：`success`（mac arm64 和 Windows x64 均 `success`）；
- Mac 打包机上的 helper 放置与验证步骤成功，日志中两个架构的 `DSH Computer Use.app` 经 `spctl` 判定均为 `accepted`（Gatekeeper 放行）；
- 桌面运行时准备成功，`prepare-dsh.ts` 中的 `verifyMacCuaHelper` 和运行时清单完整性校验、打包冒烟测试均通过；
- `Verify outer signing and notarization on test tag` 步骤成功：外层 `ViviHarness.app` 和最终 DMG 的 `notarytool` 公证均通过，日志显示 `The staple and validate action worked!`（Apple 公证票据已成功钉上并通过验证）。

可直接下载验收的签名测试安装包：

- 产物名称：`v-harness-mac-arm64-signed-test-28`（在 `v-harness-mac-arm64-signed-test-28` artifact 页面下载）；
- 解压后得到 `.dmg`，已在打包侧用 Vivibit Developer ID 签名并通过 Apple 公证，打开拖入「应用程序」即可安装，不会提示「未公证」或「已损坏」。

**真机验收步骤（仍需在实际 Mac 上确认的一步）：**

1. 安装并打开上述 DMG，进入「自动电脑操作」页面，确认不再出现 `cuaAccess ... is unavailable` 报错；
2. 按页面引导（或手动打开「系统设置 → 隐私与安全性」）给 **`DSH Computer Use.app`** 授予「辅助功能」和「屏幕录制」权限（注意是 `DSH Computer Use.app`，不是 `ViviHarness.app`）；
3. 授权完成后退出并重启一次 ViviHarness，确认权限状态显示正常并可正常发起控制操作。

## 6. 许可证与合规说明

`@deepseek-ai/dsh-cua-macos` 采用 **MIT License**（根 LICENSE 标注 `Copyright (c) 2026 DeepSeek`），MIT 协议明确允许复制、分发、再发布、商用及再许可。

MIT 的唯一义务是在副本中保留版权声明和许可声明。本方案满足该义务的方式是：对官方 `.app` 和 `native/bin` **不做任何修改或裁剪**，原样保留其中的 `Contents/Resources/LICENSE.*`，且 `dsh-cua-macos/package.json` 的 `files` 中原有的 `native/LICENSE.cua-driver`、`native/LICENSE.computer-use-icon` 也照常进入安装包。

方案不使用 DeepSeek 的签名私钥或 `.p12` 证书文件，仅原样再分发其公开上传到 npm 的已签名构建产物。对外发布软件时，说明文档可注明该内置原生 helper 来自上游 DSH 发行包；ViviHarness 安装包本身仍由 Vivibit 证书签名发行。

## 7. 后续升级与限制

- **版本同步**：每次打包自动读取当前工作区 `dsh-cua-macos` 的版本号去 npm 拉取同版本 helper，无需手工下载。以后合并上游新版本时，只要 npm 上已发布对应版本的 `@deepseek-ai/dsh-cua-macos`，且本地 `native/protocol.schema.json` 与该版本一致，就会自动拿到新版 helper。
- **失败显式化**：如果合并上游后本地版本或协议文件与 npm 对应包不一致、或 npm 上尚未发布该版本，脚本会在打包当场报错中止，不会混入不匹配的旧二进制。
- **本地自行修改 Swift 源码的场景**：当前方案不会编译本地修改后的 Swift 代码；若后续确实需要修改并分发本地定制的 `cua-macos` Swift 原生逻辑，需要另行为自定义源码准备独立构建签名环境，或者修改本地包版本并走独立 helper 构建产物流程。
- **正式合入与发布**：当前验证成果在测试分支 `rescue/macos-cua-helper` 和测试产物 `v-harness-mac-arm64-signed-test-28` 中。确认真机验收通过后，再将代码改动合入 `main` 并按正常 `update_version.sh` 流程发布正式版本，正式版本发布时会自动在打包阶段注入 helper，走 `vos-release.yml` / `vos-publish-desktop.yml` 原有配对签名发布流程。
