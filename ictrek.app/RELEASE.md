# 版本发布流程

ViviHarness 有两条**独立**的流水线，顺序不能颠倒：

```
① 镜像 ── build_image.sh ──▶ 华为云 SWR + 飞书发布表
                                    │
                                    │ package.sh 从飞书读最新 tag
                                    ▼
② 应用包 ── update_version.sh ──▶ tag ──▶ GitHub Actions ──▶ Release + VOS App Store
```

**为什么分开**：镜像可以一天发多次（改一行网关代码就重建），应用包只在需要
更新 VOS 商店里的版本时发。应用包不烧死镜像 tag，而是打包时从飞书读最新的，
所以重发应用包不需要重新构建镜像。

## 0. 前置条件

| 项 | 位置 | 用途 |
|---|---|---|
| SWR 登录 | 构建机 | `docker login swr.cn-southwest-2.myhuaweicloud.com` |
| `~/.feishu.json` | 构建机（**不提交**） | `feishu_app_id` / `feishu_app_secret` / `feishu_spreadsheet_token` |
| `~/.feishu.components.json` | CI（由 secrets 生成） | 同上，供 `package.sh` 读取 |
| `FEISHU_APP_ID` / `FEISHU_APP_SECRET` | GitHub secrets | CI 读写飞书 |
| 发布表 ID `Htotsn3oahO1zxt73YMcaB1zn8e` | 脚本固定默认值 | 公开文档标识，不是凭据，不放入 GitHub secrets |
| `APPSTORE_IP` / `APPSTORE_TOKEN` | GitHub secrets | 推送到 VOS App Store |

飞书应用凭据不写进仓库。构建机使用可写的 `~/.feishu.json`：

```json
{
  "feishu_app_id": "...",
  "feishu_app_secret": "..."
}
```

发布表使用上述固定 ID；认证使用 `feishu_app_id` 和 `feishu_app_secret`。CI 打包优先读取 `$HOME/.feishu.components.json`。发布表 ID 不应作为认证凭据管理。

## 0.1 新机器准备

换一台构建机只需要三件事，仓库里没有对本机路径的任何依赖：

**① 装工具**

```bash
# 必需
docker            # 24+，建议装 buildx
python3           # 脚本用它读写飞书 JSON
python3 -c 'import yaml'   # 缺失时：pip install pyyaml
curl tar
```

**② 登录 SWR**

```bash
docker login swr.cn-southwest-2.myhuaweicloud.com
```

**③ 写飞书凭据**

```json
// ~/.feishu.json   （0600，不在仓库里）
{
  "feishu_app_id": "...",
  "feishu_app_secret": "..."
}
```

应用凭据由平台管理员提供。**不要从别的机器复制整个 home 目录**，也不要把它们写进仓库。

基础镜像会被镜像到 `swr.../ictrek/node:24.22.3-bookworm-slim-<amd64|arm64>`，第二台机器构建时直接拉 SWR，不再依赖 Docker Hub。首次拉不到时会自动尝试 `docker.m.daocloud.io` 等镜像源。

## 1. 发布镜像

先在本机提交并推送代码，用 rsync 同步到匹配架构构建机的 `~/dev/repos/v-harness`。所有 Git 操作只在本机运行；将完整提交哈希作为 `V_HARNESS_SOURCE_REVISION` 传入。构建输出和日志放在构建机 `~/dev/build/v-harness`。在构建机执行（amd 用 x86_64，arm 用 aarch64）：

```bash
./build_image.sh --dry-run          # 先看计划：target、tag、sheet、版本
V_HARNESS_SOURCE_REVISION=<本地完整提交哈希> ./build_image.sh --target amd --sheet AMD_with_cuda,AMD_with_mxn100
V_HARNESS_SOURCE_REVISION=<本地完整提交哈希> ./build_image.sh --target arm --sheet ARM_without_cuda,l4t,ARM_with_cuda,thor_spark,SOPHON_bm1688
```

产物：

```
swr.cn-southwest-2.myhuaweicloud.com/ictrek/v-harness:amd_YYYYMMDD
swr.cn-southwest-2.myhuaweicloud.com/ictrek/v-harness:arm_YYYYMMDD
```

行为细节：

- tag 为 `amd_YYYYMMDD`；同日第二次构建自动让位为 `amd_YYYYMMDD_2`、`_3`，
  避免覆盖飞书表里已记录的那一版
- 飞书表按 `--target` 选 sheet：amd → `AMD_with_cuda,AMD_with_mxn100`；
  arm → `ARM_without_cuda,l4t,ARM_with_cuda,thor_spark,SOPHON_bm1688`
