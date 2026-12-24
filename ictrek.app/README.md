# v-harness VOS application notes

English | [中文](README.zh.md)

> The VOS application identifier is `com.ictrek.v-harness`.

## Brand assets

`assets/icon-master.png` is the confirmed gradient rounded-square icon; `assets/mark.svg` is the dark vector mark on a transparent background. The installer icon is exported as a 256×256 RGBA PNG with `node ictrek.app/scripts/gen-icon.mjs` (requires ImageMagick). The image also builds the shared UI components, dynamic plugins, and Web entry, applying the brand override to both new and existing users. Original copyright and third-party license notices remain.

## Application form

- Single container: gateway + one `dsh --profile web` process per user
- The gateway handles VOS OIDC Fastpath sign-in, sessions, reverse proxying, and instance lifecycle
- Each user gets a separate `vh-xxxxxxxx` OS account, `DSH_HOME`, and workspace
- User isolation does not use containers; the boundary is the OS account plus file permissions

## Plugin installation

The 12 preinstalled plugins and their versions are pinned by the [image configuration](../gateway/agent-plugins/registry-plugins.json). Users see preinstalled plugins under Sidebar → Plugins and check their running state under Settings → Built-in plugins. The plugin marketplace defaults to the Global download region and standard npm installs use the official registry; this can be changed in marketplace settings. OpenMotion, Billion Context, voice input, the custom plugin index, automatic authorization review, and change requests and worktrees are enabled by default; only ModSearch is disabled by default. On first launch, existing users lose DS Bot and its settings entry while plugin data is kept.

## VOS authentication

- `manifest.yml` declares `oauth2.client` (public client + PKCE S256)
- VOS 1.1+ injects `window.vos_platform.api.v1000.oauth2` into the same-origin iframe
- With no session, the gateway returns a bootstrap page that silently completes authorize/token and POSTs `/__vh/auth`
- The gateway validates the token with VOS `/v1000/oauth2/userinfo`, then issues its own `vh_session`

**Note**: VOS userinfo returns HTTP 200 even for an invalid token, with an error envelope such as `{"code":10001,...}` in the body. The gateway must check `code`, not just the status code.

## Users and data

On first sign-in, the tenant working directory is used as the base for the default workspace; it does not depend on desktop Documents/XDG services, which do not exist in the container. Existing workspaces are neither renamed nor migrated.

On a new user's first launch and an existing user's first launch after upgrade, the gateway syncs the preinstalled plugins and their dependencies into each Web profile. The DSH runtime is `0.2.2-rc.3`. See the [Chinese usage guide](src/README.zh-CN.md) and the [English usage guide](src/README.en.md).

| Path | Purpose |
|---|---|
| `/data/users.json` | User table (subject, namespace, uid, port) |
| `/data/users/<namespace>/` | All data for that user, 0700, owned by `vh-xxxxxxxx` |
| `/data/users/<namespace>/.dsh/` | `DSH_HOME`: profiles, sessions, credentials |
| `/data/users/<namespace>/.agents/` | `DSH_AGENTS_HOME`: skills, AGENTS.md |
| `/data/users/<namespace>/workspace/` | Agent work root, prefilled with `日常/` |
| `/data/logs/<namespace>.log` | stdout/stderr for that instance |

Directory names come from `sha256('vos-oidc\\0' + sub)`, **not the username**: two VOS accounts can resolve to the same display name.

`uid` and the port are assigned on first sign-in and written to `users.json`; they never change afterwards. After a container rebuild, `entrypoint` recreates the OS accounts from the table, so files in the volume never become unowned.

## Installation configuration

- `VOS_OIDC_USERINFO_URL`: VOS userinfo address, default `http://172.17.0.1:8105/v1000/oauth2/userinfo`
- `SESSION_TTL_MS`: gateway session lifetime, default 12 hours
- `V_HARNESS_MEM_LIMIT` / `V_HARNESS_CPU_LIMIT`: resource limits for the whole container

## Build and release

```bash
V_HARNESS_SOURCE_REVISION=<本地提交完整 SHA> ./build_image.sh --target amd --sheet AMD_with_cuda
V_HARNESS_SOURCE_REVISION=<本地提交完整 SHA> ./build_image.sh --target arm --sheet ARM_with_cuda
./build_image.sh --dry-run             # 只看计划
./build_image.sh --no-feishu           # 不写飞书
```

The Node 24 base images are uploaded to ictrek SWR per architecture, tagged `node:24-bookworm-slim-amd64` and `node:24-bookworm-slim-arm64`.

Images: `swr.cn-southwest-2.myhuaweicloud.com/ictrek/v-harness:<amd|arm>_YYYYMMDD`. Repeated builds on the same day update the same tag with no custom suffix. The remote builder only builds code synced by rsync; it does not run Git.

Package validation reads the full archive directory before checking required files; the outer archive must contain only `app.tar.gz`.

