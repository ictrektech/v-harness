# 合并收尾交接：locale 字典补全 + 最终验证

> **2026-12-14 晚更新**：locale parity 5 个包已完成并通过验收（门禁 2/2 过、抽查无抄袭、typecheck 相关错误已清）。本文档追加**第二批杂活**，见文末「第二批（hy 接手）」。

给 hy：这是 v-harness 上游 dsh-v0.3.0-rc.1 合并（见 `upstream-v0.3.0-rc.1-merge.md`）的最后一类收尾活。
工作树里已有大量未提交修改，**继续在工作树上做，不要 commit、不要 push**（除非用户明确说）。

## 背景

合并引入了上游的 locale 字典对称门禁 `scripts/locale-dictionary-parity.spec.ts`：
每个注册的 locale namespace 必须在全部 8 种语言（en, zh, ja, es, fr, de, ru, pt）下有
键完全一致的词典，且保留占位符/命令/API 字段名（`{count}`、`/command`、`tool_name` 等，
校验正则见 `scripts/shipped-locales.ts` 的 `localeTokens`）。我们的 VOS 包原本只有
zh+en，所以要补 ja/es/fr/de/ru/pt 六本词典并改注册调用。

## 已完成（照抄这个套路）

已清零：`ui-tool-cards`、`ui-user-questions`、`ui-conversation`（image.region/brush 12 键）、
`ui-vos-container`、`ui-voffice`。模式（以 ui-tool-cards 为例）：

1. `locales.ts` 末尾追加 6 个 `export const <lang> = { ... } satisfies Record<XxxKey, string>`，
   键集合与 `en` 完全一致（`en` 是 fallback，键集合以它为准）。
2. `index.ts`（或 `apply.ts`）：
   - import 行加上 6 个语言导出；
   - `ctx.locale.register(NS, { zh, en })` → `{ zh, en, ja, es, fr, de, ru, pt }`。
3. 跑门禁验证：`./node_modules/.bin/vitest run --project thread-safe scripts/locale-dictionary-parity.spec.ts`
   （在仓库根目录跑，从 `~/.nvm/nvm.sh` source 后 `nvm use 24`）。

## 待办（5 个包）

门禁当前残余（跑一遍 `locale-dictionary-parity.spec.ts` 数行数即工作量）：

| 包 | 文件 | 注册位置 | 量 |
|---|---|---|---|
| ui-knowledge | `packages/client/ui-knowledge/src/client/locales.ts`（zh+en 已有，40 键） | `index.ts` 约 38 行 `{ zh, en }` | 40 键 × 6 语言 |
| ui-mcphub | `packages/client/ui-mcphub/src/client/locales.ts`（约 45 键） | `index.ts` 约 57 行 | 45 × 6 |
| ui-services | `packages/client/ui-services/src/client/locales.ts`（16 键） | `index.ts` 约 61 行 | 16 × 6 |
| ui-settings-models | `packages/client/ui-settings-models/src/client/locales.ts`（大，含 OCR/调度器 VOS 卡） | `apply.ts`/`index.ts` 里的 register | 最大 |
| ui-settings-account | `packages/client/ui-settings-account/src/client/locales.ts`（300 行）+ `ApiDocsSection.tsx` 里的内联 `apiDocs` 词典 + `index.ts` 两处注册（72、78 行） | 同左 | 最大 |

注意 ui-settings-account 的失败有 30 条：locales.ts 一本 + `ApiDocsSection.tsx` 的内联
词典一本 + index.ts 两处注册，都要补全（内联词典同样要 6 语言齐全、键一致）。

翻译质量要求：通顺即可，但键名、`{占位符}`、斜杠命令、`snake_case` 字段名必须逐字保留；
不得含零宽字符/BOM（`hasInvisibleLocaleCharacters` 会拒）。

## 坑（都踩过）

1. **撇号**：法语等语言字符串里的 `'` 必须转义 `\'` 或改用双引号字符串——一个漏网就
   整个文件语法坏（ui-conversation 的 fr 踩过：`l'image`）。
2. **不要用展开兜底**：`{ ...vosFallback, ... }` 这种 spread 会被门禁的 TS AST 分析忽略，
   等于没写。每个键必须显式字面量（ui-user-questions 踩过）。
3. **token 一致性**：`localeTokens` 对比各语言的 `{xx}`/命令/字段名集合，多一个少一个都报。
4. en 和 zh 也要保持键一致（en 是权威键集）；`satisfies Record<Key, string>` 会让
   typecheck 帮你抓缺键，收尾务必跑 typecheck。
5. 参考 8 语言完整范本：`packages/client/ui-chat/src/client/locale.ts`、
   `packages/client/ui-user-questions/src/client/locales.ts`。

## 收尾验证（词典补完后）

