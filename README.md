# DeepSeek Harness

English | [中文](README.zh.md)

DeepSeek Harness (`dsh`) is an open-source agent harness developed by [DeepSeek AI](https://deepseek.com).

It is built on an **everything-is-a-plugin** architecture and powered by [Cordis](https://github.com/cordiverse/cordis), whose design is described in [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512).

Documentation: [https://deepseek-harness.github.io/deepseek-harness/](https://deepseek-harness.github.io/deepseek-harness/)

## Developer preview

DeepSeek Harness is in _developer preview_ and iterating rapidly. **THERE WILL BE COMPATIBILITY-BREAKING CHANGES.**

Review the [safety notice](SAFETY.md) before running the project.

## Run

### Run from `npm`

Install `Node.js`, then run:

```sh
npx @deepseek-ai/dsh web
```

The command starts the Web UI at `http://127.0.0.1:3080` by default and opens it in the default browser for a local launch. An SSH launch only prints the host URL because the SSH client or editor owns the local forwarded address. Pass `--no-open` to run the server without opening a browser. See [Web UI guide](docs/user/guide/index.md).

### Run from source

To run from a repository checkout:

```sh
git clone https://github.com/deepseek-ai/deepseek-harness.git
cd deepseek-harness
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` prepares the repository artifacts. `pnpm dsh web` uses those built artifacts without rebuilding.

## Community and support

- Submit feedback or bug reports through [GitHub Discussions](https://github.com/deepseek-ai/deepseek-harness/discussions).
- Add the [`dsh-plugin`](https://github.com/topics/dsh-plugin) topic to your plugin repository for discoverability.
- Join <a href="https://discord.gg/4MrtZUhpxg">DeepSeek Harness Discord community</a>.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Development

Start with the [development guide](docs/development.md) and [architecture documentation](docs/architecture.md).

`pnpm run dev:web` builds, serves, and rebuilds client bundles on source edits in one terminal, and `make help` lists the matching Make targets for Web and Desktop; the guide's application commands section owns the full table.

For agents, follow [AGENTS.md](AGENTS.md).

## Citation

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## License

[MIT](LICENSE)

Third-party dependencies and their licenses are disclosed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

VOS images ship the repository's pinned pnpm. The build verifies it can run offline as both the gateway and a non-root user.

VOS administrators can confirm a stop of an eligible old container by its full ID from a Full access (VOS operations) conversation. Refresh inventory to check the result before restarting the current app.

For VOS operations, use the application ID from inventory for status or restart. A repair proposal awaits confirmation and reports `executed: false`. If a proposal already exists, HTTP 409 `confirmation-pending` includes its `action`, `id` and remaining `expiresIn` in seconds. Confirm or cancel in the conversation. An expired or consumed confirmation returns 409 `confirmation-unavailable`. A Docker ID sent to application status returns 400 `app-id-required`; use inventory for container state or logs for its output.

### Host management

A VOS system administrator opens a conversation, selects **Host management**, and confirms **Enable host management**. The Agent can then list host Docker containers, read their recent logs and propose starting, stopping, restarting or removing a container by full ID. Review each proposed target in the conversation before confirming. Removal requires a stopped container and preserves volumes. Select **Turn off host management** to end access early. The grant expires after 30 minutes and is checked against the administrator role and the VOS browser session on each call. See Settings → API documentation.

The VOS operations permission label in the composer follows the active interface language, including when the language changes in an existing conversation.

### Batch cleanup

Ask the Agent to collect all cleanup targets in one proposal. The confirmation window follows the VOS interface language and lists every target. Select **Confirm this operation** or **Skip** once for the batch. The result shows which objects were removed. VOS operations accepts recognized retired containers in `created` or `exited` state. The API reference describes batch limits and errors.

### VAI build notifications

GitHub Actions reports new VAI product builds to the VAI Feishu group using repository secrets `FEISHU_APP_ID`, `FEISHU_APP_SECRET` and `VAI_FEISHU_CHAT_ID`. Failures include job and step details when available, plus a link to the run. VOS store publication is reported separately by vos-publisher.

For image builds, sync `.github/vai_notify.py` with the source and install Python 3. The build host uses `~/.feishu.json` and resolves the unique VAI group unless `VAI_FEISHU_CHAT_ID` is set. Notification failures preserve the build exit code. Covered scripts: `build_image.sh`.

ViviBot 设置 → Console 可自愿登记本机、刷新同账号设备及退出解绑，依赖 Console 设备接口。OpenBot 可单独刷新本人在当前组织连接的服务，标记已撤销项，不导出邮箱凭据。

In ViviBot settings, use Console to register this computer, refresh devices or sign out and unregister. This requires the Console directory API. OpenBot independently lists personal service connections and revocations for the selected organization without exporting mailbox credentials.

For DSH 0.4.0-rc.1, the bundled Media Desk 2.7.2 manifest adds this exact runtime to the supported range on desktop and VOS. Recheck the host and browser plugin tests before changing either pin. New VOS voice profiles default to V-Voice through V-Scheduler. Explicit provider choices remain available.

桌面和 VOS 对自媒体工作台的兼容调整仅适用于当前固定版本组合。VOS 新配置默认通过 V-Scheduler 使用 V-Voice，仍可手动选择语音服务。

从侧栏进入 ViviBot，先选「运行位置」，再选「模型」。选择侧栏已保存的 NAS 账号后可加载 V-Scheduler 对话模型与该账号配置的 ViviBot 服务。「管理主机」使用 VOS 用户名和密码。右上角「连接器」管理当前桌面 OpenBot 组织的个人授权，完成授权后返回验证。此插件支持远程服务，不会调用本机 DSH 模型。

Open ViviBot in the sidebar. Choose **Run on**, then **Model**. A saved NAS account lists its V-Scheduler chat models and configured ViviBot services. Use **Manage hosts** for VOS username and password sign-in. **Connectors** manages personal grants for the desktop OpenBot organization. Return after consent to verify access. This plugin targets remote services and does not run a local DSH model.

### ViviBot · OpenBot

In ViviBot, open Connectors. Search for an app, connect it and verify consent after sign-in. Use Bots to pin or unpin a bot, Needs you to inspect a pending request, and Artifacts to preview content as text. Check the tool, account, target and scope before confirming. Always allow saves a rule. These actions require an authorized OpenBot connection. Local VOS chats do not.

在 ViviBot 中打开「连接器」，搜索应用并连接，登录后返回验证。进入「机器人」置顶或取消置顶，在「待审批」查看请求，在「成果」预览文本。确认前核对工具、账号、目标和授权范围。「始终允许」会保存规则。这些操作需要已授权的 OpenBot 连接，本地 VOS 对话无需绑定。

In the ViviBot sidebar, select OpenBot and open connection settings. Load conversations, search loaded names, or load more pages. Pinned conversations appear first. Leave the key blank to reuse the saved credential for the same server and organization only. The sidebar helpers come from CopilotKit/OpenBot via [ViviBot](https://github.com/ictrektech/ViviBot/tree/main/upstream/openbot).

在侧栏进入 ViviBot，选择 OpenBot 并打开连接设置。加载对话后可按名称搜索，置顶优先，还可以继续加载。仅同一服务器和组织可留空复用已保存的密钥。

### Desktop control safeguards

Open MiniSkydive / Freefall settings, select an engine, check the model and speech destinations, and confirm launch. On Mac, open the floating bar’s More menu. Read Selection adds focused accessibility text to the draft. Recognize Window Text uses local OCR on macOS 14 or later and requires one visible normal window of the front app. Review the first 4,000 characters before sending. These commands need Accessibility, OCR also needs Screen Recording. They are disabled while listening. Use only on non-sensitive windows. The engine's ordinary screen sharing is independent.

Stop on App Switch and Stop on Manual Input are optional for this control session. The former stops the helper on an application change. The latter requires Input Monitoring and reacts to detected physical key presses, mouse clicks and scrolling outside the helper. They cannot undo an action already dispatched and do not restrict capture to one app. Session Activity shows recent safeguard and import notices without captured content. The square Stop button ends control. The Freefall live voice command uses the engine’s existing provider consent and availability checks. No new desktop control endpoint is exposed.

### ViviBot workspace · 工作区

在 ViviBot 左侧切换对话、服务、应用、云电脑和设备。可独立建立会话的连接支持新建、搜索和恢复对话。未发送的草稿按会话分开。固定绑定的 NAS 对话沿用远端历史。回答支持 Markdown 排版。

Use the ViviBot sidebar to switch between chats, services, apps, cloud computers and devices. Search and resume chats where separate sessions are supported. Each chat has its own draft. Fixed NAS conversations follow remote history. Answers render Markdown.

## ViviBot connectors

On desktop, use + Gmail or + Outlook to sign in. Successful sign-in adds the mailbox to sidebar Mail. Gmail requires the Google desktop OAuth client in ~/.config/viviagent/google-desktop.json or an app password through Mail. VOS has no Mail sidebar.

Open ViviBot → Apps → Connectors. For a direct connection select a service, enter an account label and a service access token with read permission, then verify and add. Preview shows recent repository or file names, mail labels or folders, calendar names, channels, teams, page links, assigned issues or companies. Choose Insert into draft to review what will be sent. For remote tools, search MCP Registry or enter a trusted HTTPS Streamable HTTP URL. Only enter a Bearer token for the intended server. Preview lists tools. Review the schema, enter a JSON object and confirm the exact server, tool and arguments. A call can change data or incur fees. Check the service before retrying a timeout.

Sync connection to Console shares the label, provider and MCP address where applicable. Never include secrets in labels or URLs. Other devices need a working Console connections service and a short-lived grant or fresh authorization. Disconnect separately on the device and in Console. Revoke provider access at the provider. Direct connections work independently of OpenBot. In OpenBot, open All connectors to search the organization’s available directory and add an app with permission. An API key option there still uses the organization's integration provider.

In desktop ViviBot → Apps → Connectors → Public tools, choose Microsoft Learn, DeepWiki, Context7, Cloudflare Docs or grep.app. Check the HTTPS address, verify, then preview tools and confirm your query. No OpenBot account or token is required. Only these exact public URLs can use synthetic proxy DNS without a token. Custom servers still require a public address. Removing a local connection stops further calls through it. The public API is unchanged.

### ViviBot · Streaming replies / 流式回复

ViviBot displays incoming answer text while a supported chat model is generating. Tool calls and reasoning can delay the first words. When a service provides only finished messages, ViviBot shows the final answer when available. Check the original conversation before resending interrupted work.

支持流式输出的模型会在 ViviBot 对话中逐段显示正文。思考或调用工具期间可能暂时没有正文。仅提供完整消息的服务会在生成结束后显示结果。连接中断时请先检查原会话，避免重复发送。

### ViviBot · Direct chat / 仅模型对话

On desktop, choose **Run on → Direct chat only**, select Token Mesh or OpenCode Zen under **Provider**, then open settings to load models with your API key. These providers also appear in the local model picker. Selecting one switches to a separate chat without local agent tools. Return to the local agent to resume its draft. The public API is unchanged.

在桌面版选择「运行位置 → 仅模型对话」，在「模型服务」中选择 Token Mesh 或 OpenCode Zen，然后打开设置，用自己的 API 密钥加载模型。也可从本机模型列表选择这两项。直连会打开独立对话，无法调用本机工具。切回本机助手可恢复原草稿。公开 API 没有变化。


### ViviBot · VOS

在桌面端选择「运行位置」中的具体 VOS 主机，或在 VOS 和 VAI 空间的 ViviBot 中选择 OpenChamber 或 V-Scheduler，点击「主机应用」。当前账号可直接查已安装应用、算力节点、调度任务、V-Office 文件、Image Studio 任务和结果、HybRAG 知识库。也可以在已连接的对话中输入「查看算力节点」或「这台 VOS 上安装了什么」。列表不交给模型整理。普通模型对话仍会附带主机信息。写入时选「新建文档」，核对主机、文件名和正文后点「确认创建」。仅新建 .md 或 .txt 文件，不覆盖同名文件。没有权限请检查当前主机账号。未确认保存时，请先查询文件，避免重复提交。 沿用各应用现有 VOS Bearer 接口，配对令牌不可用。列表显示最多 100 条，任务按服务默认页返回。正文最多 64000 字符，UTF-8 二进制传输，校验返回的名称和字节数。

On desktop, select a saved VOS host under Run on. In ViviBot on VOS or in VAI Space, choose OpenChamber or V-Scheduler. Open Host apps to check installed apps, compute nodes, scheduled tasks, V-Office files, Image Studio jobs and outputs, or HybRAG knowledge bases as the current user. In a connected chat, try “List compute nodes” or “What is installed on this VOS?”. Direct lists bypass model processing. Ordinary model conversations still include host context. Choose New document, review the host, filename and body, then Confirm creation. Only new .md or .txt files are allowed. Check the host account if access is denied. If the outcome is unknown, check Office files before retrying. Uses existing app APIs with the VOS user bearer, without paired device access. Up to 100 rows are shown. Tasks use the service default page. The UTF-8 binary body is limited to 64,000 characters. Name and byte count are checked against the response.

GET /v1000/app/list?page=0&page_size=100 · GET /api/com.ictrek.v-scheduler/scheduler/api/v1/{nodes,tasks} · GET /api/com.ictrek.v-office/api/v1/files · GET /api/com.ictrek.image-studio/api/v1/{jobs,outputs} · GET /app/com.ictrek.hybrag/api/v1/knowledge-bases · PUT /api/com.ictrek.v-office/api/v1/files/{name}?if-match-token=new