- 服务列名固定 `v-harness`；列不存在时追加，日期行不存在时插入 A4
- `--no-push` 只构建、`--no-feishu` 不写表、`--feishu-only` 只登记已有 tag

**完成标准**：`docker manifest inspect` 能看到新 tag，飞书对应 sheet 的
`v-harness` 列当天行有值。

## 2. 发布应用包

先确认工作区干净（脚本会拒绝脏工作区），然后：

```bash
./ictrek.app/scripts/update_version.sh --dry-run
./ictrek.app/scripts/update_version.sh
```

这个脚本做四件事：

1. 从根目录 `package.json` 读取官方版本。相同前缀下递增 `.vos.<n>`，前缀变化后从 `.vos.1` 开始，并写入 `ictrek.app/VERSION`。版本号不加前导零（VOS 商店会按非法 SemVer 拒绝）。例如 `0.2.2-rc.1.vos.1` → `0.2.2-rc.1.vos.2`；同步到 `0.2.2-rc.2` 后为 `0.2.2-rc.2.vos.1`
2. 提交版本文件
3. 打 tag `vos-v-harness-v<version>`
4. push 分支与 tag

tag 推上去后，`.github/workflows/vos-release.yml` 自动：

1. 写入飞书凭据
2. 跑 `package.sh`：按 profile 从飞书读最新镜像 tag，渲染进 `app.tar.gz/.env`
3. 打 `ViviHarness_<version>_pull.tar`
4. 将同版本的 VOS 包、macOS 和 Windows 安装包及校验文件放进同一份 GitHub Release 草稿，核验后公开（tag `v<version>`）
5. 通过中央发布工作流把包提交到 VOS App Store

**完成标准**：

```bash
gh run list --workflow vos-release.yml --limit 3
gh run view <run-id> --log-failed        # 有失败时必看
gh release view vx.y.z --json assets     # 应包含 ViviHarness_x.y.z_pull.tar
```

之后在 VOS 应用商店确认版本号已更新。

### 2.1 单独测试桌面端

桌面端测试构建与 web 发布完全独立，不会触发 `vos-release.yml`，也不需要改 `VERSION`：

```bash
./ictrek.app/scripts/release_desktop.sh --dry-run
./ictrek.app/scripts/release_desktop.sh
```

脚本会打一个只匹配 `vos-desktop-v*` 的 tag 并推送，触发 `.github/workflows/vos-desktop.yml`，在 macOS arm64、macOS x64、Windows x64 上构建未签名安装包并上传为 Actions artifact。Windows 测试包下载：

```bash
gh run list --workflow vos-desktop.yml --limit 3
gh run watch <run-id>
gh run download <run-id> -n v-harness-win-x64-<run-number> -D win-x64
```

## 3. 包结构校验

发布任务以 GitHub Actions 的 `package.sh` 和发布结果为准。不要另行在本地 Mac 构建应用包。

`package.sh` 会校验：

- `manifest.yml` 的 profiles 恰好是 `amd` / `arm`，且互斥声明完整
- `docker-compose.yml` 每个 profile 都有对应 service
- 渲染后不残留 `__APP_VERSION__` 或 `${V_HARNESS_*_IMAGE}`
- Traefik 规则用 v3 的 `HeaderRegexp`（`HeadersRegexp` 会让路由静默失效）
- `routers.yml` 的 page id、iframe-src、entrypoint、embed 与约定一致
- `icon.png` 是 256×256 8-bit RGBA

## 4. 回滚

| 场景 | 做法 |
|---|---|
| 应用逻辑坏了，镜像可复用 | 把 `VERSION` 回退到上一个版本，再跑一次 `update_version.sh`（新 tag） |
| 镜像本身坏了 | 修复后重新 `build_image.sh`，得到新 tag，再发应用包 |
| 只想让某个租户回退 | 改该用户 unit 的镜像 tag 并重启实例，不影响其他用户 |

镜像 tag 不可变：同一天重发会得到 `_2`、`_3` 后缀的新 tag，不会覆盖旧 tag，
所以回滚永远有据可查。

## 5. 组件与文件对照

| 文件 | 谁写 | 谁读 |
|---|---|---|
| `ictrek.app/VERSION` | `update_version.sh` | `package.sh`、CI |
| `ictrek.app/src/manifest.yml` | 手写 | `package.sh` 渲染 |
| `ictrek.app/src/docker-compose.yml` | 手写 | `package.sh` 渲染镜像变量 |
| `ictrek.app/src/icon.png` | `scripts/gen-icon.mjs` | `package.sh` 校验 |
| `ictrek.app/dist/*_pull.tar` | `package.sh` | CI 上传 Release |
| 飞书发布表 | `build_image.sh` | `package.sh` 读 tag |