```sh
source ~/.nvm/nvm.sh && nvm use 24   # 必须 node 24+（PTC/模块 phase API）
pnpm run gen-tsconfig-paths           # 应报 "aliases are current"
pnpm run typecheck
pnpm run test                         # 全量；PATH 前缀 ~/envs/git/bin（git ≥2.36）
pnpm run lint
```

全量预期基线（这些**不用修**，是本机环境限制，CI 上应过；在交接/合并文档里注明即可）：
- `mcp/mcp-client oauth.spec`、`test-support/llm-mock-server`：本机无 IPv6 loopback（EAFNOSUPPORT ::1）。
- `session-persistence-sqlite cold.spec`「pages candidate batches」：归档循环在本机停摆（无报错、停点随机 17~19/34），上游绿，根因未明，留给下次。
- `subprocess-local shell-activity`：终端活动探测返回 unknown（进程归因环境差异）。
- `util/native-command file-applications-linux-native`：gio 2.72 在隔离 XDG_DATA_DIRS 下嗅探退化。
- `host/vh-capabilities plugin.spec` 3 个：合并前就失败（ctx.inject 相关，旧账）。
- boot/plugin-manager 偶发 5s 超时：已知 flaky。
- 部分慢用例（forge/worktree 等）在本机超时：单跑或加 `--testTimeout=30000` 验证即过。

环境依赖（本机已装好）：node 24.24（nvm）、git 2.56（`~/envs/git/bin`，conda-forge bubblewrap/git）。

## 最后

- 把完成情况补进 `upstream-v0.3.0-rc.1-merge.md` 的「验证」与「未完成」节。
- **不 commit、不 push**，除非用户明确指令。

---

## 第二批（hy 接手）

前置：`source ~/.nvm/nvm.sh && nvm use 24`（node 24.24，机器已装好）。

### 任务 1：export-jsdoc 补齐（36 处，约 1 小时）

```sh
./node_modules/.bin/tsx scripts/verify-export-jsdoc.ts
```

要求：每个导出符号有 JSDoc 描述（导出函数要有一句功能描述 + `@param`/`@returns`；
常量/接口至少一句）。规范见 AGENTS.md「Type safety and documentation」节和
`.agents/skills/dsh-prose-standard`。写法示例（把无描述的块注释补一句）：

```ts
/** Fold one recorded source marker into its chip label parts. */
export function markerOf(...) {
```

已知易错点：
- `packages/client/ui-knowledge/src/client/source.ts:144` 报 `@param openPanel does not
  match any parameter (stale tag?)`——参数被改名了，把 JSDoc 里的旧参数名改成实际名字。
- `packages/client/ui-tool-cards/src/client/meta.ts:40` 的 `imageStudio` 缺 `@param meta`
  和 `@returns`，照函数签名补。
- `packages/host/vh-capabilities/src/vos-ops.ts:19` 的 `registerVosOps` 缺三个 `@param`
  （ctx、gateway、key）。
- **不要动** `packages/client/ui-primitives/src/index.js`（它是被跟踪的 Host 根桩文件，
  别删别改——上一个 agent 误删过一次）。

### 任务 2：两篇 VOS 文档补中文对照（纯翻译，约 2 小时）

门禁 `verify-translation-pairing` 报这两篇缺 zh 对照：

1. `docs/reimbursement-skill-prd.md`（598 行，报销技能 PRD）
2. `ictrek.app/README.md`（126 行，VOS 应用打包说明）

要求（规则见 `docs/i18n/README.md`）：
- 同目录创建 `<name>.zh.md`，结构与英文逐一镜像（标题层级、列表、表格行列、代码块逐字节一致）；
- 两个文件互挂语言切换器：en 开头 H1 后加 `English | [中文](foo.zh.md)`，zh 加 `[English](foo.md) | 中文`；
- 代码块两语言**逐字节相同**，代码块外的说明文字翻译；
- 术语表 `docs/i18n/terminology.md` 对齐；
- 完成后 `pnpm run verify-translation-pairing --write docs/reimbursement-skill-prd.md ictrek.app/README.md`
  重录一致性记录（yaml 是评审可见的确认动作）。

### 任务 3：验收（两任务完成后）

```sh
pnpm run gen-config-catalog && pnpm run gen-plugin-packages   # 应报 already current / 无输出变化
./node_modules/.bin/tsx scripts/verify-type-equiv.ts           # 应 exit 0
pnpm run verify-export-jsdoc                                   # 应 exit 0
pnpm run verify-translation-pairing                            # 应 exit 0
pnpm run doc-sync                                              # 全绿或只剩文档里记录的环境基线
pnpm run typecheck                                             # 应 exit 0
```

完成后在 `upstream-v0.3.0-rc.1-merge.md` 的「验证」节追加一行结果。**不 commit、不 push。**
