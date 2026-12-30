# ViviHarness

ViviHarness is part of the ViviAgent family, alongside ViviPi, ViviChamber and ViviCode.

During upgrades, keep app storage and select `amd-cpu` for `amd` or `arm-cpu` for `arm`. Supply the new `profiles` explicitly when using the VOS API. Select the matching old Profile on rollback. Application APIs stay the same.

VOS versions follow the official DSH version with a `.vos.<n>` revision suffix, such as `0.4.0-rc.1.vos.1`. The revision increments for each release using the same upstream version and restarts at `.vos.1` when the upstream version changes. Revisions never use leading zeros because the VOS store rejects them as invalid SemVer.

A multi-user agent workspace. Every user has independent sessions, a private
workspace, and private deliverables.

## Offline startup

Once installation has completed and the images are present locally, booting or restarting the app offline reuses those images without contacting the external registry; on cold boot Docker recreates the runtime directory without waiting for the platform to create it first. Cloud models and missing images or weights still require the relevant network.

## Usage

1. Open ViviHarness in VOS. There is no separate sign-up or sign-in: the platform
   identity is adopted automatically.
2. Create a session and describe the task.
3. The agent reads and writes files in your workspace; deliverables land in
   `workspace/日常` or a project directory you create.

## Notes

- Each user runs in a separate process under a separate OS account. No user can
  read another user's sessions, files, or credentials.
- The file drawer only shows your own `workspace/`; hidden files are not
  downloadable.
- Open Settings → Models. Pick a V-Scheduler or personal model as the default for new conversations. V-Scheduler uses your VOS identity. Text-only completion models reply without tool calls.

### Use your own models

You can run ViviHarness with a personal provider. V-Scheduler is an optional dependency.

The ViviHarness installation manifest declares only V-Scheduler. V-Voice, Image Studio and other API integrations are not app dependencies. Install those services when using their features; their absence does not block ViviHarness installation, upgrades or personal models. This changes installation constraints only; feature API requests and responses are unchanged.

1. Open Account menu → Settings → Models → Add model provider.
2. Select **Third-party model provider**, choose a provider from the catalog, enter your API key and save. For a self-hosted or compatible endpoint, choose **Custom model API**, enter a provider ID, base URL, protocol, model IDs and any required key, then save. The endpoint must be reachable from ViviHarness.
3. Under **Default model for new conversations**, select your personal model. To switch in the current conversation, use the model menu at the bottom right of the composer. Existing conversations keep their selected models. If your provider is missing, refresh the catalog and check the endpoint, protocol, model IDs and credentials.

## Built-in plugins

Open Plugins in the sidebar to find the preinstalled bundles. Open Settings → Built-in plugins to check their runtime status.