After both architecture images are pushed and written to Feishu, run `./ictrek.app/scripts/update_version.sh` locally. The prefix follows the official version synced in the root `package.json` exactly, with suffixes incremented as `.vos.01`, `.vos.02`; when the official version changes, counting restarts at `.vos.01`, for example `0.2.2-rc.1.vos.01`. Use `--dry-run` to see the next version; the original `patch` argument still works. Packaging and CI validate versions by the same rule. GitHub Actions resolves the V-Scheduler dependency version from the latest published Release, generates the installer, and publishes it to GitHub Release and the VOS app store; a failed app-store publish fails the workflow. Release notes use commits from the fork mainline; merge commits and local changes are retained when upstream is merged.

Before release, run `scripts/verify_runtime.mjs` on the build machine in a separate container: mount the file read-only into a container with `node` as the entry point, keep Compose's `SYS_ADMIN`, `SYS_PTRACE`, and security_opt, and do not mount the real `/data`. It verifies the browser remote interface, a real tenant instance starting, a simulated VOS sign-in, and reverse proxying of the home page. Model settings still need to be selected and reopened for verification on the VOS page.

## Known limitations

- `Settings → Models` lets you select V-Scheduler models, add third-party model providers, or use a custom model API. V-Scheduler requests use the VOS identity; personal models use credentials saved for the current tenant. V-Scheduler is an optional dependency. Both kinds of models can be the default for new conversations. Text-only completion models do not support tool calls.

## API usage

The `Settings → API documentation` section includes VOS OAuth2 login, sessions, jobs, and events. [Chinese API documentation](../gateway/pages/api-zh.md) · [English API reference](../gateway/pages/api-en.md)

## VOS operations

Open `Account menu → Settings → VOS operations`; the current VOS system administrator clicks `Authorize diagnostics`. Each authorization lasts 15 minutes and can be ended early by leaving diagnostics. Other roles receive a permission prompt.

- On a startup failure, check the application's status, recent errors, and VOS workflow first, then open the last 150 lines of logs for the corresponding main-stack container. The log cap is 512 KiB; an unreadable log driver or a response over the cap reports an error.
- Enter a host port to find the container and protocol behind a published Docker port. Host processes, host-network listeners, and unpublished ports are not listed.
- The container inventory marks the corresponding application version. Only containers that are recognizable, belong to an application still installed on this machine, have a version different from the current installation, and have exited can be cleaned up. Removing a container deletes its writable layer and keeps volumes. Tagged images with no container references are for investigation only; only images with no tag, no digest, and no container reference can be cleaned up.
- When restarting an application or cleaning up an object, check the application ID, container ID, or image ID shown in the preview, then enter the full ID to confirm. A preview is valid once within 60 seconds and must be requested again when the target changes. The restart is executed by VOS and shows a job id once accepted.

A VOS system administrator can select `Full access (VOS operations)` in a conversation to diagnose directly. When the Agent proposes a restart or cleanup, the conversation shows the exact target and asks the administrator to confirm. The conversation continues to use the workspace sandbox. Supported operations are listed under `Settings → API documentation`.

## Built-in PGV skill

After starting PGV on the same VOS device, enter `/pgv` in a conversation. Use the service credentials already authorized for the workspace. If you override `VH_NET_ALLOW_HOSTS`, keep `pgv,pgv-redis,pgv-viewer` in deployments where PGV access is intended. Restart the tenant runtime after a PGV container address changes. See the [skill instructions](../skills/pgv/SKILL.md).

Start PGV on the same VOS device, then use `/pgv` with the workspace's approved service credentials. If you override `VH_NET_ALLOW_HOSTS`, include `pgv,pgv-redis,pgv-viewer` where PGV access is intended. Restart the tenant runtime after a PGV container address changes. See the [skill instructions](../skills/pgv/SKILL.md).

ModelInfer DeepSeek V4 chat models auto-discovered by V-Scheduler support `off`, `low`, `high`, and `highest` in the conversation model picker. The default is `high`. They use the existing conversation model catalog and Chat Completions endpoint, sending `reasoning_effort: "none"` or `reasoning_effort: "high"` respectively.

This release is based on DSH 0.2.3-alpha.2. The MCP/Skills plugin for the preinstalled OpenMotion local app 0.2.1 is enabled by default. View nodes and application backends under `Settings → VOS operations`, then open V-Scheduler node management or the Image Studio deployment page. Conversations can use the built-in Image Studio skill for node management, backend deployment, and model transfer registration. See the package's Chinese and English READMEs for persistence paths and the full workflow.


## Default-enabled voice and experimental features

OpenMotion, Billion Context, and voice input, the custom plugin index, automatic authorization review, and change requests and worktrees under `Plugins → Installed → Experimental plugins` are all enabled by default. ModSearch remains disabled by default.

