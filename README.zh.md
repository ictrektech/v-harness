# DeepSeek Harness

[English](README.md) | 中文

DeepSeek Harness（`dsh`）是由 [DeepSeek AI](https://deepseek.com) 开发的开源 agent harness（智能体框架）。

它构建于**一切皆插件**的架构之上，由 [Cordis](https://github.com/cordiverse/cordis) 驱动，其设计参见论文 [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512)。

文档：[https://deepseek-harness.github.io/deepseek-harness/](https://deepseek-harness.github.io/deepseek-harness/)

## 开发者预览

DeepSeek Harness 处于 _开发者预览_ 阶段，正在快速迭代。**未来将出现破坏兼容性的变更。**

运行本项目前，请阅读[安全说明](SAFETY.zh.md)。

<a id="run"></a>

## 运行

### 通过 `npm` 运行

安装 `Node.js`，然后运行：

```sh
npx @deepseek-ai/dsh web
```

该命令默认会在 `http://127.0.0.1:3080` 启动 Web UI，本机启动时还会用默认浏览器打开页面。通过 SSH 启动时只打印宿主机 URL，因为本地转发地址由 SSH 客户端或编辑器持有。传入 `--no-open` 可仅运行服务器而不打开浏览器。详见 [Web UI 指南](docs/user/guide/index.zh.md)。

<a id="run-from-source"></a>

### 从源码运行

如需从仓库源码运行：

```sh
git clone https://github.com/deepseek-ai/deepseek-harness.git
cd deepseek-harness
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` 会准备仓库产物。`pnpm dsh web` 会直接使用这些已构建产物，不会重新构建。

## 社区与支持

- 通过 [GitHub Discussions](https://github.com/deepseek-ai/deepseek-harness/discussions) 提交反馈或 bug 报告。
- 为你的插件仓库添加 [`dsh-plugin`](https://github.com/topics/dsh-plugin) 话题，便于被发现。
- 欢迎加入 DeepSeek Harness 企微群！扫描下方二维码填写入群问卷，小助手会定期发送入群邀请。

<table>
  <thead>
    <tr>
      <th align="center">入群问卷</th>
      <th align="center">微信公众号</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td align="center"><a href="https://trtgsjkv6r.feishu.cn/share/base/form/shrcnIt5twSVdLGD52KJBckGCgg"><img src="https://cdn.deepseek.com/harness/readme/community-wecom-survey.png" alt="DeepSeek Harness 入群问卷二维码" width="180" height="180"></a></td>
      <td align="center"><img src="https://cdn.deepseek.com/harness/readme/community-wechat-official-account.png" alt="DeepSeek Harness 团队微信公众号二维码" width="180" height="180"></td>
    </tr>
  </tbody>
</table>

## 参与贡献

参见 [CONTRIBUTING.md](CONTRIBUTING.zh.md)。

## 开发

请先阅读[开发指南](docs/development.zh.md)与[架构文档](docs/architecture.zh.md)。

`pnpm run dev:web` 会在一个终端里完成构建、启动，并在源码修改时重建 client bundle；`make help` 列出 Web 与 Desktop 对应的 Make target。完整表格见开发指南的「应用命令」一节。

面向 agent：请遵循 [AGENTS.md](AGENTS.md)。

## 引用

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## 许可证

[MIT](LICENSE)

第三方依赖及其许可证见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

VOS 镜像内置仓库锁定的 pnpm 版本。构建时会验证网关和非 root 用户均能离线运行 pnpm。

VOS 管理员可以在完全访问（VOS 操作）对话中，凭旧容器的完整 ID 确认停止该符合条件的容器。重启当前应用前请刷新清单以查看结果。

进行 VOS 操作时，使用清单中的应用 ID 查询状态或执行重启。修复提案会等待确认并报告 `executed: false`。如果已有提案存在，HTTP 409 `confirmation-pending` 会在 `action`、`id` 与剩余 `expiresIn`（秒）中给出其内容。在对话中确认或取消。已过期或已消费的确认返回 409 `confirmation-unavailable`。向应用状态查询发送 Docker ID 会返回 400 `app-id-required`；请使用清单查看容器状态，或使用日志查看其输出。

### 主机管理

VOS 系统管理员打开一个对话，选择**主机管理**，并确认**启用主机管理**。随后 Agent 可以列出宿主机 Docker 容器、读取其近期日志，并按完整 ID 提议启动、停止、重启或删除容器。确认前请在对话中检查每个提议目标。删除要求容器已停止，并保留卷。选择**关闭主机管理**可提前结束访问。授权在 30 分钟后过期，每次调用都会对照管理员角色与 VOS 浏览器会话进行检查。见「设置 → API 文档」。

输入法中的 VOS 操作权限标签跟随当前界面语言，包括在已有对话中切换语言时。

### 批量清理

让 Agent 在一次提案中收集全部清理目标。确认窗口跟随 VOS 界面语言并列出每个目标。对整个批次只需选择一次**确认此操作**或**跳过**。结果会显示移除了哪些对象。VOS 操作接受处于 `created` 或 `exited` 状态的已识别退役容器。API 参考说明了批量限制与错误。

### VAI 构建通知

GitHub Actions 使用仓库密钥 `FEISHU_APP_ID`、`FEISHU_APP_SECRET` 和 `VAI_FEISHU_CHAT_ID`，把新的 VAI 产品构建通知到 VAI 飞书群。失败时会附带可用的作业与步骤详情以及运行链接。VOS 商店发布由 vos-publisher 单独报告。

镜像构建时，把 `.github/vai_notify.py` 同步到源目录并安装 Python 3。构建主机使用 `~/.feishu.json`，未设置 `VAI_FEISHU_CHAT_ID` 时解析唯一的 VAI 群。通知失败不改变构建退出码。覆盖脚本：`build_image.sh`。

### 桌面控制

打开 MiniSkydive / Freefall 设置，选择引擎、视觉模型和语音服务，确认后启动。Mac 悬浮条「更多」可读取选中文字，或在 macOS 14 及以上本机识别前台应用唯一可见的普通窗口。最多 4000 字符加入草稿，不自动发送。需要辅助功能权限，识别窗口还需录屏权限。收音期间不能导入，请避开敏感内容。引擎自身的屏幕共享范围独立设置。

可选择切换应用时停止，或检测到外部手动按键、鼠标点击和滚动时停止。后者需要输入监控权限。保护仅限本次控制，不能撤回已派发的动作，也不限制截屏范围。「本次活动」只记录本次保护和导入提示。方块按钮结束控制。Freefall 实时语音沿用引擎已有的服务授权与可用性检查。没有新增桌面控制接口。

在桌面版 ViviBot → 应用 → 连接器 → 免登录工具，选择 Microsoft Learn、DeepWiki、Context7、Cloudflare Docs 或 grep.app。核对 HTTPS 地址并验证，预览工具后确认要发送的查询。无需 OpenBot 账户或令牌。仅这五个固定地址在不带令牌时允许使用代理合成的地址。自定义服务器仍需公网地址。断开本机连接后无法再通过该连接调用。公共 API 不变。