- **Context** (`dsh-context@0.87.2`). Open Context in the conversation's right sidebar to inspect usage, composition and compaction history. [Usage guide](https://github.com/bowenliang123/dsh-context)
- **Image Gen** (`dsh-image-gen@0.12.3`). Configure a provider and its credentials in the plugin settings, then ask for an image generation or edit in a conversation. [Provider configuration](https://github.com/shanliuling/dsh-image-gen)
- **ModSearch** (`@liustack/modsearch@5.10.19`). In **Plugins → Installed**, enable the bundle. Open its settings, select a search engine, add a key if the engine requires one, then ask the agent to search the web. While enabled, ModSearch handles the workspace profile's web searches. [Engine setup](https://github.com/liustack/modsearch)
- **Billion Context** (`billion-context@0.1.219`). Enabled by default; start a conversation directly. It runs context management through a proxy inside your tenant. To return to the standard DSH compaction workflow, disable the whole bundle from the same page. [Upstream usage guide](https://github.com/ranxianglei/billion-context)
- Billion Context starts enabled; ModSearch starts disabled. If the app prompts for a restart after enabling or disabling a bundle, click **Restart** and wait for ViviHarness to reopen.
- **Mnemon** (`dsh-mnemon@1.0.8`). Open Memory System to inspect memory views and storage settings for your workspace. Follow the provider's instructions to connect an external memory space. [Usage guide](https://github.com/omdsh-dev/dsh-mnemon)
- **Skills Manager** (`@michengai/dsh-skills-manager@1.5.5`). Open Plugins → Skills Manager to browse and manage skills in your tenant. [Usage guide](https://github.com/MichengAI/dsh-skills-manager)
- **Agent teamwork**. Select a workspace and open a top-level conversation in ViviHarness. Click the model and reasoning-level button at the bottom right of the composer, select **Agent teamwork**, then turn on **Enable agent teamwork**. The switch starts off in new conversations and applies to the current top-level conversation. Describe the work to divide, then click **Show session panel** in the conversation header to see **Subagents** and **Shared tasks**. Turning off teamwork after a model request requires confirmation.
- **Agent Teams** (`@nanmicoder/dsh-agent-teams@0.1.31`). In a workspace conversation, enter `/agent-teams` and describe a task, or explicitly ask for Agent Teams. Review and approve the plan, then open the team panel to track member progress. Use a model that supports tool calls. [Usage guide](https://github.com/NanmiCoder/dsh-agent-teams)
- **Media Desk** (`dsh-media-desk@2.7.2`). Sign in to VOS, open ViviHarness, and select Media Desk in the sidebar. Add a note under Ideas, then open the card to generate a script, title, cover, illustrations, and storyboard. Schedule the draft in Calendar and enter or import metrics in Review. Drafting uses the ViviHarness default model unless you select another in Media Desk. For images, configure an image provider or select an available subscription image tool in Media Desk settings and generate a test image. You can explore with sample data or clear it before adding your own. [Upstream usage guide](https://github.com/woniuniuniu/dsh-media-desk/blob/main/README.en.md)
- **IM Bot** (`@xmanrui/dsh-im@5.14.1`). Open Settings → IM Bot, choose a channel, and follow its QR code or credential setup. Assign a workspace and model, set conversation access, then send a test message from the chat app once connected. If the connection fails, check platform permissions, credentials, and network access. [Upstream channel guide](https://github.com/xmanrui/dsh-im)
- Plugins run in the signed-in VOS user's isolated environment. Media Desk's `/media-desk/*` routes serve its own browser UI and ship with the plugin. IM platform connections are managed by each channel adapter. If several channels report an initialization error, expand **Diagnostic details** and give your administrator the reference ID to check the installed version and startup logs. The public Agent API v1 is unchanged.
- **MCP Connector** (`dsh-mcp-connector@0.2.136`). Open MCP Connector from Plugins, add a server, then check its connection and tool list.
- **Plugin Market** (`dshmarket@1.88.11`). Plugin Market defaults to the Global download region. Standard npm installs use the official registry. Change the download region in Plugin Market settings.

### Assign roles in Agent Teams

Specify the members to create, their responsibilities, task dependencies, and when to start in the conversation. After the draft appears, click **View team** in the conversation header or in the team card below the reply to open **Team workspace**. You can review the draft there before launch. Once the team starts, check assignments in the member list, select tasks in the dependency graph to see their owners and prerequisites, and track completion in the progress summary. In the draft, you can update existing members' roles and models and add, edit, or remove tasks. To add members or revise the division of work, select **Return to chat & revise** and describe the changes. Save the draft, select **Approve & Run**, then select **Confirm launch**. After the team starts, request changes to assignments in the conversation.

> Create an Agent Teams team. Member A analyzes requirements and writes acceptance criteria without editing code. Member B implements the change after A finishes. Member C independently reviews the implementation and tests after B finishes. List the members, tasks, and dependencies in a draft plan. Wait for my approval before starting.

Open **Settings → API documentation** for VOS OAuth2 authentication, session creation, task submission, reading results and handling errors.

## VOS operations

Open Account menu → Settings → VOS operations. The signed-in VOS system administrator selects **Authorize diagnostics** to start a 15-minute session. Use **End diagnostics** to close it early. Other roles see a permission error.

- For a startup failure, check the app state, latest error and VOS workflow, then open the latest 150 lines from the relevant main-stack container. Logs are capped at 512 KiB. Unsupported log drivers or oversized responses return an error.
- Enter a host port to find the container and protocol associated with a Docker published port. The list excludes host processes, host-network listeners and unpublished ports.
- The container list shows the associated app version. Cleanup is available for identifiable main-stack containers in created or exited state of a different version of an app still installed on this device. Removal deletes the container's writable layer and keeps volumes. As a system administrator, select **Full access (VOS operations)** and ask the Agent to clean up unused Docker images, including tagged images. Review the full image IDs and tags, then confirm or skip. The gateway rechecks container references and reports Docker deletion conflicts. If the conversation lacks VOS operations access, the Agent directs a VOS system administrator to Full access (VOS operations). The shell only lists the current tenant’s Docker resources. See Settings → API documentation for details.
- To restart an app or clean up an object, review the preview and click Confirm this operation or Skip. A preview is valid once for 60 seconds. If the target changes, preview it again. VOS runs the restart and the console shows the accepted task ID.

A VOS system administrator can select **Full access (VOS operations)** in a conversation to diagnose directly. When the Agent proposes a stop, restart or cleanup, the conversation displays the target and asks for confirmation. The workspace sandbox remains active. See Settings → API documentation for supported operations.

If an old VOS app container holds a port or a runner lock, select **Full access (VOS operations)** and ask the Agent to inspect the app. For an eligible container, review **Stop old container**, click Confirm this operation or Skip. Refresh inventory before requesting a restart of the current app or a separate cleanup of the stopped container. The stop preserves the container and its data. The `stoppable` flag applies to recognized running or restarting containers from a different version of an installed or stopped VOS app other than ViviHarness. The gateway rechecks the installed version and installation ID before stopping. A stale or ineligible target returns 409 `target-changed`.

For VOS operations, use the application ID from inventory for status or restart. A repair proposal awaits confirmation and reports `executed: false`. If a proposal already exists, HTTP 409 `confirmation-pending` includes its `action`, `id` and remaining `expiresIn` in seconds. Confirm or cancel in the conversation. An expired or consumed confirmation returns 409 `confirmation-unavailable`. A Docker ID sent to application status returns 400 `app-id-required`; use inventory for container state or logs for its output.

### Host management

A VOS system administrator opens a conversation, selects **Host management**, and confirms **Enable host management**. The Agent can then list host Docker containers, read their recent logs and propose starting, stopping, restarting or removing a container by full ID. Review each proposed target in the conversation before confirming. Removal requires a stopped container and preserves volumes. Select **Turn off host management** to end access early. The grant expires after 30 minutes and is checked against the administrator role and the VOS browser session on each call. See Settings → API documentation.

### Batch cleanup

Ask the Agent to collect all cleanup targets in one proposal. The confirmation window follows the VOS interface language and lists every target. Select **Confirm this operation** or **Skip** once for the batch. The result shows which objects were removed. VOS operations accepts recognized retired containers in `created` or `exited` state. The API reference describes batch limits and errors.

## Framework and plugin upgrades

The runtime is DSH 0.2.2-rc.3. On the first launch after upgrading, ViviHarness removes the DS Bot plugin and settings entry and preserves its historical data. Settings → Models contains the V-Scheduler selector and personal provider setup. The plugins use the existing Agent API session and task interface. Each plugin owns its browser UI endpoints.

The tenant runtime uses its installation-owned storage service when a plugin carries an older storage module. This keeps workspace and session services on the same module identity. Session files and workspace membership stay in the persistent user directory. If history is missing after an upgrade, inspect startup errors before changing any session files. The Agent API routes and authentication contract remain unchanged.

## Built-in skills

Type a skill name such as `/archify` in a conversation, or describe the task. The skills and their runtimes are included in the image.

- **Archify** produces interactive, standalone HTML diagrams. Keep the source JSON alongside the HTML in the workspace so you can revise the diagram later.
- **Mnemon** stores and recalls preferences, decisions, and project facts across sessions in your VOS user's home directory. Ask ViviHarness to remember or forget a specific fact. Mnemon uses its local CLI and needs no cloud credential.
- **PPT Design Skill** creates native, editable PowerPoint files and renders previews through LibreOffice. It accepts local images and can use Image Studio or a configured image provider.
- **Vox Director** assembles narrated paper-collage videos with ffmpeg. Atlas Cloud generation requires a user-configured `ATLASCLOUD_API_KEY` and uses that account's quota. Local assembly can render prepared clips, voice-over, music, and captions.
- **PGV** connects to PostgreSQL and pgvector at `pgv:5432`, shared Redis at `pgv-redis:6379`, and the Database Connector gateway at `http://pgv-viewer:8081/app/com.ictrek.pgv` on the same VOS device. Install and start PGV, provision the appropriate credentials, then use `/pgv` or ask for a specific operation such as “Check which extensions are installed in my PostgreSQL database.” Open **Settings → Product skills → VOS services** to manage it. PostgreSQL and Redis use their own credentials. Connector HTTP requires a PGV session established by the VOS account named `admin`. In PGV, open **Integration Guide → API & protocol reference** for the deployed HTTP contract. If PGV was installed or recreated after your Agent started, restart the tenant runtime to refresh the internal addresses.

The bundled `/mroffice` skill was removed in VOS build `0.2.3-alpha.2.vos.09` together with its tenant socket route `POST /mroffice/mcp` and `DELETE /mroffice/mcp`. The agent session API still uses the same endpoints.

Find agent API authentication and session operations under **Settings → API documentation**. The new skills use the existing session interface.

Select a V-Scheduler ModelInfer DeepSeek V4 chat model in Settings → Models, then choose its reasoning level in the conversation model picker. Off, Low, High and Max send `reasoning_effort` values `none`, `low`, `high` and `max` on Chat Completions. High is the default. The existing Agent session model catalog reports the available levels.

## Compute nodes and model deployments

Open **Settings → VOS operations**, authorize diagnostics, and review Machines and Application backends. The links **Manage compute nodes in V-Scheduler** and **Deploy backends and prepare models in Image Studio** open the owning app with your VOS identity. Node registration, hardware scans, runtime validation, deployment and model preparation require the owning service's administrator role.

You can also ask the agent to manage these resources. For example, “List compute nodes, deploy an Image Studio backend on the node I select, prepare the model there, and report transfer and registration progress.” Provide any SSH credentials through a private JSON file. The agent uses your VOS identity through its tenant socket. A deployment receipt is followed by status checks. Model preparation reports source checks, file copy or shared storage, target verification and registration. Wait for **registered** before generating on that deployment. Interrupted preparations can be retried. Removing a remote model unregisters it and deletes that model's target files after the owning service checks active work.

## OpenMotion and persistent files

**OpenMotion 0.2.1** is preinstalled as `openmotion-dsh`, using the official local application's MCP tools and Skills. It is enabled by default. Ask for an OpenMotion project, an animation, or a video export. Its project data is stored in `$HOME/workspace/OpenMotion`. Media providers need their own configuration. Large renders require sufficient CPU, memory and disk space.

Workflow:

1. Select a workspace in ViviHarness. Under **Plugins → Installed → openmotion-dsh**, check that the switch is on. Restart the workspace if prompted.
2. Ask “Use OpenMotion to open the template library,” or describe the subject, duration, aspect ratio and style. Once the agent calls the plugin, open its returned preview/Studio link. Opening plugin details alone does not open the editor. Preview links require your VOS account. Preserve the complete path, query and hash; refresh the workspace if sign-in expires. If the reply is a plain-text path, ask for a clickable Markdown link or open OpenMotion from Services. Template and project assets and APIs load through the same preview service; retain the original link when refreshing.
3. Review the visuals and timeline in the preview, and request edits in chat. Preview before approving export. Follow OpenMotion’s setup instructions to configure providers when generating image, video, music or narration assets.
4. After approval, ask the agent to export MP4 and save the project, assets and final video in the workspace. Projects use `$HOME/workspace/OpenMotion`. Download the returned files or back them up separately.

Example: “Use OpenMotion to make a 10-second, 16:9 product introduction with text and geometric shapes. Show a storyboard and a working preview first. Wait for approval before exporting MP4, and save the project and video in the workspace.”

Workspaces, designs, exported files, sessions and plugin settings under your tenant home are stored on the main VOS machine through `${VOS_APP_STORAGE_PATH}/data:/data`. Save deliverables under `$HOME/workspace`. The VOS app storage survives ordinary container replacement and app upgrades. Back up the app's storage before deleting its data or changing storage settings.


## Voice input and enabled experimental features

OpenMotion, Billion Context, Voice input, Custom plugin indexes, Auto authorization review, and Change requests & worktrees are enabled by default. Find the experimental features under **Plugins → Installed → Experimental plugins**. ModSearch remains disabled by default.

Voice input selects **V-Voice · V-Scheduler**, reusing ASR models enabled in V-Voice with V-Scheduler user authorization and resource admission. The ViviHarness release image excludes the local SenseVoice plugin and its sherpa-onnx native dependencies; it does not download or load local recognition models. Install and start V-Voice and V-Scheduler, and prepare an ASR model in V-Voice. In Voice input settings, allow microphone access, select the input device and language, then record in the conversation composer. Check the transcription before sending the message. If unavailable, check the V-Voice model and scheduling resources and retry; refresh ViviHarness when sign-in expires. Upgrades migrate the former local SenseVoice selection to this service while retaining old model files.

Under **Plugins → Installed → Voice input**, open **Recognition service / compute node**. `V-Voice · V-Scheduler` uses automatic routing; each `V-Voice · <model> · <node>` option selects that node’s registered deployment and executor. Ask an administrator to prepare the backend and model in V-Voice, then click **Refresh compute nodes** and select an available option. Selection is saved for your account and captured when recording starts. An unavailable node or a mismatched execution placement fails the transcription without switching nodes. Refresh, select an available option and record again. Node selection requires the paired release to expose `/api/v1/voice/compute/placements` and `/api/v1/voice/compute/transcriptions` through V-Scheduler; older releases expose only automatic recognition.

Git, GitHub CLI (`gh`), and GitLab CLI (`glab`) are installed in the image for change requests and worktrees. Private repositories still require signing in inside the tenant. Enabling custom plugin indexes does not add index sources. Enabling Auto authorization review makes that access mode available without changing existing conversations' access modes.

Dictation uses the existing `speech/catalog`, `speech/configure`, `speech/prepare`, and `speech/transcribe` Remote protocols and does not automatically submit an Agent message. Public session API v1 paths, authentication, requests and events remain unchanged.