Voice input defaults to **V-Voice · V-Scheduler**, reusing the ASR models already enabled in V-Voice; recognition requests go through V-Scheduler's user permissions and resource scheduling. The v-harness release image does not include the local SenseVoice plugin or its sherpa-onnx native dependencies, and does not download or load a local recognition model. Install and start V-Voice and V-Scheduler first, and prepare an ASR model in V-Voice. Then allow the microphone, choose the input device and recognition language on the voice input details page, record in the conversation composer, check the transcript, and send the message. If the service is not ready, check the V-Voice model and scheduling resources, then retry; refresh v-harness if the sign-in has expired. Upgrades migrate the previous local SenseVoice selection to this service and keep the old model files.

Open the `Recognition service / compute node` dropdown under `Plugins → Installed → Voice input`. `V-Voice · V-Scheduler` uses automatic routing; `V-Voice · <model> · <node>` options with a model name and node ID use the deployment and executor registered on that node. An administrator must prepare the backend and model in V-Voice first; click `Refresh compute nodes` before selecting. The choice is saved per account and fixed when recording starts; if the node fails or the execution location does not match, that recognition fails and does not switch to another node. Refresh and select an available item, then record again. Node features require a matching version of V-Scheduler to provide `/api/v1/voice/compute/placements` and `/api/v1/voice/compute/transcriptions`; older versions only show the automatic service.

Git, GitHub CLI (`gh`), and GitLab CLI (`glab`) required by change requests and worktrees are installed in the image. Accessing private repositories still requires signing in to the corresponding account in the current tenant; enabling the custom plugin index does not add index sources automatically. Enabling automatic authorization review by default only makes that access mode available and does not change the access mode of existing conversations.

Speech transcription uses the existing `speech/catalog`, `speech/configure`, `speech/prepare`, and `speech/transcribe` Remote protocols; microphone audio is not automatically submitted as an Agent message. The paths, authentication, request, and event formats of the public conversation API v1 are unchanged.

## Using OpenMotion

Steps:

1. Select a workspace in v-harness and confirm the toggle is on under `Plugins → Installed → openmotion-dsh`; if a restart prompt appears, restart the workspace as instructed.
2. Say `Open the template library with OpenMotion` in the conversation, or describe the animation's topic, duration, aspect ratio, and style. After the Agent calls the plugin, click the preview/Studio link it returns; opening only the plugin detail page does not open the editor. Preview links are accessible only to the current VOS account; keep the full path, parameters, and `#` fragment, and refresh the workbench before reopening if the sign-in has expired. If the reply contains only a plain-text path, ask the Agent for a clickable Markdown link, or open OpenMotion from the `Services` panel. Assets and APIs for the template library and project UI are loaded through the same preview service; refreshing keeps the original link.
3. Check the frames and timeline in the preview, then request changes in the conversation; preview first, then confirm the export. When generating images, video, soundtracks, or voice-over assets, configure the corresponding providers using OpenMotion's guidance first.
4. After confirmation, ask the Agent to export MP4 and save the project, assets, and finished video in the workspace. The project directory is `$HOME/workspace/OpenMotion`; download from the returned file links or back them up separately.

Ready to copy: `Make a 10-second, 16:9 product intro animation with OpenMotion, start with text and geometric shapes, give me a storyboard and an openable preview; export MP4 only after I confirm, and save the project and video in the workspace.`

The v-harness manifest declares only V-Scheduler, not V-Voice, Image Studio, or other application dependencies. Calling those applications' APIs is an on-demand integration: if they are not installed, only the corresponding feature is unavailable and v-harness installation, upgrade, or personal model use is not blocked. This change only adjusts installation constraints and does not change feature API requests or responses.

## Store publication via Console

After the GitHub release, the separate `appstore` job uses V-Scheduler's pinned publisher. Restrict the `vos-appstore` environment to the trusted release branch and this app's trigger tags. Set the direct asset manager origin `VOS_APPSTORE_URL` (scheme, host and port only) and the Console login `VOS_CONSOLE_USERNAME` and `VOS_CONSOLE_PASSWORD` in that environment.

The job verifies the GitHub digest and manifest ID `com.ictrek.v-harness`, publishes to `apps-prod` on `stable` via OIDC, then checks the version and downloaded bytes. If publication fails, check the store before retrying only the failed job. Existing versions are never overwritten.

### Resume a paired release

If signing fails after all four packages have built in a manual main-branch VOS release, run `gh workflow run vos-publish-desktop.yml -R ictrektech/v-harness --ref main -f build_run_id=RUN_ID -f intel_signing=true` to sign both Mac installers on Intel runners. Use the original run ID while its artifacts are available and the package version is unchanged. Recovery publishes the original build commit and requests store publication after digest verification. Omit the Intel option to use ARM runners.

## Immediate VOS publication

The release workflow submits the release digest to the central publisher and waits for the stable download to match the packaged bytes. Check the appstore job for the delivery link. If it fails, retry the failed job for the same release. Developers need no local dispatch credentials or central repository access.
